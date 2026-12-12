// 힘-유도 배치(냉각 포함) + 은하수 나선 배치.
// 좌표는 정규화 [0.0 ~ 1.0]. 스텝은 60fps 고정 스텝 누적 방식으로 dt 독립성을 보장한다.
// 렌더러는 픽셀 공간 라벨 겹침 보정(applyPixelSeparation)을 별도로 호출한다.

export const DEFAULT_PHYSICS = {
  repulsionRange: 0.32,
  repulsionStrength: 0.0042,
  springIdealDist: 0.3,
  springStrength: 0.0035,
  centerGravity: 0.0012,
  damping: 0.78,
  maxSpeed: 0.009,
  alphaDecay: 0.965, // 60fps 고정 스텝 기준
  alphaMin: 0.003,
  bounds: { minX: 0.08, maxX: 0.92, minY: 0.10, maxY: 0.90 },
};

export const CORE_POINT = { x: 0.5, y: 0.5 };
export const CORE_NODE_ID = '__core__';
const FIXED_DT = 1 / 60;

export class NeuralLayoutEngine {
  constructor(services, edges, cfg = DEFAULT_PHYSICS, aspect = 1.6) {
    this.cfg = { ...cfg, bounds: { ...cfg.bounds } };
    this.edges = edges ?? [];
    this.aspect = Math.max(0.4, Math.min(4, aspect || 1.6));
    this.alpha = 1.0;
    this.accumulator = 0;
    const total = Math.max(services.length, 1);
    this.nodes = services.map((s, i) => {
      const ang = (i / total) * Math.PI * 2;
      return {
        id: s.id,
        x: 0.5 + Math.cos(ang) * 0.42,
        y: CORE_POINT.y + Math.sin(ang) * 0.36,
        vx: 0,
        vy: 0,
        arm: i % 2,
        armRank: Math.floor(i / 2),
      };
    });
    this.indexById = new Map(this.nodes.map((n, i) => [n.id, i]));
    const maxRank = this.nodes.reduce((m, n) => Math.max(m, n.armRank), 0);
    // 은하 반경 정규화: 최외곽 반경을 0.30으로 상한 (서비스 수 증가 시에도 캔버스 내 유지)
    const rawOuter = 0.13 + maxRank * 0.068;
    this.galaxyRadiusScale = rawOuter > 0.3 ? (0.3 - 0.13) / (maxRank * 0.068 || 1) : 1;
  }

  setAspect(aspect) {
    this.aspect = Math.max(0.4, Math.min(4, aspect || this.aspect));
  }

  nodeById(id) {
    const idx = this.indexById.get(id);
    return idx === undefined ? undefined : this.nodes[idx];
  }

  reheat(amount = 0.85) {
    this.alpha = Math.max(this.alpha, amount);
  }

  /** 고정 스텝 1회 (60fps 기준). dt 누적 방식의 내부 단위. */
  stepFixed(draggedIdx = -1) {
    if (draggedIdx !== -1) this.alpha = Math.max(this.alpha, 0.35);
    if (this.alpha < this.cfg.alphaMin) return;

    const { nodes, edges, cfg, alpha } = this;
    const aspect = this.aspect;

    // 1) 중앙 중력 + 종횡비 보정 연속 척력 (+ 중앙 코어 회피)
    for (let i = 0; i < nodes.length; i++) {
      if (i === draggedIdx) continue;
      const a = nodes[i];
      a.vx += (CORE_POINT.x - a.x) * cfg.centerGravity * alpha;
      a.vy += (CORE_POINT.y - a.y) * cfg.centerGravity * alpha;

      const coreDx = (a.x - CORE_POINT.x) * aspect;
      const coreDy = a.y - CORE_POINT.y;
      const coreDist = Math.sqrt(coreDx * coreDx + coreDy * coreDy + 0.0004);
      if (coreDist < 0.27) {
        const norm = 1 - coreDist / 0.27;
        const force = 0.0075 * norm * norm * alpha;
        a.vx += ((coreDx / coreDist) * force) / aspect;
        a.vy += (coreDy / coreDist) * force;
      }

      for (let j = 0; j < nodes.length; j++) {
        if (i === j) continue;
        const b = nodes[j];
        const dx = (a.x - b.x) * aspect;
        const dy = a.y - b.y;
        const dist = Math.sqrt(dx * dx + dy * dy + 0.0004);
        if (dist < cfg.repulsionRange) {
          const norm = 1 - dist / cfg.repulsionRange;
          const force = cfg.repulsionStrength * norm * norm * alpha;
          a.vx += ((dx / dist) * force) / aspect;
          a.vy += (dy / dist) * force;
        }
      }
    }

    // 2) 시냅스 스프링 인력 (유사도 weight 가중)
    for (const edge of edges) {
      const ia = this.indexById.get(edge.source);
      const ib = this.indexById.get(edge.target);
      if (ia === undefined || ib === undefined) continue;
      const a = nodes[ia];
      const b = nodes[ib];
      const dx = (b.x - a.x) * aspect;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
      const ideal = cfg.springIdealDist * (1.15 - edge.weight * 0.35);
      const pull = (dist / aspect - ideal) * cfg.springStrength * (0.6 + edge.weight) * alpha;
      if (ia !== draggedIdx) {
        a.vx += (dx / dist) * pull;
        a.vy += (dy / dist) * pull;
      }
      if (ib !== draggedIdx) {
        b.vx -= (dx / dist) * pull;
        b.vy -= (dy / dist) * pull;
      }
    }

    // 3) 감쇠 + 속도 클램핑 + 경계 제한
    const { minX, maxX, minY, maxY } = cfg.bounds;
    for (let i = 0; i < nodes.length; i++) {
      if (i === draggedIdx) continue;
      const n = nodes[i];
      n.vx *= cfg.damping;
      n.vy *= cfg.damping;
      const speed = Math.hypot(n.vx * aspect, n.vy);
      if (speed > cfg.maxSpeed) {
        const k = cfg.maxSpeed / speed;
        n.vx *= k;
        n.vy *= k;
      } else if (speed < 0.00008) {
        n.vx = 0;
        n.vy = 0;
      }
      n.x = Math.min(maxX, Math.max(minX, n.x + n.vx));
      n.y = Math.min(maxY, Math.max(minY, n.y + n.vy));
    }

    this.alpha *= cfg.alphaDecay;
  }

