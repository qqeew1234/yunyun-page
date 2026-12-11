// 2차 베지어 곡선 위를 흐르는 자율 시냅스 빛 입자(펄스) 계산. 순수 모듈.

export function getCurveControlPoint(ax, ay, bx, by, curvature = 0.08) {
  return {
    cx: (ax + bx) * 0.5 + (ay - by) * curvature,
    cy: (ay + by) * 0.5 + (bx - ax) * curvature,
  };
}

export function evalQuadraticBezier(ax, ay, cx, cy, bx, by, t) {
  const u = 1 - t;
  return {
    x: u * u * ax + 2 * u * t * cx + t * t * bx,
    y: u * u * ay + 2 * u * t * cy + t * t * by,
  };
}

export function pulseSpeedPerSec(weight = 0.5) {
  // 프레임당 0.010~0.024 (60fps) → 초당 속도. weight가 높을수록 빠르게 흐른다.
  return (0.010 + Math.max(0, Math.min(1, weight)) * 0.014) * 60;
}

export function createPulse(edge, rng = Math.random) {
  const reverse = rng() < 0.5;
  return {
    from: reverse ? edge.target : edge.source,
    to: reverse ? edge.source : edge.target,
    edgeKey: [edge.source, edge.target].sort().join('::'),
    weight: edge.weight ?? 0.5,
    t: 0,
    speed: pulseSpeedPerSec(edge.weight ?? 0.5),
  };
}

export class PulseEngine {
  constructor({ maxActive = 10, rng = Math.random } = {}) {
    this.maxActive = maxActive;
    this.rng = rng;
    this.pulses = [];
    this.cooldowns = new Map(); // edgeKey -> 남은 대기 시간(초)
  }

  clear() {
    this.pulses = [];
    this.cooldowns.clear();
  }

  /** 모든 간선에서 동시에 펄스를 발화한다 (코어 클릭 시 최신 데이터 재조회 피드백). */
  fireAll(edges) {
    this.pulses = [...(edges ?? [])].map((edge, idx) => {
      const pulse = createPulse(edge, this.rng);
      pulse.t = -(idx % 12) * 0.06;
      this.cooldowns.delete(pulse.edgeKey);
      return pulse;
    });
    return this.pulses;
  }

  update(dtSec, edges, enabled = true) {
    const dt = Math.min(Math.max(dtSec ?? 0, 0), 0.1);
    if (!enabled) {
      this.pulses = [];
      return this.pulses;
    }

    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i];
      p.t += p.speed * dt;
      if (p.t >= 1) {
        this.pulses.splice(i, 1);
        this.cooldowns.set(p.edgeKey, 0.6 + this.rng() * 1.8);
      }
    }

    for (const [key, remain] of this.cooldowns) {
      const next = remain - dt;
      if (next <= 0) this.cooldowns.delete(key);
      else this.cooldowns.set(key, next);
    }

    if (this.pulses.length < this.maxActive) {
      const activeKeys = new Set(this.pulses.map((p) => p.edgeKey));
      const available = (edges ?? []).filter((e) => {
        const key = [e.source, e.target].sort().join('::');
        return !activeKeys.has(key) && !this.cooldowns.has(key);
      });
      // weight가 높은 간선부터, 동점 시 rng로 섞어 단조로움 방지
      available.sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0) || this.rng() - 0.5);
      const slots = this.maxActive - this.pulses.length;
      for (const edge of available.slice(0, slots)) {
        this.pulses.push(createPulse(edge, this.rng));
      }
    }
    return this.pulses;
  }
}

export function pulsePosition(pulse, nodePosById) {
  const a = nodePosById.get(pulse.from);
  const b = nodePosById.get(pulse.to);
  if (!a || !b) return null;
  const { cx, cy } = getCurveControlPoint(a.x, a.y, b.x, b.y);
  return evalQuadraticBezier(a.x, a.y, cx, cy, b.x, b.y, Math.max(0, Math.min(1, pulse.t)));
}
