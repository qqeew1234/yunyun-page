// Canvas 2D 렌더링 + 포인터/키보드 처리.
// 애니메이션 상태는 전부 인스턴스 필드(this.*)에 두어 프레임별 리렌더링을 만들지 않는다.

import { CORE_POINT, CORE_NODE_ID } from './layoutEngine.js';
import { getCurveControlPoint, pulsePosition } from './pulseEngine.js';

const LABEL_FONT = '500 13px "Pretendard Variable", Pretendard, sans-serif';
const LABEL_RECT_HEIGHT = 42;
const CORE_RADIUS = 30;
const CORE_HIT_RADIUS = 38;
const NODE_HIT_RADIUS = 36;
const DRAG_THRESHOLD_PX = 6;

function hexToRgba(hex, alpha) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return `rgba(56, 189, 248, ${alpha})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export class NeuralCanvasRenderer {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.cb = callbacks;
    this.view = null; // {services, edges, layout, pulses, selectedId, visibleIds, lang, reducedMotion, coreImage}
    this.cssW = 0;
    this.cssH = 0;
    this.dpr = 1;
    this.measureCache = new Map();
    this.dragIdx = -1;
    this.dragMoved = false;
    this.pointerStart = null;
    this.corePressStart = null;
    this.hoverId = null;
    this.attached = false;
    this._svcById = new Map();
    this._iconCache = new Map();

    this._onPointerDown = (e) => this.handlePointerDown(e);
    this._onPointerMove = (e) => this.handlePointerMove(e);
    this._onPointerLeave = () => {
      this.hoverId = null;
      this.canvas.style.cursor = 'grab';
      if (this.cb.onHover) this.cb.onHover(null);
    };
    this._onPointerUp = (e) => this.handlePointerUp(e);
    this._onPointerCancel = (e) => this.handlePointerUp(e);
    this._onWheel = (e) => this.handleWheel(e);
    this._onKeyDown = (e) => this.handleKeyDown(e);
    this._orbiting = false;
    this._orbitLastX = 0;
    this._orbitLastY = 0;
    this._orbitVelX = 0;
    this._orbitVelY = 0;
    this._clickNodeId = null;
    this._onFocus = () => {
      const id = this.view?.selectedId;
      const node = this.view?.layout.nodeById(id);
      if (id && this.cb.onHover) {
        this.hoverId = id;
        this.cb.onHover(id, node ? this.toPx(node) : null);
      }
    };
    this._onBlur = () => {
      if (this.hoverId && this.cb.onHover) this.cb.onHover(null);
      this.hoverId = null;
    };
  }

  attach() {
    if (!this.canvas || this.attached) return;
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerCancel);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
    this.canvas.addEventListener('keydown', this._onKeyDown);
    this.canvas.addEventListener('focus', this._onFocus);
    this.canvas.addEventListener('blur', this._onBlur);
    this.attached = true;
  }

  detach() {
    if (!this.canvas || !this.attached) return;
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerCancel);
    this.canvas.removeEventListener('wheel', this._onWheel);
    this.canvas.removeEventListener('keydown', this._onKeyDown);
    this.canvas.removeEventListener('focus', this._onFocus);
    this.canvas.removeEventListener('blur', this._onBlur);
    this.attached = false;
  }

  setView(view) {
    this.view = view;
    this._svcById = new Map((view?.services ?? []).map((s) => [s.id, s]));
    this.measureCache.clear();
  }

  getDraggedIndex() {
    return this.dragIdx;
  }

  resize(cssW, cssH) {
    if (!this.canvas || !this.ctx || cssW <= 0 || cssH <= 0) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    const changed = this.canvas.width !== w || this.canvas.height !== h || this.cssW !== cssW || this.cssH !== cssH;
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    if (changed) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return changed;
  }

  iconFor(svc) {
    const url = typeof svc?.iconUrl === 'string' ? svc.iconUrl.trim() : '';
    if (!url || typeof Image === 'undefined') return null;
    let entry = this._iconCache.get(url);
    if (!entry) {
      const img = new Image();
      entry = { img, state: 'loading' };
      img.onload = () => { entry.state = 'loaded'; this.draw(); };
      img.onerror = () => { entry.state = 'error'; this.draw(); };
      this._iconCache.set(url, entry);
      img.src = url;
    }
    return entry;
  }

  measureLabel(svc, lang) {
    const text = svc?.shortName?.[lang] || svc?.shortName?.ko || svc?.id || '';
    const key = `${lang}:${text}`;
    if (!this.measureCache.has(key)) {
      const ctx = this.ctx;
      if (!ctx) return 64;
      ctx.font = LABEL_FONT;
      this.measureCache.set(key, Math.ceil(ctx.measureText(text).width));
    }
    return this.measureCache.get(key);
  }

  /** 별 + 하단 텍스트 라벨 묶음의 픽셀 폭 (라벨이 별보다 넓다) */
  labelWidth(svc, lang) {
    return Math.max(this.measureLabel(svc, lang) + 51, 62);
  }

  /** Node Card 크기: 좌측 아이콘 22 + 간격 7 + 텍스트 + 패딩 (기준 폰트 13px) */
  nodeCardMetrics(svc, lang, ts = 1) {
    const textW = this.measureLabel(svc, lang);
    return { w: (10 + 22 + 7 + textW + 12) * ts, h: 34 * ts };
  }

  roundRectPath(x, y, w, h, r) {
    const ctx = this.ctx;
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.arcTo(x + w, y, x + w, y + rad, rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    ctx.lineTo(x + rad, y + h);
    ctx.arcTo(x, y + h, x, y + h - rad, rad);
    ctx.lineTo(x, y + rad);
    ctx.arcTo(x, y, x + rad, y, rad);
    ctx.closePath();
  }

  /** layout.nodes 순서와 같은 픽셀 사각형 [{w,h}] — 겹침 보정용 (별 상단 ~ 라벨 하단) */
  labelRects() {
    if (!this.view) return [];
    const lang = this.view.lang || 'ko';
    return this.view.layout.nodes.map((n) => ({
      w: Math.max(this.labelWidth(this._svcById.get(n.id), lang), 62),
      h: LABEL_RECT_HEIGHT,
    }));
  }

  coreRect() {
    return { x: CORE_POINT.x, y: CORE_POINT.y, w: (CORE_RADIUS + 26) * 2, h: (CORE_RADIUS + 26) * 2 };
  }

  toPx(node) {
    const projected = this.view?.projectedNodes?.get(node.id);
    if (projected) return { x: projected.x, y: projected.y };
    this._tmpPx = this._tmpPx || {};
    return { x: node.x * this.cssW, y: node.y * this.cssH };
  }

  coreCenterPx() {
    const cs = this.view?.coreScreen;
    if (cs) return { x: cs.x, y: cs.y, scale: cs.scale || 1 };
    return { x: CORE_POINT.x * this.cssW, y: CORE_POINT.y * this.cssH, scale: 1 };
  }

  hitTest(px, py) {
    if (!this.view || this.cssW <= 0) return null;
    const core = this.coreCenterPx();
    if (!this.view?.coreScreen?.behind && Math.hypot(px - core.x, py - core.y) <= CORE_HIT_RADIUS * core.scale) {
      return { type: 'core' };
    }
    let best = null;
    const { layout, visibleIds, projectedNodes } = this.view;
    layout.nodes.forEach((node, idx) => {
      if (visibleIds && !visibleIds.has(node.id)) return;
      const projected = projectedNodes?.get(node.id);
      if (projected?.behind) return;
      const p = this.toPx(node);
      const stageScale = projectedNodes ? Math.min(1, Math.max(0.82, this.cssW / 1100)) : 1;
      const scale = (projectedNodes?.get(node.id)?.scale || 1) * stageScale;
      const d = Math.hypot(px - p.x, py - p.y);
      if (projectedNodes) {
        const svc = this._svcById.get(node.id);
        if (!svc) return;
        const textW = this.measureLabel(svc, this.view.lang || 'ko') * scale;
        const inDot = d <= 26 * scale;
        const inLabel = Math.abs(px - p.x) <= Math.max(textW / 2 + 10, 28 * scale)
          && py >= p.y - 24 * scale
          && py <= p.y + 38 * scale;
        if ((inDot || inLabel) && (!best || d < best.d)) {
          best = { type: 'node', id: node.id, idx, d };
        }
        return;
      }
      if (d <= NODE_HIT_RADIUS * scale && (!best || d < best.d)) best = { type: 'node', id: node.id, idx, d };
    });
    return best;
  }

  eventPos(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  handlePointerDown(e) {
    if (!this.view) return;
    const pos = this.eventPos(e);
    const hit = this.hitTest(pos.x, pos.y);
    this.pointerStart = pos;
    this.dragMoved = false;
    this._clickNodeId = null;
    const projectedMode = !!this.view.projectedNodes;
    if (hit?.type === 'node' && !projectedMode) {
      this.dragIdx = hit.idx;
      try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    // 투영(3D 은하) 모드 또는 빈 공간: 드래그 = 궤도 회전, 무이동 클릭 = 노드/코어 활성화
    this._orbiting = true;
    this._orbitLastX = e.clientX;
    this._orbitLastY = e.clientY;
    this._orbitVelX = 0;
    this._orbitVelY = 0;
    if (hit?.type === 'node') this._clickNodeId = hit.id;
    if (hit?.type === 'core') this.corePressStart = pos;
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    this.canvas.style.cursor = 'grabbing';
    if (this.cb.onOrbitStart) this.cb.onOrbitStart();
  }

  handleWheel(e) {
    if (!this.view?.projectedNodes) return;
    e.preventDefault();
    if (this.cb.onZoom) this.cb.onZoom(e.deltaY);
  }

  handlePointerMove(e) {
    if (!this.view) return;
    const pos = this.eventPos(e);
    if (this._orbiting) {
      const dx = e.clientX - this._orbitLastX;
      const dy = e.clientY - this._orbitLastY;
      this._orbitLastX = e.clientX;
      this._orbitLastY = e.clientY;
      this._orbitVelX = this._orbitVelX * 0.65 + dx * 60 * 0.35;
      this._orbitVelY = this._orbitVelY * 0.65 + dy * 60 * 0.35;
      const start = this.pointerStart;
      if (start && Math.hypot(pos.x - start.x, pos.y - start.y) > DRAG_THRESHOLD_PX) {
        this.dragMoved = true;
      }
      if (dx !== 0 || dy !== 0) {
        if (this.cb.onOrbit) this.cb.onOrbit(dx, dy);
      }
      return;
    }
    if (this.dragIdx >= 0) {
      const start = this.pointerStart;
      if (start && Math.hypot(pos.x - start.x, pos.y - start.y) > DRAG_THRESHOLD_PX) {
        this.dragMoved = true;
      }
      if (this.dragMoved) {
        const { layout } = this.view;
        const node = layout.nodes[this.dragIdx];
        const { minX, maxX, minY, maxY } = layout.cfg.bounds;
        node.x = Math.min(maxX, Math.max(minX, pos.x / Math.max(this.cssW, 1)));
        node.y = Math.min(maxY, Math.max(minY, pos.y / Math.max(this.cssH, 1)));
        node.vx = 0;
        node.vy = 0;
        layout.reheat(0.35);
        if (this.cb.onDragMove) this.cb.onDragMove(node.id);
      }
      return;
    }
    if (e.pointerType === 'mouse') {
      const hit = this.hitTest(pos.x, pos.y);
      const id = hit?.type === 'node' ? hit.id : hit?.type === 'core' ? '__core__' : null;
      if (id !== this.hoverId) {
        this.hoverId = id;
        this.canvas.style.cursor = hit ? 'pointer' : 'grab';
        if (this.cb.onHover) {
          const node = hit?.type === 'node' ? this.view.layout.nodes[hit.idx] : null;
          const point = node ? this.toPx(node) : null;
          this.cb.onHover(node?.id ?? null, point);
        }
      }
    }
  }

  handlePointerUp(e) {
    const pos = this.eventPos(e);
    const wasDragIdx = this.dragIdx;
    const moved = this.dragMoved;
    const wasOrbiting = this._orbiting;
    this.canvas.style.cursor = 'grab';
    this.dragIdx = -1;
    this._orbiting = false;

    if (wasOrbiting && moved) {
      if (this.cb.onOrbitEnd) this.cb.onOrbitEnd(this._orbitVelX, this._orbitVelY);
      this.corePressStart = null;
      this._clickNodeId = null;
      this.pointerStart = null;
      this.dragMoved = false;
      return;
    }

    if (this.corePressStart && !moved) {
      const hit = this.hitTest(pos.x, pos.y);
      if (hit?.type === 'core') {
        if (this.cb.onCoreActivate) this.cb.onCoreActivate();
      }
      this.corePressStart = null;
      this.pointerStart = null;
      return;
    }
    this.corePressStart = null;

    if (!moved && wasDragIdx >= 0) {
      const hitNode = this.view?.layout.nodes[wasDragIdx];
      if (hitNode && this.cb.onSelect) this.cb.onSelect(hitNode.id, e.pointerType);
    } else if (!moved && this._clickNodeId && this.cb.onSelect) {
      this.cb.onSelect(this._clickNodeId, e.pointerType);
    } else if (!moved && wasDragIdx < 0 && this.cb.onDismiss) {
      this.cb.onDismiss();
    }
    this._clickNodeId = null;
    this.pointerStart = null;
    this.dragMoved = false;
  }

  handleKeyDown(e) {
    if (e.key === 'Escape') {
      if (this.cb.onDismiss) this.cb.onDismiss();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (this.cb.onCycle) this.cb.onCycle(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (this.cb.onCycle) this.cb.onCycle(1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (this.cb.onActivateSelected) this.cb.onActivateSelected();
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (this.cb.onJumpEdge) this.cb.onJumpEdge('home');
    } else if (e.key === 'End') {
      e.preventDefault();
      if (this.cb.onJumpEdge) this.cb.onJumpEdge('end');
    }
  }

  draw() {
    const { ctx, view } = this;
    if (!ctx || !view || this.cssW <= 0 || this.cssH <= 0) return;
    const { layout, edges, pulses, previewId, visibleIds, lang, reducedMotion, coreImage, legacyEdges } = view;
    const activeId = this.hoverId || previewId || null;
    const W = this.cssW;
    const H = this.cssH;
    ctx.clearRect(0, 0, W, H);

    const projectedNodes = view.projectedNodes || null;
    const posById = new Map();
    for (const node of layout.nodes) {
      const projected = projectedNodes?.get(node.id);
      posById.set(node.id, projected
        ? { x: projected.x, y: projected.y }
        : { x: node.x * W, y: node.y * H });
    }
    const corePos = this.coreCenterPx();
    posById.set(CORE_NODE_ID, { x: corePos.x, y: corePos.y });

    const isVisible = (id) => id === CORE_NODE_ID || !visibleIds || visibleIds.has(id);
    const connectedToSelected = new Set();
    if (activeId) {
      for (const e of edges) {
        if (e.source === activeId) connectedToSelected.add(e.target);
        else if (e.target === activeId) connectedToSelected.add(e.source);
      }
    }

    // 1) 시냅스 간선 (2차 베지어) — Three.js 시냅스가 주 렌더러이고, WebGL 실패 시에만 폴백으로 그린다
    if (legacyEdges) {
    ctx.lineCap = 'round';
    for (const edge of edges) {
      const a = posById.get(edge.source);
      const b = posById.get(edge.target);
      if (!a || !b) continue;
      const touchesSelected = activeId !== null && (edge.source === activeId || edge.target === activeId);
      const dimmed = !isVisible(edge.source) || !isVisible(edge.target);
      const cp = getCurveControlPoint(a.x, a.y, b.x, b.y);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(cp.cx, cp.cy, b.x, b.y);
      const isCoreEdge = edge.source === CORE_NODE_ID || edge.target === CORE_NODE_ID;
      let alpha = dimmed ? 0.05 : touchesSelected ? 0.85 : 0.35 + (edge.weight ?? 0) * 0.07;
      if (isCoreEdge && !touchesSelected) alpha = Math.max(0.35, alpha * 0.92);
      ctx.strokeStyle = `rgba(255, 120, 120, ${alpha.toFixed(3)})`;
      ctx.lineWidth = (0.8 + (edge.weight ?? 0) * 1.7) * (touchesSelected ? 1.25 : 1);
      ctx.stroke();
    }
    } // legacyEdges

    // 2) 자율 펄스 (레거시 폴백 전용 — Three.js 펄스가 주 경로)
    if (legacyEdges && !reducedMotion && pulses?.length) {
      const pxById = new Map([...posById.entries()].map(([id, p]) => [id, { x: p.x / W, y: p.y / H }]));
      ctx.save();
      ctx.shadowBlur = 7;
      ctx.shadowColor = 'rgba(255, 99, 99, 0.9)';
      for (const pulse of pulses) {
        if (!isVisible(pulse.from) || !isVisible(pulse.to)) continue;
        const norm = pulsePosition(pulse, pxById);
        if (!norm) continue;
        const fade = Math.sin(Math.min(1, Math.max(0, pulse.t)) * Math.PI);
        ctx.globalAlpha = 0.35 + fade * 0.65;
        ctx.fillStyle = '#FF8080';
        ctx.beginPath();
        ctx.arc(norm.x * W, norm.y * H, 1.6 + (pulse.weight ?? 0) * 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    // 3) 중앙 코어 — 투영 모드에서는 DOM 다크 글래스 배지가 담당, 레거시 폴백에서만 캔버스로 그린다
    if (!projectedNodes) {
      const coreX = corePos.x;
      const coreY = corePos.y;
      const coreScale = corePos.scale || 1;
      const halo = ctx.createRadialGradient(coreX, coreY, 0, coreX, coreY, CORE_RADIUS * 2.1 * coreScale);
      halo.addColorStop(0, 'rgba(255, 99, 99, 0.20)');
      halo.addColorStop(0.55, 'rgba(255, 99, 99, 0.07)');
      halo.addColorStop(1, 'rgba(255, 99, 99, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(coreX, coreY, CORE_RADIUS * 2.1 * coreScale, 0, Math.PI * 2);
      ctx.fill();
      const coreR2 = CORE_RADIUS * coreScale;
      ctx.save();
      this.roundRectPath(coreX - coreR2, coreY - coreR2, coreR2 * 2, coreR2 * 2, 8 * coreScale);
      ctx.clip();
      ctx.fillStyle = 'rgba(11, 13, 18, 0.92)';
      ctx.fillRect(coreX - coreR2, coreY - coreR2, coreR2 * 2, coreR2 * 2);
      if (coreImage && coreImage.complete && coreImage.naturalWidth > 0) {
        const inset = coreR2 * 0.42;
        ctx.drawImage(coreImage, coreX - inset, coreY - inset, inset * 2, inset * 2);
      }
      ctx.restore();
      this.roundRectPath(coreX - coreR2, coreY - coreR2, coreR2 * 2, coreR2 * 2, 8 * coreScale);
      ctx.strokeStyle = 'rgba(255, 99, 99, 0.30)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 4) 서비스 노드 (순수 발광 별 도트 + 보더리스 플로팅 라벨) — 먼 노드부터 그려 3D 깊이감 유지
    const orderedNodes = projectedNodes
      ? [...layout.nodes].sort((a, b) => {
          const da = projectedNodes.get(a.id)?.dist ?? 0;
          const db = projectedNodes.get(b.id)?.dist ?? 0;
          return db - da;
        })
      : layout.nodes;
    for (const node of orderedNodes) {
      const svc = this._svcById.get(node.id);
      if (!svc) continue;
      const p = posById.get(node.id);
      const selected = previewId !== null && previewId !== undefined && node.id === previewId;
      const hovered = node.id === this.hoverId;
      const emphasized = selected || hovered;
      const dimmed = !isVisible(node.id);
      const tone = svc.statusTone || 'active';
      const offTone = tone === 'error' || tone === 'inactive';
      const projected = projectedNodes?.get(node.id);
      if (projected?.behind) continue;
      const pScale = projected?.scale || 1;
      const pAlpha = emphasized ? 1 : Math.max(0.90, projected?.alpha || 1);
      const stageScale = projectedNodes ? Math.min(1, Math.max(0.82, W / 1100)) : 1;
      const ts = pScale * stageScale;
      const label = svc.shortName?.[lang] || svc.shortName?.ko || svc.id;
      const focusAlpha = !activeId ? 1 : node.id === activeId ? 1 : connectedToSelected.has(node.id) ? 0.78 : 0.35;
      const coreR = (emphasized ? 11.5 : 8.8) * ts;
      const accentHex = offTone ? '#8a94a8' : (svc.nodeColor || '#38BDF8');

      ctx.save();
      ctx.globalAlpha = (dimmed ? 0.2 : 1) * pAlpha * focusAlpha;

      // 은은한 카테고리 컬러 배경 광휘 (눈부심 없이 크기만 확장)
      const coronaR = (emphasized ? 40 : 28) * ts;
      const corona = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, coronaR);
      if (offTone) {
        corona.addColorStop(0, 'rgba(168, 176, 192, 0.20)');
        corona.addColorStop(1, 'rgba(168, 176, 192, 0)');
      } else {
        corona.addColorStop(0, hexToRgba(accentHex, emphasized ? 0.34 : 0.20));
        corona.addColorStop(0.55, hexToRgba(accentHex, emphasized ? 0.11 : 0.05));
        corona.addColorStop(1, hexToRgba(accentHex, 0));
      }
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(p.x, p.y, coronaR, 0, Math.PI * 2);
      ctx.fill();

      // 또렷한 4방향 픽셀 십자 플레어
      const flareLen = (emphasized ? 25 : 16) * ts;
      ctx.save();
      ctx.strokeStyle = offTone
        ? 'rgba(180, 188, 204, 0.22)'
        : hexToRgba(accentHex, emphasized ? 0.62 : 0.34);
      ctx.lineWidth = Math.max(1.1, 1.3 * ts);
      ctx.beginPath();
      ctx.moveTo(p.x - flareLen, p.y);
      ctx.lineTo(p.x + flareLen, p.y);
      ctx.moveTo(p.x, p.y - flareLen);
      ctx.lineTo(p.x, p.y + flareLen);
      ctx.stroke();
      ctx.restore();

      // 호버·선택 시 45° 다이아몬드 픽셀 레티클 점등
      if (emphasized) {
        const retR = 21 * ts;
        ctx.save();
        ctx.shadowColor = hexToRgba(accentHex, 0.55);
        ctx.shadowBlur = 12;
        ctx.strokeStyle = hexToRgba(accentHex, 0.85);
        ctx.lineWidth = 1.35;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - retR);
        ctx.lineTo(p.x + retR, p.y);
        ctx.lineTo(p.x, p.y + retR);
        ctx.lineTo(p.x - retR, p.y);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }

      // 외곽 45° 다이아몬드 픽셀 코어 (고유 카테고리 컬러)
      ctx.save();
      ctx.shadowColor = offTone ? 'rgba(160, 170, 190, 0.35)' : hexToRgba(accentHex, 0.68);
      ctx.shadowBlur = emphasized ? 12 : 8;
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - coreR);
      ctx.lineTo(p.x + coreR, p.y);
      ctx.lineTo(p.x, p.y + coreR);
      ctx.lineTo(p.x - coreR, p.y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 중심 정사각 픽셀 하이라이트 (배경 사각 도트와 100% 동일한 기하학 언어)
      const innerS = (emphasized ? 7.6 : 5.8) * ts;
      ctx.fillStyle = offTone ? '#c4cbd8' : (emphasized ? '#f4f6fa' : '#e2e6ef');
      ctx.fillRect(p.x - innerS / 2, p.y - innerS / 2, innerS, innerS);

      // 보더리스 플로팅 서비스명 (별점 하단 — #f8fafc 13px + 다크 그림자)
      ctx.save();
      ctx.font = `${emphasized ? 600 : 500} ${Math.round((emphasized ? 14 : 13) * ts)}px "Pretendard Variable", Pretendard, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.shadowColor = 'rgba(5, 7, 12, 0.96)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = emphasized ? '#ffffff' : '#f8fafc';
      ctx.fillText(label, p.x, p.y + (emphasized ? 24 : 17) * ts);
      ctx.restore();

      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}