  /** dt(초) 누적 고정 스텝. 프레임레이트와 무관하게 동일한 수렴 궤적을 만든다. */
  stepNeural(dtSec, draggedIdx = -1) {
    const dt = Math.min(Math.max(dtSec ?? FIXED_DT, 0), 0.1);
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 4) {
      this.stepFixed(draggedIdx);
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps >= 4) this.accumulator = 0;
    return steps;
  }

  preSettle(steps = 90) {
    this.alpha = 1.0;
    for (let i = 0; i < steps; i++) this.stepFixed(-1);
    this.alpha = Math.max(this.alpha, 0.12);
  }

  galaxyTarget(node, timeSec) {
    const angle = node.arm * Math.PI + node.armRank * 0.62 + timeSec * 0.032;
    const radius = 0.13 + node.armRank * 0.068 * this.galaxyRadiusScale;
    return {
      x: CORE_POINT.x + Math.cos(angle) * radius * 1.24,
      y: CORE_POINT.y + Math.sin(angle) * radius * 0.82,
      radius,
    };
  }

  stepGalaxy(dtSec, timeSec, draggedIdx = -1) {
    const dt = Math.min(Math.max(dtSec ?? FIXED_DT, 0), 0.1);
    // 60fps에서 0.05/프레임과 동등한 dt 기반 보간 계수
    const k = 1 - Math.exp(-3.08 * dt);
    for (let i = 0; i < this.nodes.length; i++) {
      if (i === draggedIdx) continue;
      const n = this.nodes[i];
      const t = this.galaxyTarget(n, timeSec);
      n.x += (t.x - n.x) * k;
      n.y += (t.y - n.y) * k;
      n.vx = 0;
      n.vy = 0;
    }
  }

  /**
   * 픽셀 공간 라벨 겹침 보정. rects는 노드 순서와 같은 [{w,h}] (라벨+점 묶음 크기).
   * 중앙 코어 obstacleRect({x,y,w,h} 중심 좌표)도 함께 회피한다.
   */
  applyPixelSeparation(rects, widthPx, heightPx, { iterations = 80, obstacleRect = null } = {}) {
    if (!rects || rects.length === 0 || widthPx <= 0 || heightPx <= 0) return;
    const { minX, maxX, minY, maxY } = this.cfg.bounds;
    const clampNode = (n, rect) => {
      const hw = (rect?.w ?? 40) / 2;
      const hh = (rect?.h ?? 30) / 2;
      const loX = Math.max(minX * widthPx, hw + 4);
      const hiX = Math.min(maxX * widthPx, widthPx - hw - 4);
      const loY = Math.max(minY * heightPx, hh + 2);
      const hiY = Math.min(maxY * heightPx, heightPx - hh - 2);
      n.x = Math.min(Math.max(n.x * widthPx, Math.min(loX, hiX)), Math.max(loX, hiX)) / widthPx;
      n.y = Math.min(Math.max(n.y * heightPx, Math.min(loY, hiY)), Math.max(loY, hiY)) / heightPx;
    };
    const pushApart = (a, b, ra, rb, fixedA = false, fixedB = false) => {
      const ax = a.x * widthPx, ay = a.y * heightPx;
      const bx = b.x * widthPx, by = b.y * heightPx;
      const overlapX = (ra.w + rb.w) / 2 + 4 - Math.abs(ax - bx);
      const overlapY = (ra.h + rb.h) / 2 + 4 - Math.abs(ay - by);
      if (overlapX <= 0 || overlapY <= 0) return;
      const total = (fixedA ? 0 : 1) + (fixedB ? 0 : 1);
      if (total === 0) return;
      if (overlapX < overlapY) {
        const dir = ax <= bx ? -1 : 1;
        const move = (overlapX / total) + 0.5;
        if (!fixedA) a.x += (dir * move) / widthPx;
        if (!fixedB) b.x -= (dir * move) / widthPx;
      } else {
        const dir = ay <= by ? -1 : 1;
        const move = (overlapY / total) + 0.5;
        if (!fixedA) a.y += (dir * move) / heightPx;
        if (!fixedB) b.y -= (dir * move) / heightPx;
      }
    };
    const coreNode = obstacleRect
      ? { x: obstacleRect.x, y: obstacleRect.y, vx: 0, vy: 0 }
      : null;

    for (let iter = 0; iter < iterations; iter++) {
      let moved = false;
      const before = this.nodes.map((n) => n.x * widthPx + n.y * heightPx);
      for (let i = 0; i < this.nodes.length; i++) {
        for (let j = i + 1; j < this.nodes.length; j++) {
          pushApart(this.nodes[i], this.nodes[j], rects[i], rects[j]);
        }
        if (coreNode) {
          pushApart(this.nodes[i], coreNode, rects[i], { w: obstacleRect.w, h: obstacleRect.h }, false, true);
        }
      }
      this.nodes.forEach((n, i) => clampNode(n, rects[i]));
      moved = this.nodes.some((n, i) => Math.abs(n.x * widthPx + n.y * heightPx - before[i]) > 0.01);
      if (!moved) break;
    }
  }
}
