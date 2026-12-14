// Neural Galaxy — Three.js 3레이어 볼류메트릭 3D Signal Coral 은하 + 3D 시냅스 필라멘트.
// Layer 1: 나선팔·중심부 가우시안 성운 가스(Nebula Cloud)
// Layer 2: 멱법칙 산란 다중 스케일 항성(16,000 / 모바일 6,000) + 지류/헤일로
// Layer 3: 뚜렷한 3D 사선 원반 기울기(원근 감쇠 강화) + 2중 방사형 중심핵 광휘
// 매 프레임 vector.project(camera)로 노드 월드 좌표를 2D 화면 좌표에 투영해
// 위쪽 2D 캔버스(아이콘·라벨·상호작용)와 동기화한다.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CORE_NODE_ID } from '../neural-hub/layoutEngine.js';

export const GALAXY_CONFIG = {
  arms: 3,
  maxRadius: 11.5,
  spiralK: 1.85,
  coreRadius: 2.2,
  polarMin: THREE.MathUtils.degToRad(25),
  polarMax: THREE.MathUtils.degToRad(75),
  // cos(62°) ≈ 0.47 (0.45~0.52 타원 비율의 웅장한 3D 사선 원근감)
  initialPolar: THREE.MathUtils.degToRad(62),
  zoomMin: 12,
  zoomMax: 60,
};

/* 차등 공전: 각속도 = uTime * GALAXY_FLOW_SPEED / (0.6 + radius * 0.45)
   중심(r≈2) 약 0.12 rad/s, 외곽(r≈11.5) 약 0.031 rad/s */
export const GALAXY_FLOW_SPEED = 0.18;

/* 은하 나선 패턴 공전 각속도(rad/s): 중반경(r≈6) 차등 속도와 일치.
   모든 서비스 노드가 동일한 기준 패턴 속도로 공전하고 위상 편차만 유계(bounded) 진동시켜
   장시간 경과해도 한쪽으로 쏠리거나 서로 겹치지 않고 360° 균형을 영구 유지한다. */
export const GALAXY_PATTERN_SPEED = 0.055;

export function differentialAngularSpeed(radius) {
  const r = Math.max(0, Number(radius) || 0);
  return GALAXY_FLOW_SPEED / (0.6 + r * 0.45);
}

/**
 * 은하 공전 변환.
 * - phase가 없으면 순수 차등 공전(셰이더 기준).
 * - phase가 주어지면(서비스 노드) 모든 노드가 공통 패턴 속도(GALAXY_PATTERN_SPEED)로 함께 공전하며
 *   유계(bounded) 각도·반경·수직 진동만 더해 시간이 아무리 지나도 한쪽 쏠림·겹침 없이 유기적으로 유영한다.
 */
export function rotatePositionByFlow(basePos, flowTime = 0, phase = null) {
  const x = basePos[0];
  const y = basePos[1];
  const z = basePos[2];
  const radius = Math.hypot(x, z);
  const t = flowTime || 0;
  const hasOrganic = typeof phase === 'number' && Number.isFinite(phase);
  const ang = hasOrganic
    ? t * GALAXY_PATTERN_SPEED + Math.sin(t * 0.36 + phase) * 0.075
    : t * differentialAngularSpeed(radius);
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  let rx = ca * x + sa * z;
  let ry = y;
  let rz = -sa * x + ca * z;
  if (hasOrganic && radius > 0.001) {
    const radialWave = Math.sin(t * 0.42 + phase * 1.13) * (0.20 + radius * 0.024);
    const scaleR = (radius + radialWave) / radius;
    rx *= scaleR;
    rz *= scaleR;
    // 은하 원반 두께 안에 머물도록 수직 부유 폭을 절제해 측면 뷰에서도 원반과 일체감 유지
    ry += Math.cos(t * 0.56 + phase * 1.37) * (0.10 + radius * 0.010);
  }
  return [rx, ry, rz];
}

/** 서비스 노드(그룹) 공전 진행 여부: reduced-motion·드래그·호버/선택 시 정지 */
export function shouldAdvanceNodeFlow({ reducedMotion = false, dragging = false, flowPaused = false } = {}) {
  return !reducedMotion && !dragging && !flowPaused;
}

export const ORBIT_SENSITIVITY = 0.0052;

/**
 * 그랩 방식(OrbitControls 정방향) 상하 드래그 → 목표 polar.
 * 아래로 끌면(dy > 0) polar 감소(위에서 내려다보는 각), 위로 끌면(dy < 0) polar 증가(납작한 각).
 * 극각 클램프(minPolar~maxPolar) 적용.
 */
export function orbitPolarAfterDrag(currentPolar, dyPx = 0) {
  const next = currentPolar - (dyPx || 0) * ORBIT_SENSITIVITY;
  return Math.min(GALAXY_CONFIG.polarMax, Math.max(GALAXY_CONFIG.polarMin, next));
}

/** 드래그 릴리스 관성 속도 → polar 속도 (드래그 방향과 동일 부호 규칙) */
export function orbitPolarVelocity(velYPxPerSec = 0) {
  return -(velYPxPerSec || 0) * ORBIT_SENSITIVITY;
}
const PULSES_PER_EDGE = 3;
const FILAMENT_SEGMENTS = 40;

/* ------------------------------------------------------------------ */
/* 순수 헬퍼 (단위 테스트 대상)                                        */
/* ------------------------------------------------------------------ */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 문자열 id → 결정적 [0,1) 해시 (노드 지터용) */
export function hash01(str) {
  let h = 2166136261;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export function hexToRgb01(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ''));
  if (!m) return [1, 0.39, 0.39];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function hexLerpRgb(hexA, hexB, t) {
  const a = hexToRgb01(hexA);
  const b = hexToRgb01(hexB);
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** 로그 나선: θ(r) = arm offset + k · ln(r / coreRadius) */
export function spiralAngle(radius, arm) {
  const r = Math.max(radius, 0.9);
  return arm * ((Math.PI * 2) / GALAXY_CONFIG.arms)
    + GALAXY_CONFIG.spiralK * Math.log(r / GALAXY_CONFIG.coreRadius);
}

function primaryCategoryKey(svc) {
  const token = Array.isArray(svc?.categoryTokens) ? svc.categoryTokens[0] : null;
  if (token) return String(token.ko || token.en || '').trim().toLowerCase();
  const cat = svc?.category;
  const text = typeof cat === 'string' ? cat : (cat?.ko || cat?.en || '');
  return String(text).split('·')[0].trim().toLowerCase() || 'etc';
}

/**
 * 서비스 → 나선팔 성단 앵커. 같은 대분류 카테고리는 같은 나선팔에,
 * 같은 팔 안에서는 카테고리 순서대로 인접 섹터에 배치한다.
 * 반환: Map<id, { id, arm, radius, angle, position:[x,y,z] }>
 */
export function assignGalaxyAnchors(services = []) {
  const groupArm = new Map();
  let groupCount = 0;
  for (const svc of services) {
    const key = primaryCategoryKey(svc);
    if (!groupArm.has(key)) {
      groupArm.set(key, groupCount % GALAXY_CONFIG.arms);
      groupCount += 1;
    }
  }
  const armSlot = [0, 0, 0];
  const anchors = new Map();
  for (const svc of services) {
    if (!svc?.id) continue;
    const arm = groupArm.get(primaryCategoryKey(svc)) ?? 0;
    const slot = armSlot[arm];
    armSlot[arm] += 1;
    const rJitter = (hash01(`${svc.id}:r`) - 0.5) * 0.55;
    const radius = Math.min(10.4, Math.max(2.8, 3.4 + slot * 1.85 + rJitter));
    const angle = spiralAngle(radius, arm) + (hash01(`${svc.id}:a`) - 0.5) * 0.3;
    const y = (hash01(`${svc.id}:y`) - 0.5) * (0.16 + radius * 0.018);
    anchors.set(svc.id, {
      id: svc.id,
      arm,
      radius,
      angle,
      position: [Math.cos(angle) * radius, y, Math.sin(angle) * radius],
    });
  }
  // 인접 노드 카드가 닿지 않도록 최소 이격(월드 XZ 거리)을 보장한다 (결정적 완화 반복)
  const MIN_SEP = 3.6;
  const list = [...anchors.values()];
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        let dx = b.position[0] - a.position[0];
        let dz = b.position[2] - a.position[2];
        let dist = Math.hypot(dx, dz);
        if (dist >= MIN_SEP) continue;
        if (dist < 1e-4) {
          const t = hash01(`${a.id}:${b.id}:sep`) * Math.PI * 2;
          dx = Math.cos(t);
          dz = Math.sin(t);
          dist = 1;
        }
        const push = ((MIN_SEP - dist) / 2) / dist;
        a.position[0] -= dx * push;
        a.position[2] -= dz * push;
        b.position[0] += dx * push;
        b.position[2] += dz * push;
        for (const e of [a, b]) {
          const r = Math.min(10.4, Math.max(2.6, Math.hypot(e.position[0], e.position[2])));
          const cur = Math.hypot(e.position[0], e.position[2]) || 1;
          e.position[0] = (e.position[0] / cur) * r;
          e.position[2] = (e.position[2] / cur) * r;
          e.radius = r;
          e.angle = Math.atan2(e.position[2], e.position[0]);
        }
      }
    }
  }
  return anchors;
}

/** 모바일/저사양 GPU 감지 시 입자 수를 낮춘다. */
export function detectCosmicQuality({ width = 1024, hardwareConcurrency = 8 } = {}) {
  const low = width < 768 || hardwareConcurrency <= 4;
  if (low) return { tier: 'low', galaxyCount: 8000, nebulaCount: 260, farStarCount: 900 };
  return { tier: 'high', galaxyCount: 20000, nebulaCount: 360, farStarCount: 1600 };
}

// Layer 1 성운 가스 팔레트 (중심 피치-코랄 → 나선팔 메인 코랄 → 외곽 딥 버건디·와인)
const NEBULA_INNER_COLOR = '#FFB4A2';
const NEBULA_MID_COLOR = '#FF6363';
const NEBULA_OUTER_COLOR = '#6E1D2A';

// Layer 2 항성 3단계 팔레트 (눈부심 절제한 차분한 Signal Coral + 소프트 피치·슬레이트 대비)
const CORE_BULGE_COLOR = '#D6A69B';
const DUST_INNER_COLOR = '#CC4B4B';
const DUST_OUTER_COLOR = '#8C2530';
const MID_STAR_COLOR = '#E56C6C';
const HERO_STAR_COLOR = '#D4C2BE';
const YOUNG_STAR_COLOR = '#96A8C8';

/** sRGB 0~1 값을 셰이더 선형 작업 공간 값으로 변환 (탁함 방지) */
function toLinear(rgb) {
  return [Math.pow(rgb[0], 2.2), Math.pow(rgb[1], 2.2), Math.pow(rgb[2], 2.2)];
}

/** 종횡비별 초기 극각: 세로 화면에서는 원반을 더 열어 노드 겹침을 줄인다 */
export function initialPolarForAspect(aspect) {
  return aspect < 0.7 ? THREE.MathUtils.degToRad(52) : GALAXY_CONFIG.initialPolar;
}

/**
 * 기본 카메라 거리: 노드 성단(최대 반경 ~7.4)+라벨이 스테이지 안전 영역에
 * 항상 들어가도록 스테이지 높이/너비 기준으로 핏 거리를 구한다.
 */
export function galaxyFitRadius(winW, winH, stageRect) {
  const tanV = Math.tan(THREE.MathUtils.degToRad(52 / 2));
  const aspect = Math.max(winW / Math.max(winH, 1), 0.3);
  if (!stageRect || !(stageRect.height > 0) || !(stageRect.width > 0)) {
    return clamp(Math.max(17, 20 / aspect), 17, 52);
  }
  const nodeR = 9.6;
  const cosPol = Math.cos(initialPolarForAspect(aspect));
  const stageHFrac = stageRect.height / winH;
  const stageWFrac = stageRect.width / winW;
  const fitH = (2 * nodeR * cosPol) / (0.62 * stageHFrac * 2 * tanV);
  const fitW = (2 * nodeR) / (0.84 * stageWFrac * 2 * tanV * aspect);
  return clamp(Math.max(fitH, fitW), 19.5, 55);
}

function nebulaColor(radius01) {
  const inner = hexToRgb01(NEBULA_INNER_COLOR);
  const mid = hexToRgb01(NEBULA_MID_COLOR);
  const outer = hexToRgb01(NEBULA_OUTER_COLOR);
  const t = Math.min(1, Math.max(0, radius01));
  const [a, b, k] = t < 0.45 ? [inner, mid, t / 0.45] : [mid, outer, (t - 0.45) / 0.55];
  return toLinear([
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ]);
}

function dustStarColor(radius01) {
  const core = hexToRgb01(NEBULA_INNER_COLOR);
  const inner = hexToRgb01(DUST_INNER_COLOR);
  const outer = hexToRgb01(DUST_OUTER_COLOR);
  const t = Math.min(1, Math.max(0, radius01));
  if (t < 0.22) {
    const k = t / 0.22;
    return toLinear([
      core[0] + (inner[0] - core[0]) * k,
      core[1] + (inner[1] - core[1]) * k,
      core[2] + (inner[2] - core[2]) * k,
    ]);
  }
  const k = (t - 0.22) / 0.78;
  return toLinear([
    inner[0] + (outer[0] - inner[0]) * k,
    inner[1] + (outer[1] - inner[1]) * k,
    inner[2] + (outer[2] - inner[2]) * k,
  ]);
}

/**
 * Layer 1 — 은하 원반 & 나선팔 성운 가스 (250~400개, 30~90px, opacity 0.03~0.07).
 * 부드러운 가우시안 글로우 스프라이트를 겹쳐 성간 가스·안개 볼륨을 만든다.
 */
export function generateNebulaData(count = 360, rng = mulberry32(3037)) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const sizes = new Float32Array(count);
  const arms = new Float32Array(count);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const isCore = rng() < 0.18;
    const arm = Math.floor(rng() * GALAXY_CONFIG.arms);
    let rr;
    let th;
    let y;
    if (isCore) {
      rr = 0.35 + 2.5 * Math.pow(rng(), 1.25);
      th = rng() * Math.PI * 2;
      y = (rng() + rng() - 1) * 0.42;
    } else {
      const radius = 1.4 + (GALAXY_CONFIG.maxRadius - 1.6) * Math.pow(rng(), 1.05);
      const sign = rng() < 0.5 ? -1 : 1;
      const spread = sign * Math.pow(rng(), 1.8) * (0.28 + (radius / GALAXY_CONFIG.maxRadius) * 0.38);
      th = spiralAngle(radius, arm) + spread;
      rr = Math.min(GALAXY_CONFIG.maxRadius, Math.max(0.8, radius + (rng() - 0.5) * 0.9));
      y = (rng() + rng() - 1) * (0.26 + radius * 0.038);
    }
    const r01 = Math.min(1, rr / GALAXY_CONFIG.maxRadius);
    positions[i * 3] = Math.cos(th) * rr;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(th) * rr;
    const rgb = nebulaColor(r01);
    colors[i * 3] = rgb[0];
    colors[i * 3 + 1] = rgb[1];
    colors[i * 3 + 2] = rgb[2];
    // 크기 30~90px, 투명도 0.03~0.07
    sizes[i] = 30 + rng() * 60;
    const radialFade = 1 - r01 * 0.58;
    alphas[i] = clamp(0.03 + 0.04 * radialFade * (0.45 + rng() * 0.55), 0.03, 0.07);
    arms[i] = arm;
    phases[i] = rng() * Math.PI * 2;
  }
  return { positions, colors, alphas, sizes, arms, phases };
}

/**
 * Layer 2 — 자연스러운 멱법칙 산란 항성 (80% 나선팔 + 20% 지류/헤일로).
 * 입자 강약: 85% 미세 먼지(1~1.5px), 12% 중간 코랄 별(1.6~2.3px), 3% 핵심 항성(2.5~3.5px).
 */
export function generateGalaxyData(count, rng = mulberry32(2026)) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const sizes = new Float32Array(count);
  const arms = new Float32Array(count);
  const phases = new Float32Array(count);

  const coreBulgeRgb = toLinear(hexToRgb01(CORE_BULGE_COLOR));
  const midStarRgb = toLinear(hexToRgb01(MID_STAR_COLOR));
  const midCoreRgb = toLinear(hexToRgb01(NEBULA_INNER_COLOR));
  const heroStarRgb = toLinear(hexToRgb01(HERO_STAR_COLOR));
  const youngStarRgb = toLinear(hexToRgb01(YOUNG_STAR_COLOR));

  for (let i = 0; i < count; i++) {
    const arm = Math.floor(rng() * GALAXY_CONFIG.arms);
    const regionRoll = rng();
    const isBulge = regionRoll < 0.13;
    const isSpurOrHalo = !isBulge && regionRoll < 0.31;
    let rr;
    let th;
    let inDustLane = false;
    if (isBulge) {
      // 블랙홀 강착원반(Accretion Ring, 18%): 중심 사건의 지평선(r < 1.48)을 비우고 테두리에 백열 도트 밀집
      rr = 1.48 + 1.55 * Math.pow(rng(), 2.3);
      th = rng() * Math.PI * 2;
    } else if (!isSpurOrHalo) {
      // 메인 나선팔 (64%): 멱법칙 산란 + 안쪽 가장자리 암흑 먼지 띠(희박 구간) 조각
      const radius = 1.65 + (GALAXY_CONFIG.maxRadius - 1.65) * Math.pow(rng(), 1.05);
      const rNorm = radius / GALAXY_CONFIG.maxRadius;
      const sign = rng() < 0.5 ? -1 : 1;
      const angSpread = 0.32 + rNorm * 0.50;
      let perpAngle = sign * Math.pow(rng(), 2.35) * angSpread;
      // 나선팔 안쪽 가장자리(0.14~0.28 rad)를 희박하게 비워 도트 밀도만으로 암흑 띠 형성
      if (perpAngle > 0.14 && perpAngle < 0.28 && rNorm > 0.16 && rNorm < 0.78 && rng() < 0.72) {
        inDustLane = true;
        perpAngle += 0.16 * (rng() < 0.5 ? 1 : -1);
      }
      const rSign = rng() < 0.5 ? -1 : 1;
      const rScatter = rSign * Math.pow(rng(), 2.35) * (0.40 + radius * 0.12);
      rr = clamp(radius + rScatter, 1.48, GALAXY_CONFIG.maxRadius + 0.5);
      th = spiralAngle(radius, arm) + perpAngle;
    } else if (rng() < 0.5) {
      // 팔 사이 지류(Spur, 9%)
      const radius = 1.85 + (GALAXY_CONFIG.maxRadius - 1.85) * Math.pow(rng(), 1.05);
      const spurSign = rng() < 0.5 ? -1 : 1;
      th = spiralAngle(radius, arm) + spurSign * (0.34 + rng() * 0.68);
      rr = clamp(radius + (rng() - 0.5) * 0.8, 1.52, GALAXY_CONFIG.maxRadius + 0.4);
    } else {
      // 은하 원반 헤일로(Halo, 9%)
      rr = 1.55 + (GALAXY_CONFIG.maxRadius - 1.55) * Math.pow(rng(), 0.92);
      th = rng() * Math.PI * 2;
    }

    const r01 = Math.min(1, rr / GALAXY_CONFIG.maxRadius);
    const bulgeH = isBulge ? 0.42 * Math.exp(-(rr - 1.48) * 0.9) : 0.32 * Math.exp(-rr * 0.38);
    const diskH = 0.14 + rr * 0.030;
    const y = (rng() + rng() - 1) * (bulgeH + diskH) * (isSpurOrHalo ? 1.25 : 1.0);

    positions[i * 3] = Math.cos(th) * rr;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(th) * rr;

    // 외곽 부드러운 감쇠 + 중심 강착원반 눈부심 억제
    const edgeFade = r01 > 0.8 ? 1 - ((r01 - 0.8) / 0.2) * 0.65 : 1;
    const spurDim = isSpurOrHalo ? 0.58 : inDustLane ? 0.38 : isBulge ? 0.54 : 1.0;

    // 3단계 도트 픽셀 크기·색상 강약 (85% 1.4~2.1px / 13.2% 2.3~3.2px / 1.8% 3.6~4.6px)
    const tier = rng();
    const isOuterYoung = !isBulge && r01 > 0.32 && rng() < 0.07;
    let rgb;
    if (tier < 0.85) {
      sizes[i] = 1.4 + rng() * 0.7;
      if (isBulge) {
        const k = Math.min(1, rr / 2.6);
        rgb = [
          coreBulgeRgb[0] + (midCoreRgb[0] - coreBulgeRgb[0]) * k,
          coreBulgeRgb[1] + (midCoreRgb[1] - coreBulgeRgb[1]) * k,
          coreBulgeRgb[2] + (midCoreRgb[2] - coreBulgeRgb[2]) * k,
        ];
      } else {
        rgb = dustStarColor(r01);
      }
      alphas[i] = Math.min(0.46, (0.12 + Math.pow(1 - r01, 1.25) * 0.34) * (0.65 + rng() * 0.35)) * spurDim * edgeFade;
    } else if (tier < 0.982) {
      sizes[i] = 2.3 + rng() * 0.9;
      if (isOuterYoung) {
        rgb = youngStarRgb;
      } else if (isBulge) {
        rgb = coreBulgeRgb;
      } else {
        const coreMix = Math.max(0, 1 - r01 * 2.5);
        rgb = [
          midStarRgb[0] + (midCoreRgb[0] - midStarRgb[0]) * coreMix,
          midStarRgb[1] + (midCoreRgb[1] - midStarRgb[1]) * coreMix,
          midStarRgb[2] + (midCoreRgb[2] - midStarRgb[2]) * coreMix,
        ];
      }
      alphas[i] = Math.min(0.58, (0.26 + Math.pow(1 - r01, 1.1) * 0.32) * (0.72 + rng() * 0.28)) * spurDim * edgeFade;
    } else {
      sizes[i] = 3.6 + rng() * 1.0;
      rgb = isOuterYoung ? youngStarRgb : heroStarRgb;
      alphas[i] = Math.min(0.62, (0.38 + Math.pow(1 - r01, 0.95) * 0.24) * (0.8 + rng() * 0.2)) * spurDim * edgeFade;
    }

    colors[i * 3] = rgb[0];
    colors[i * 3 + 1] = rgb[1];
    colors[i * 3 + 2] = rgb[2];
    arms[i] = arm;
    phases[i] = rng() * Math.PI * 2;
  }
  return { positions, colors, alphas, sizes, arms, phases };
}

/** 원경 핀포인트 별 데이터 (구면 쉘, 스파이크 없음) */
export function generateFarStarData(count, rng = mulberry32(77)) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const palette = ['#ffffff', '#f4f4f6', '#FF8080', '#FF6363'];
  for (let i = 0; i < count; i++) {
    const u = rng() * 2 - 1;
    const th = rng() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const radius = 70 + rng() * 40;
    positions[i * 3] = Math.cos(th) * s * radius;
    positions[i * 3 + 1] = u * radius;
    positions[i * 3 + 2] = Math.sin(th) * s * radius;
    const roll = rng();
    const hex = roll < 0.62 ? palette[0] : roll < 0.8 ? palette[1] : roll < 0.93 ? palette[2] : palette[3];
    const rgb = toLinear(hexToRgb01(hex));
    const lum = 0.55 + Math.pow(rng(), 2.2) * 0.7;
    colors[i * 3] = rgb[0] * lum;
    colors[i * 3 + 1] = rgb[1] * lum;
    colors[i * 3 + 2] = rgb[2] * lum;
    sizes[i] = 0.9 + Math.pow(rng(), 2.5) * 0.7;
    phases[i] = rng() * Math.PI * 2;
  }
  return { positions, colors, sizes, phases };
}

function wrapPi(a) {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/* ------------------------------------------------------------------ */
/* 셰이더                                                              */
/* ------------------------------------------------------------------ */

const PLANE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BG_FRAGMENT = /* glsl */ `
// 딥 옵시디언 비네팅: 중앙 #05070c → 가장자리 더 깊은 블랙
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 1.45;
  // 선형 작업 공간 값 (옵시디언 톤)
  vec3 center = vec3(0.0004, 0.0006, 0.0011);
  vec3 edge = vec3(0.0001, 0.0002, 0.0004);
  vec3 col = mix(center, edge, smoothstep(0.0, 0.95, d));
  gl_FragColor = vec4(col, 1.0);
}
`;

const FAR_STAR_VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;
uniform float uTime;
uniform float uPixelRatio;
varying vec3 vColor;
void main() {
  float tw = 0.9 + 0.1 * sin(uTime * 0.7 + aPhase);
  vColor = aColor * tw * 1.7;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uPixelRatio, 1.0, 2.2 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`;

const FAR_STAR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 a = abs(gl_PointCoord - 0.5);
  float m = max(a.x, a.y);
  if (m > 0.5) discard;
  float alpha = 1.0 - smoothstep(0.32, 0.50, m);
  gl_FragColor = vec4(vColor, alpha);
}
`;

const SPIRAL_DISK_VERTEX = /* glsl */ `
varying vec2 vDiskXZ;
varying vec3 vWorldPos;
void main() {
  vDiskXZ = position.xz;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SPIRAL_DISK_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uFlowTime;
uniform float uFlowSpeed;
varying vec2 vDiskXZ;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += amp * vnoise(p);
    p = rot * p * 2.05 + vec2(1.7, 9.2);
    amp *= 0.5;
  }
  return v;
}

void main() {
  float r = length(vDiskXZ);
  float maxR = 12.2;
  float r01 = r / maxR;
  if (r01 >= 1.0) discard;

  // 차등 공전 역변환: 별들과 동일한 방향으로 연속 나선 성운이 회전
  float flowAng = uFlowTime * uFlowSpeed / (0.6 + r * 0.45);
  float ca = cos(flowAng);
  float sa = sin(flowAng);
  vec2 rotXZ = vec2(ca * vDiskXZ.x - sa * vDiskXZ.y, sa * vDiskXZ.x + ca * vDiskXZ.y);
  float th = atan(rotXZ.y, rotXZ.x);

  // 연속 로그 나선 위상 + FBM 난류 필라멘트
  float n1 = fbm(rotXZ * 0.46 + vec2(uTime * 0.015, -uTime * 0.012));
  float n2 = fbm(rotXZ * 1.15 - vec2(uTime * 0.02, uTime * 0.018));
  float logSpiral = th - 1.85 * log(max(r, 0.55) / 2.2);
  float armPhase = logSpiral * 3.0;

  // 메인 발광 나선팔 + 보조 지류 리본
  float mainArm = pow(0.5 + 0.5 * cos(armPhase + (n1 - 0.5) * 2.1), 2.2);
  float fineFil = pow(0.5 + 0.5 * cos(armPhase * 2.0 + 1.1 + (n2 - 0.5) * 2.8), 3.0);
  float armDensity = mainArm * (0.65 + 0.6 * n1) + fineFil * 0.28 * n2;

  // 암흑 먼지 띠(Dark Dust Lanes): 밝은 나선팔 안쪽 가장자리를 따라 감기는 성간 암흑 성운
  float dustPhase = armPhase + 0.72 + (n1 - 0.5) * 2.4;
  float dustBand = pow(0.5 + 0.5 * cos(dustPhase), 3.2);
  float dustClump = smoothstep(0.28, 0.76, n2);
  float dustMask = dustBand * dustClump * smoothstep(0.08, 0.24, r01) * (1.0 - smoothstep(0.64, 0.96, r01));

  // 지수 중심핵 벌지 광도 + 외곽 자연스러운 소멸
  float coreGlow = exp(-r01 * r01 * 20.0);
  float diskEnv = smoothstep(1.0, 0.14, r01) * (0.24 + 0.76 * exp(-r01 * 1.9));

  // 천체 사진 색온도 팔레트 (백열 코어 → Signal Coral H-II → 외곽 딥 와인 + 미세 실버 블루)
  vec3 colCore = vec3(1.0, 0.86, 0.78);
  vec3 colPeach = vec3(0.96, 0.36, 0.30);
  vec3 colCoral = vec3(0.92, 0.12, 0.14);
  vec3 colWine = vec3(0.18, 0.03, 0.06);
  vec3 colCoolRim = vec3(0.16, 0.22, 0.38);

  vec3 armCol = mix(colPeach, colCoral, smoothstep(0.12, 0.48, r01));
  armCol = mix(armCol, colWine, smoothstep(0.45, 0.92, r01));
  armCol = mix(armCol, colCoolRim, smoothstep(0.42, 0.88, r01) * (0.14 + 0.18 * n2));

  // H-II 별 탄생 영역 매듭 (나선팔 위 국소 코랄 글로우)
  float h2Knots = smoothstep(0.68, 0.92, n2) * mainArm * smoothstep(0.15, 0.35, r01) * (1.0 - smoothstep(0.7, 0.95, r01));
  vec3 gasCol = armCol * (armDensity * 0.42 + 0.06) + colCoral * h2Knots * 0.45 + colCore * coreGlow * 0.42;

  // 암흑 먼지 띠가 뒤쪽 성운 빛을 실제로 가리며 입체 명암 대비 생성
  vec3 dustCol = vec3(0.002, 0.001, 0.0025);
  vec3 finalCol = mix(gasCol, dustCol, dustMask * 0.82);

  float gasAlpha = (armDensity * 0.40 + coreGlow * 0.50 + 0.05) * diskEnv;
  float finalAlpha = clamp(max(gasAlpha, dustMask * 0.58 * diskEnv), 0.0, 0.78);
  finalAlpha *= smoothstep(1.0, 0.82, r01);
  // 측면(edge-on) 시점에서 2D 평면이 종잇장처럼 보이지 않도록 시야각에 따라 부드럽게 감쇠
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float ndotv = abs(viewDir.y);
  float grazingFade = smoothstep(0.08, 0.42, ndotv);
  finalAlpha *= mix(0.28, 1.0, grazingFade);

  gl_FragColor = vec4(finalCol, finalAlpha);
}
`;

const NEBULA_VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
attribute float aArm;
attribute float aPhase;
uniform float uTime;
uniform float uFlowTime;
uniform float uPixelRatio;
uniform float uFlowSpeed;
uniform float uCamDist;
uniform float uArmBoost0;
uniform float uArmBoost1;
uniform float uArmBoost2;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float radius = length(position.xz);
  // 입자별 각속도 편차 + 밀도파 수직 일렁임 + 미세 난류 표류
  float pHash = fract(sin(aPhase * 12.9898) * 43758.5453);
  float speedJitter = 0.56 + 0.78 * pHash;
  float ang = uFlowTime * (uFlowSpeed * speedJitter) / (0.6 + radius * 0.45);
  float ca = cos(ang);
  float sa = sin(ang);
  float swirlR = sin(uTime * (0.24 + 0.18 * pHash) + aPhase) * (0.42 + radius * 0.045);
  float diskWaveY = sin(atan(position.z, position.x) * 2.0 + radius * 0.42 - uTime * 0.36) * 0.28 * (radius / 11.5);
  float swirlY = cos(uTime * (0.28 + 0.16 * fract(pHash * 3.1)) + aPhase * 1.4) * 0.24 + diskWaveY;
  float scaleR = (radius + swirlR) / max(radius, 0.001);
  vec3 pos = vec3(
    (ca * position.x + sa * position.z) * scaleR,
    position.y + swirlY,
    (-sa * position.x + ca * position.z) * scaleR
  );
  float armBoost = uArmBoost2;
  if (aArm < 0.5) armBoost = uArmBoost0;
  else if (aArm < 1.5) armBoost = uArmBoost1;
  float breathe = 0.88 + 0.12 * sin(uTime * (0.35 + 0.25 * pHash) + aPhase);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  float viewDist = max(-mv.z, 1.0);
  float depthRatio = clamp(uCamDist / viewDist, 0.56, 1.58);
  float perspBright = mix(0.55, 1.24, smoothstep(0.56, 1.44, depthRatio));
  vColor = aColor * (0.72 + armBoost * 0.52) * breathe * perspBright;
  vAlpha = aAlpha * 0.42 * (0.72 + armBoost * 0.45) * mix(0.68, 1.15, smoothstep(0.56, 1.44, depthRatio));
  gl_PointSize = clamp(aSize * uPixelRatio * depthRatio, 20.0 * uPixelRatio, 130.0 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`;

const NEBULA_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 pc = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(pc, pc);
  if (d2 > 1.0) discard;
  // 부드러운 가우시안 안개 볼륨 (가장자리 완전 소멸)
  float edge = 1.0 - d2;
  float g = exp(-d2 * 3.0) * edge * edge;
  gl_FragColor = vec4(vColor, vAlpha * g);
}
`;

const CORE_GLOW_FRAGMENT = /* glsl */ `
uniform float uCorePulse;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 > 1.0) discard;
  float edge = 1.0 - d2;
  // 안쪽 따뜻한 피치 화이트(0.18) + 바깥쪽 넓은 코랄 헤일로(0.10)
  float innerG = exp(-d2 * 14.0) * edge;
  float outerG = exp(-d2 * 3.4) * edge * edge;
  vec3 innerCol = vec3(1.0, 0.87, 0.84);
  vec3 outerCol = vec3(1.0, 0.13, 0.13);
  float pulse = 1.0 + uCorePulse * 0.35;
  vec3 col = innerCol * (0.18 * innerG) + outerCol * (0.10 * outerG);
  float alpha = clamp((0.18 * innerG + 0.10 * outerG) * pulse, 0.0, 0.34);
  gl_FragColor = vec4(col * pulse, alpha);
}
`;

const GALAXY_VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
attribute float aArm;
attribute float aPhase;
uniform float uTime;
uniform float uFlowTime;
uniform float uPixelRatio;
uniform float uFlowSpeed;
uniform float uCamDist;
uniform float uArmBoost0;
uniform float uArmBoost1;
uniform float uArmBoost2;
uniform float uArmBoostBulge;
varying vec3 vColor;
varying float vAlpha;
void main() {
  // 개별 항성 차등 공전 + 밀도파 원반 일렁임 + 주전원(epicyclic) 반경·수직 진동
  float radius = length(position.xz);
  float pHash = fract(sin(aPhase * 12.9898) * 43758.5453);
  float pHash2 = fract(sin(aPhase * 78.233) * 43758.5453);
  float speedJitter = 0.72 + 0.62 * pHash;
  float ang = uFlowTime * (uFlowSpeed * speedJitter) / (0.6 + radius * 0.45);
  float ca = cos(ang);
  float sa = sin(ang);
  float radialDrift = sin(uTime * (0.28 + 0.24 * pHash2) + aPhase) * (0.20 + radius * 0.032);
  float diskWaveY = sin(atan(position.z, position.x) * 2.0 + radius * 0.42 - uTime * 0.36) * 0.26 * (radius / 11.5);
  float verticalDrift = cos(uTime * (0.36 + 0.28 * pHash) + aPhase * 1.37) * (0.14 + radius * 0.018) + diskWaveY;
  float scaleR = (radius + radialDrift) / max(radius, 0.001);
  vec3 pos = vec3(
    (ca * position.x + sa * position.z) * scaleR,
    position.y + verticalDrift,
    (-sa * position.x + ca * position.z) * scaleR
  );
  float armBoost = uArmBoostBulge;
  if (aArm < 0.5) armBoost = uArmBoost0;
  else if (aArm < 1.5) armBoost = uArmBoost1;
  else if (aArm < 2.5) armBoost = uArmBoost2;
  float tw = 0.84 + 0.16 * sin(uTime * (0.7 + 0.6 * pHash2) + aPhase);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  // 3D 원근 감쇠 강화: 전경(가까운 팔)은 더 크고 선명, 후경(먼 팔)은 작고 어둡게
  float viewDist = max(-mv.z, 1.0);
  float depthRatio = clamp(uCamDist / viewDist, 0.52, 1.68);
  float depthSize = pow(depthRatio, 1.25);
  float depthFactor = smoothstep(0.54, 1.48, depthRatio);
  float perspBright = mix(0.30, 0.96, depthFactor);
  vColor = aColor * (0.50 + armBoost * 0.55) * tw * perspBright;
  vAlpha = aAlpha * (0.58 + armBoost * 0.38) * mix(0.52, 1.08, depthFactor);
  gl_PointSize = clamp(aSize * uPixelRatio * depthSize, 1.2, 6.8 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`;

const GALAXY_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  // 고정밀 마이크로 도트 픽셀 (안개/블러 없이 또렷한 픽셀 도트)
  vec2 a = abs(gl_PointCoord - 0.5);
  float m = max(a.x, a.y);
  if (m > 0.5) discard;
  float edge = 1.0 - smoothstep(0.34, 0.50, m);
  gl_FragColor = vec4(vColor, vAlpha * edge);
}
`;

const FILAMENT_VERTEX = /* glsl */ `
attribute float aT;
varying float vT;
void main() {
  vT = aT;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FILAMENT_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uBoost;
uniform float uDim;
uniform vec3 uColor;
varying float vT;
void main() {
  float speed = 1.1 + uBoost * 2.4;
  float w1 = pow(0.5 + 0.5 * sin(vT * 25.13 - uTime * speed * 3.0), 3.0);
  float w2 = pow(0.5 + 0.5 * sin(vT * 25.13 + uTime * speed * 2.4 + 1.7), 3.0);
  float wave = max(w1, w2 * 0.7);
  // 비호버: opacity ~0.32 / 호버·선택: 최대 ~0.80
  vec3 col = uColor * (1.2 + wave * 0.3 + uBoost * 1.8);
  float alpha = (0.32 + wave * 0.03) * (1.0 + uBoost * 1.5) * uDim;
  gl_FragColor = vec4(col, alpha);
}
`;

const CLUSTER_VERTEX = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aAlpha;
uniform float uPixelRatio;
uniform float uCamDist;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float viewDist = max(-mv.z, 1.0);
  float depthRatio = clamp(uCamDist / viewDist, 0.55, 1.65);
  vAlpha = aAlpha * mix(0.45, 1.25, smoothstep(0.55, 1.45, depthRatio));
  gl_PointSize = clamp(aSize * uPixelRatio * depthRatio, 1.5, 54.0 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`;

const CLUSTER_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 a = abs(gl_PointCoord - 0.5);
  float m = max(a.x, a.y);
  if (m > 0.5) discard;
  float edge = 1.0 - smoothstep(0.30, 0.50, m);
  gl_FragColor = vec4(vColor, vAlpha * edge);
}
`;

const PULSE_VERTEX = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
uniform float uPixelRatio;
varying vec3 vColor;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uPixelRatio * (130.0 / -mv.z), 1.0, 14.0 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`;

const PULSE_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 pc = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(pc, pc);
  if (d2 > 1.0) discard;
  float a = exp(-d2 * 3.2);
  gl_FragColor = vec4(vColor * a, a);
}
`;

/* ------------------------------------------------------------------ */
/* 씬                                                                  */
/* ------------------------------------------------------------------ */

export class CosmicNeuralScene {
  constructor(canvas, { reducedMotion = false, quality = null } = {}) {
    if (!canvas) throw new Error('CosmicNeuralScene: canvas가 없습니다');
    this.canvas = canvas;
    this.reducedMotion = !!reducedMotion;
    this.quality = quality ?? detectCosmicQuality({
      width: typeof window !== 'undefined' ? window.innerWidth : 1024,
      hardwareConcurrency: (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 8,
    });

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    if (!renderer.getContext()) {
      renderer.dispose();
      throw new Error('CosmicNeuralScene: WebGL 컨텍스트를 만들 수 없습니다');
    }
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setClearColor(new THREE.Color('#05070c'), 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#05070c');
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.1, 400);
    this.camera.position.set(0, 8, 24);

    this._tmpV = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this._sharedTime = { value: 0 };
    this._sharedFlowTime = { value: 0 };
    this._sharedPixelRatio = { value: renderer.getPixelRatio() };
    this._sharedCamDist = { value: 26 };
    this._sharedCorePulse = { value: 0 };

    this._winW = Math.max(window.innerWidth || 1, 1);
    this._winH = Math.max(window.innerHeight || 1, 1);
    this._stageRect = null;
    this._time = 0;
    this._flowTime = 0;
    this._flowScale = 1;

    // 궤도 카메라 상태
    this._azimuth = -0.7;
    this._polar = initialPolarForAspect(
      (typeof window !== 'undefined' ? window.innerWidth : 1024) / Math.max(typeof window !== 'undefined' ? window.innerHeight : 768, 1),
    );
    this._targetAzimuth = this._azimuth;
    this._targetPolar = this._polar;
    this._radius = 26;
    this._targetRadius = 26;
    this._fitRadius = 26;
    this._lookTarget = new THREE.Vector3(0, 0, 0);
    this._targetLookTarget = new THREE.Vector3(0, 0, 0);
    this._preHoverLookTarget = new THREE.Vector3(0, 0, 0);
    this._hoverZoomId = null;
    this._preHoverRadius = null;
    this._userZoomed = false;
    this._dragging = false;
    this._velAz = 0;
    this._velPol = 0;
    this._nodeFlowPaused = false;

    this._armBoosts = [0.55, 0.55, 0.55];
    this._armBoostTargets = [0.55, 0.55, 0.55];
    this._bulgeBoost = 0.5;
    this._bulgeBoostTarget = 0.5;

    this._filaments = [];
    this._nodeEntries = new Map();
    this._clusterPoints = null;
    this._clusterGeom = null;
    this._clusterMat = null;
    this._clusterPosAttr = null;
    this._clusterColorAttr = null;
    this._clusterAlphaAttr = null;
    this._clusterMeta = [];
    this._pulseParticles = [];
    this._pulsePoints = null;
    this._pulseGeom = null;
    this._pulseMat = null;
    this._pulsePosAttr = null;
    this._pulseColorAttr = null;
    this.projectedNodes = new Map();
    this.coreScreen = { x: 0, y: 0, scale: 1, alpha: 1 };
    this._focus = { activeId: null, selectedId: null, visibleIds: null };
    this._galaxyVisible = true;
    this._corePulse = 0;
    this._dirty = true;
    this._running = false;
    this._paused = false;
    this._disposed = false;
    this._lastTs = 0;
    this._rafId = 0;
    this._origin = new THREE.Vector3(0, 0, 0);

    this._galaxyGroup = new THREE.Group();
    this.scene.add(this._galaxyGroup);

    this._buildBackground();
    this._buildFarStars();
    this._buildGalaxy();
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // 극도로 절제된 블룸 (눈부심 방지)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this._winW, this._winH),
      0.04,
      0.25,
      0.96,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this._onWindowResize = () => {
      if (this._disposed) return;
      this.resize(window.innerWidth, window.innerHeight, this._stageRect);
    };
    this._onVisibility = () => {
      this.setPaused(typeof document !== 'undefined' ? document.hidden : false);
    };
    this._frame = (ts) => this._tick(ts);
    window.addEventListener('resize', this._onWindowResize, { passive: true });
    document.addEventListener('visibilitychange', this._onVisibility);

    this.resize(this._winW, this._winH, null);
  }

  /* ------------------------------ 구축 ------------------------------ */

  _buildBackground() {
    const mat = new THREE.ShaderMaterial({
      vertexShader: PLANE_VERTEX,
      fragmentShader: BG_FRAGMENT,
      depthWrite: false,
      depthTest: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), mat);
    mesh.renderOrder = -10;
    mesh.frustumCulled = false;
    this._bgMesh = mesh;
    this.scene.add(mesh);
  }

  _buildFarStars() {
    const data = generateFarStarData(this.quality.farStarCount, mulberry32(77));
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(data.colors, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(data.sizes, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(data.phases, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this._sharedTime,
        uPixelRatio: this._sharedPixelRatio,
      },
      vertexShader: FAR_STAR_VERTEX,
      fragmentShader: FAR_STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geom, mat);
    points.renderOrder = -9;
    points.frustumCulled = false;
    this._farStars = points;
    this.scene.add(points);
  }

  _buildSpiralDisk() {
    const geom = new THREE.PlaneGeometry(25, 25, 1, 1);
    geom.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this._sharedTime,
        uFlowTime: this._sharedFlowTime,
        uFlowSpeed: { value: GALAXY_FLOW_SPEED },
      },
      vertexShader: SPIRAL_DISK_VERTEX,
      fragmentShader: SPIRAL_DISK_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.renderOrder = -3;
    mesh.frustumCulled = false;
    this._spiralDisk = mesh;
    this._galaxyGroup.add(mesh);
  }

  _buildNebula() {
    const data = generateNebulaData(this.quality.nebulaCount ?? 360, mulberry32(3037));
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(data.colors, 3));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(data.alphas, 1));
    geom.setAttribute('aSize', new THREE.BufferAttribute(data.sizes, 1));
    geom.setAttribute('aArm', new THREE.BufferAttribute(data.arms, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(data.phases, 1));
    this._nebulaUniforms = {
      uTime: this._sharedTime,
      uFlowTime: this._sharedFlowTime,
      uPixelRatio: this._sharedPixelRatio,
      uFlowSpeed: { value: GALAXY_FLOW_SPEED },
      uCamDist: this._sharedCamDist,
      uArmBoost0: { value: 0.55 },
      uArmBoost1: { value: 0.55 },
      uArmBoost2: { value: 0.55 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this._nebulaUniforms,
      vertexShader: NEBULA_VERTEX,
      fragmentShader: NEBULA_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geom, mat);
    points.renderOrder = -2;
    points.frustumCulled = false;
    this._nebulaPoints = points;
    this._galaxyGroup.add(points);
  }

  _buildCoreGlow() {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uCorePulse: this._sharedCorePulse,
      },
      vertexShader: PLANE_VERTEX,
      fragmentShader: CORE_GLOW_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), mat);
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    this._coreGlow = mesh;
    this._galaxyGroup.add(mesh);
  }

  _buildGalaxy() {
    const data = generateGalaxyData(this.quality.galaxyCount, mulberry32(2026));
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(data.colors, 3));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(data.alphas, 1));
    geom.setAttribute('aSize', new THREE.BufferAttribute(data.sizes, 1));
    geom.setAttribute('aArm', new THREE.BufferAttribute(data.arms, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(data.phases, 1));
    this._galaxyUniforms = {
      uTime: this._sharedTime,
      uFlowTime: this._sharedFlowTime,
      uPixelRatio: this._sharedPixelRatio,
      uFlowSpeed: { value: GALAXY_FLOW_SPEED },
      uCamDist: this._sharedCamDist,
      uArmBoost0: { value: 0.55 },
      uArmBoost1: { value: 0.55 },
      uArmBoost2: { value: 0.55 },
      uArmBoostBulge: { value: 0.5 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this._galaxyUniforms,
      vertexShader: GALAXY_VERTEX,
      fragmentShader: GALAXY_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geom, mat);
    points.renderOrder = 0;
    points.frustumCulled = false;
    this._galaxyGroup.add(points);
  }

  /* --------------------------- 그래프/앵커 --------------------------- */

  setGraph({ services = [], edges = [] } = {}) {
    if (this._disposed) return;
    this._clearFilaments();

    const anchors = assignGalaxyAnchors(services);
    this._nodeEntries = new Map();
    this.projectedNodes = new Map();
    for (const [id, anchor] of anchors) {
      const svc = services.find((s) => s.id === id);
      const basePos = [anchor.position[0], anchor.position[1], anchor.position[2]];
      const flowPhase = hash01(`${id}:flow`) * Math.PI * 2;
      const curPos = rotatePositionByFlow(basePos, this._flowTime, flowPhase);
      const entry = {
        id,
        arm: anchor.arm,
        radius: anchor.radius,
        flowPhase,
        baseLocal: basePos,
        local: new THREE.Vector3(curPos[0], curPos[1], curPos[2]),
        projected: { x: 0, y: 0, scale: 1, alpha: 1 },
        colorHex: typeof svc?.nodeColor === 'string' ? svc.nodeColor : '#FF6363',
      };
      this._nodeEntries.set(id, entry);
      this.projectedNodes.set(id, entry.projected);
    }

    const filaments = [];
    const particles = [];
    edges.forEach((edge, edgeIdx) => {
      const a = this._endpointLocal(edge.source);
      const b = this._endpointLocal(edge.target);
      if (!a || !b) return;
      const curve = new THREE.CubicBezierCurve3(
        a.clone(), new THREE.Vector3(), new THREE.Vector3(), b.clone(),
      );
      const bendSign = ((edgeIdx * 37) % 10) / 10 - 0.5 >= 0 ? 1 : -1;
      const bendFactor = (0.045 + ((edgeIdx * 29) % 10) / 10 * 0.05) * bendSign;
      const lift = 0.14 + ((edgeIdx * 13) % 10) / 10 * 0.26;

      const positions = new Float32Array((FILAMENT_SEGMENTS + 1) * 3);
      const ts = new Float32Array(FILAMENT_SEGMENTS + 1);
      for (let i = 0; i <= FILAMENT_SEGMENTS; i++) {
        ts[i] = i / FILAMENT_SEGMENTS;
      }
      const geom = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(positions, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      geom.setAttribute('position', posAttr);
      geom.setAttribute('aT', new THREE.BufferAttribute(ts, 1));
      // Signal Coral 단색 통일
      const baseColor = new THREE.Color('#FF7A7A');
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: this._sharedTime,
          uBoost: { value: 0 },
          uDim: { value: 1 },
          uColor: { value: baseColor },
        },
        vertexShader: FILAMENT_VERTEX,
        fragmentShader: FILAMENT_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(geom, mat);
      line.renderOrder = 3;
      line.frustumCulled = false;
      this._galaxyGroup.add(line);

      const fil = {
        sourceId: edge.source,
        targetId: edge.target,
        weight: edge.weight ?? 0.3,
        bendFactor,
        lift,
        curve,
        line,
        geom,
        posAttr,
        mat,
        baseColor: baseColor.clone(),
        boost: 0,
        targetBoost: 0,
        dim: 1,
        targetDim: 1,
      };
      this._syncFilamentGeometry(fil);
      filaments.push(fil);
      for (let p = 0; p < PULSES_PER_EDGE; p++) {
        particles.push({
          edgeIdx: filaments.length - 1,
          t: (p + 1) / (PULSES_PER_EDGE + 1) + ((edgeIdx * 13 + p * 7) % 10) * 0.013,
          dir: p % 2 === 0 ? 1 : -1,
          speed: 0.11 + ((edgeIdx * 17 + p * 11) % 10) * 0.007 + (edge.weight ?? 0.3) * 0.05,
        });
      }
    });
    this._filaments = filaments;
    this._pulseParticles = particles;
    this._buildNodeClusters();
    this._buildPulsePoints();
    this._applyFocusTargets();
    this._galaxyGroup.updateMatrixWorld(true);
    this._updateProjections();
    this._dirty = true;
  }

  /** 각 서비스 노드 위치에 3D 로컬 성단(H-II 글로우 + 미세 공전 별무리)을 생성해 은하와 유기적으로 융합 */
  _buildNodeClusters() {
    const entries = [...this._nodeEntries.values()];
    if (entries.length === 0) return;
    const sparksPerNode = 10;
    const perNode = 1 + sparksPerNode;
    const total = entries.length * perNode;
    const positions = new Float32Array(total * 3);
    const colors = new Float32Array(total * 3);
    const alphas = new Float32Array(total);
    const sizes = new Float32Array(total);
    const meta = [];

    const sparkWarmRgb = toLinear(hexToRgb01('#FFF4F0'));

    entries.forEach((entry, nIdx) => {
      const rng = mulberry32(Math.floor(hash01(entry.id) * 100000) + nIdx * 97 + 13);
      const nodeRgb = toLinear(hexToRgb01(entry.colorHex || '#38BDF8'));
      // 0번: 노드 중심 미세 도트 앵커 (각 서비스 고유 액센트 컬러)
      const baseIdx = nIdx * perNode;
      sizes[baseIdx] = 2.8;
      colors[baseIdx * 3] = nodeRgb[0];
      colors[baseIdx * 3 + 1] = nodeRgb[1];
      colors[baseIdx * 3 + 2] = nodeRgb[2];
      alphas[baseIdx] = 0.42;
      meta.push({ entry, isHalo: true, idx: baseIdx });

      // 1~10번: 노드 주변을 3D로 천천히 감도는 미세 성단 별무리
      for (let s = 0; s < sparksPerNode; s++) {
        const idx = baseIdx + 1 + s;
        const orbitR = 0.34 + rng() * 0.58;
        const theta0 = rng() * Math.PI * 2;
        const tiltY = (rng() - 0.5) * 0.38;
        const speed = (0.35 + rng() * 0.55) * (s % 2 === 0 ? 1 : -1);
        const isWarm = rng() < 0.35;
        const rgb = isWarm ? sparkWarmRgb : nodeRgb;
        sizes[idx] = 1.6 + rng() * 1.8;
        colors[idx * 3] = rgb[0];
        colors[idx * 3 + 1] = rgb[1];
        colors[idx * 3 + 2] = rgb[2];
        alphas[idx] = 0.45 + rng() * 0.35;
        meta.push({ entry, isHalo: false, idx, orbitR, theta0, tiltY, speed, baseAlpha: alphas[idx] });
      }
    });

    this._clusterGeom = new THREE.BufferGeometry();
    this._clusterPosAttr = new THREE.BufferAttribute(positions, 3);
    this._clusterPosAttr.setUsage(THREE.DynamicDrawUsage);
    this._clusterColorAttr = new THREE.BufferAttribute(colors, 3);
    this._clusterAlphaAttr = new THREE.BufferAttribute(alphas, 1);
    this._clusterAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this._clusterGeom.setAttribute('position', this._clusterPosAttr);
    this._clusterGeom.setAttribute('aColor', this._clusterColorAttr);
    this._clusterGeom.setAttribute('aAlpha', this._clusterAlphaAttr);
    this._clusterGeom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this._clusterMat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: this._sharedPixelRatio,
        uCamDist: this._sharedCamDist,
      },
      vertexShader: CLUSTER_VERTEX,
      fragmentShader: CLUSTER_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._clusterPoints = new THREE.Points(this._clusterGeom, this._clusterMat);
    this._clusterPoints.renderOrder = 2;
    this._clusterPoints.frustumCulled = false;
    this._clusterMeta = meta;
    this._galaxyGroup.add(this._clusterPoints);
    this._updateNodeClusters();
  }

  _updateNodeClusters() {
    if (!this._clusterPoints || this._clusterMeta.length === 0) return;
    const posArr = this._clusterPosAttr.array;
    const alphaArr = this._clusterAlphaAttr.array;
    const t = this._time;
    const { activeId, selectedId, visibleIds } = this._focus;
    for (const item of this._clusterMeta) {
      const { entry, isHalo, idx } = item;
      const p = entry.local;
      const isFocused = activeId === entry.id || selectedId === entry.id;
      const isHidden = visibleIds && !visibleIds.has(entry.id);
      if (isHalo) {
        posArr[idx * 3] = p.x;
        posArr[idx * 3 + 1] = p.y;
        posArr[idx * 3 + 2] = p.z;
        alphaArr[idx] = isHidden ? 0.04 : isFocused ? 0.44 : 0.20;
      } else {
        const a = item.theta0 + t * item.speed;
        posArr[idx * 3] = p.x + Math.cos(a) * item.orbitR;
        posArr[idx * 3 + 1] = p.y + Math.sin(a * 0.7) * item.tiltY;
        posArr[idx * 3 + 2] = p.z + Math.sin(a) * item.orbitR;
        alphaArr[idx] = (isHidden ? 0.1 : isFocused ? 1.0 : 0.72) * item.baseAlpha;
      }
    }
    this._clusterPosAttr.needsUpdate = true;
    this._clusterAlphaAttr.needsUpdate = true;
  }

  _endpointLocal(id) {
    if (id === CORE_NODE_ID) return this._origin;
    return this._nodeEntries.get(id)?.local ?? null;
  }

  _syncFilamentGeometry(fil) {
    const a = this._endpointLocal(fil.sourceId);
    const b = this._endpointLocal(fil.targetId);
    if (!a || !b) return;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 0.001;
    const px = -dz / len;
    const pz = dx / len;
    const bendAmt = len * fil.bendFactor;
    fil.curve.v0.copy(a);
    fil.curve.v3.copy(b);
    fil.curve.v1.set(a.x + dx * 0.33 + px * bendAmt, a.y + (b.y - a.y) * 0.33 + fil.lift, a.z + dz * 0.33 + pz * bendAmt);
    fil.curve.v2.set(a.x + dx * 0.66 - px * bendAmt * 0.55, a.y + (b.y - a.y) * 0.66 + fil.lift * 0.6, a.z + dz * 0.66 - pz * bendAmt * 0.55);
    const posArr = fil.posAttr.array;
    const tmp = this._tmpV;
    for (let i = 0; i <= FILAMENT_SEGMENTS; i++) {
      fil.curve.getPoint(i / FILAMENT_SEGMENTS, tmp);
      posArr[i * 3] = tmp.x;
      posArr[i * 3 + 1] = tmp.y;
      posArr[i * 3 + 2] = tmp.z;
    }
    fil.posAttr.needsUpdate = true;
  }

  _syncFlowPositions() {
    for (const entry of this._nodeEntries.values()) {
      const next = rotatePositionByFlow(entry.baseLocal, this._flowTime, entry.flowPhase);
      entry.local.set(next[0], next[1], next[2]);
    }
    for (const fil of this._filaments) {
      this._syncFilamentGeometry(fil);
    }
  }

  _buildPulsePoints() {
    const count = this._pulseParticles.length;
    if (count === 0) return;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) sizes[i] = 0.5 + (i % PULSES_PER_EDGE) * 0.18;
    this._pulseGeom = new THREE.BufferGeometry();
    this._pulsePosAttr = new THREE.BufferAttribute(positions, 3);
    this._pulsePosAttr.setUsage(THREE.DynamicDrawUsage);
    this._pulseColorAttr = new THREE.BufferAttribute(colors, 3);
    this._pulseColorAttr.setUsage(THREE.DynamicDrawUsage);
    this._pulseGeom.setAttribute('position', this._pulsePosAttr);
    this._pulseGeom.setAttribute('aColor', this._pulseColorAttr);
    this._pulseGeom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this._pulseMat = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: this._sharedPixelRatio },
      vertexShader: PULSE_VERTEX,
      fragmentShader: PULSE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._pulsePoints = new THREE.Points(this._pulseGeom, this._pulseMat);
    this._pulsePoints.renderOrder = 4;
    this._pulsePoints.frustumCulled = false;
    this._galaxyGroup.add(this._pulsePoints);
  }

  _clearFilaments() {
    for (const fil of this._filaments) {
      this._galaxyGroup.remove(fil.line);
      fil.geom.dispose();
      fil.mat.dispose();
    }
    this._filaments = [];
    if (this._clusterPoints) {
      this._galaxyGroup.remove(this._clusterPoints);
      this._clusterGeom?.dispose();
      this._clusterMat?.dispose();
      this._clusterPoints = null;
      this._clusterGeom = null;
      this._clusterMat = null;
      this._clusterPosAttr = null;
      this._clusterColorAttr = null;
      this._clusterAlphaAttr = null;
      this._clusterMeta = [];
    }
    if (this._pulsePoints) {
      this._galaxyGroup.remove(this._pulsePoints);
      this._pulseGeom?.dispose();
      this._pulseMat?.dispose();
      this._pulsePoints = null;
      this._pulseGeom = null;
      this._pulseMat = null;
    }
    this._pulseParticles = [];
  }

  /* --------------------------- 포커스/하이라이트 --------------------------- */

  setFocus({ activeId = null, selectedId = null, visibleIds = null } = {}) {
    this._focus = {
      activeId: activeId ?? null,
      selectedId: selectedId ?? null,
      visibleIds: visibleIds ? new Set(visibleIds) : null,
    };
    // 호버/핀 선택 중에는 노드 그룹 공전을 멈춰 클릭 안정성 유지 (입자 셰이더 흐름은 계속)
    this._nodeFlowPaused = (activeId !== null && activeId !== undefined)
      || (selectedId !== null && selectedId !== undefined);
    this._applyFocusTargets();
    this._dirty = true;
  }

  _applyFocusTargets() {
    const { activeId, selectedId, visibleIds } = this._focus;
    const isVisible = (id) => id === CORE_NODE_ID || !visibleIds || visibleIds.has(id);
    for (const fil of this._filaments) {
      const touchesActive = activeId !== null && (fil.sourceId === activeId || fil.targetId === activeId);
      const touchesSelected = selectedId !== null && selectedId !== activeId
        && (fil.sourceId === selectedId || fil.targetId === selectedId);
      fil.targetBoost = touchesActive ? 1 : touchesSelected ? 0.55 : 0;
      let dim = 1;
      if ((activeId !== null || selectedId !== null) && !touchesActive && !touchesSelected) dim = 0.3;
      if (!isVisible(fil.sourceId) || !isVisible(fil.targetId)) dim *= 0.14;
      fil.targetDim = dim;
    }
    // 나선팔 하이라이트: 보이는 노드가 있는 팔 / 활성 노드 팔
    const filtering = visibleIds && visibleIds.size > 0 && visibleIds.size < this._nodeEntries.size;
    for (let arm = 0; arm < 3; arm++) {
      let target = 0.55;
      if (filtering) {
        let hasVisible = false;
        for (const entry of this._nodeEntries.values()) {
          if (entry.arm === arm && visibleIds.has(entry.id)) { hasVisible = true; break; }
        }
        target = hasVisible ? 1.0 : 0.22;
      }
      const activeEntry = activeId ? this._nodeEntries.get(activeId) : null;
      if (activeEntry && activeEntry.arm === arm) target = 1.25;
      this._armBoostTargets[arm] = target;
    }
    this._bulgeBoostTarget = filtering ? 0.75 : 0.5;
  }

  /* --------------------------- 인터랙션 API --------------------------- */

  orbitStart() {
    this._dragging = true;
    this._velAz = 0;
    this._velPol = 0;
    this._hoverZoomId = null;
    this._preHoverRadius = null;
    this._targetLookTarget.set(0, 0, 0);
    this._dirty = true;
  }

  orbitBy(dxPx, dyPx) {
    // 그랩 방식: 오른쪽으로 끌면 앞면이 오른쪽으로, 아래로 끌면 앞면이 아래로 따라온다
    this._targetAzimuth -= (dxPx || 0) * ORBIT_SENSITIVITY;
    this._targetPolar = orbitPolarAfterDrag(this._targetPolar, dyPx || 0);
    this._dirty = true;
  }

  orbitEnd(velXpxPerSec = 0, velYpxPerSec = 0) {
    this._dragging = false;
    this._velAz = -(velXpxPerSec || 0) * ORBIT_SENSITIVITY;
    this._velPol = orbitPolarVelocity(velYpxPerSec || 0);
    this._dirty = true;
  }

  zoomBy(deltaY) {
    const d = deltaY || 0;
    this._hoverZoomId = null;
    this._preHoverRadius = null;
    this._targetRadius = clamp(this._targetRadius * Math.exp(d * 0.0011), GALAXY_CONFIG.zoomMin, GALAXY_CONFIG.zoomMax);
    this._userZoomed = true;
    this._dirty = true;
  }

  /** 호버 시 해당 노드의 화면 좌표(커서 위치)를 정확히 고정한 채 주변 은하만 확대 */
  setHoverZoom(id) {
    const entry = id ? this._nodeEntries.get(id) : null;
    if (!entry || this._disposed) {
      this.clearHoverZoom();
      return;
    }
    if (this._hoverZoomId === null) {
      this._preHoverRadius = this._radius;
      this._preHoverLookTarget.copy(this._lookTarget);
    }
    this._hoverZoomId = id;
    const baseR = Math.max(this._preHoverRadius ?? this._radius, 0.001);
    const nextR = clamp(baseR * 0.72, GALAXY_CONFIG.zoomMin, GALAXY_CONFIG.zoomMax);
    const actualK = nextR / baseR;
    this._targetRadius = nextR;
    this._galaxyGroup.updateMatrixWorld(true);
    const tmp = this._tmpV.copy(entry.local);
    this._galaxyGroup.localToWorld(tmp);
    // C1 = P + actualK * (C0 - P) ⇔ L1 = (1 - actualK) * P + actualK * L0
    // 동일한 보간 계수로 _radius·_lookTarget을 이동하면 P의 화면 픽셀 좌표가 0px 고정됨
    this._targetLookTarget
      .copy(this._preHoverLookTarget)
      .multiplyScalar(actualK)
      .addScaledVector(tmp, 1 - actualK);
    this._dirty = true;
  }

  /** 호버 해제 시 확대 전 카메라 거리·중심으로 부드럽게 복귀 */
  clearHoverZoom() {
    if (this._hoverZoomId === null && this._preHoverRadius === null) return;
    this._hoverZoomId = null;
    if (this._preHoverRadius !== null) {
      this._targetRadius = this._preHoverRadius;
      this._preHoverRadius = null;
    }
    this._targetLookTarget.copy(this._preHoverLookTarget);
    this._preHoverLookTarget.set(0, 0, 0);
    this._dirty = true;
  }

  focusNode(id) {
    const entry = this._nodeEntries.get(id);
    if (!entry || this._disposed) return;
    this._galaxyGroup.updateMatrixWorld(true);
    const tmp = this._tmpV;
    tmp.copy(entry.local);
    this._galaxyGroup.localToWorld(tmp);
    const angle = Math.atan2(tmp.x, tmp.z);
    const delta = wrapPi(angle - this._targetAzimuth);
    this._targetAzimuth += delta * 0.3;
    this._targetPolar = clamp(
      this._targetPolar + (GALAXY_CONFIG.initialPolar - this._targetPolar) * 0.25,
      GALAXY_CONFIG.polarMin,
      GALAXY_CONFIG.polarMax,
    );
    this._dirty = true;
  }

  setGalaxyVisible(visible) {
    this._galaxyVisible = !!visible;
    this._galaxyGroup.visible = this._galaxyVisible;
    this._dirty = true;
  }

  // 하위 호환: 그리드 뷰에서 은하 전체를 숨긴다
  setFilamentsVisible(visible) {
    this.setGalaxyVisible(visible);
  }

  pulseCore() {
    this._corePulse = 1;
    this._dirty = true;
  }

  setReducedMotion(reduced) {
    this.reducedMotion = !!reduced;
    if (this.reducedMotion) {
      this._velAz = 0;
      this._velPol = 0;
    }
    this._dirty = true;
  }

  setPaused(paused) {
    this._paused = !!paused;
    if (!this._paused) this._lastTs = performance.now();
  }

  getProjected(id) {
    return this.projectedNodes.get(id) ?? null;
  }

  /* --------------------------- 투영 동기화 --------------------------- */

  _projectToStage(worldVec, out) {
    const v = this._tmpV2.copy(worldVec).project(this.camera);
    const rect = this._stageRect;
    const left = rect ? rect.left : 0;
    const top = rect ? rect.top : 0;
    out.x = (v.x * 0.5 + 0.5) * this._winW - left;
    out.y = (-v.y * 0.5 + 0.5) * this._winH - top;
    return v.z;
  }

  _updateProjections() {
    if (this._disposed) return;
    const camPos = this.camera.position;
    const tmp = this._tmpV;
    tmp.set(0, 0, 0);
    const coreDist = camPos.distanceTo(tmp);
    this._projectToStage(tmp, this.coreScreen);
    // 기준 핏 거리(_fitRadius) 대비 실제 카메라 거리로 투영 스케일 계산 → 휠 줌·호버 줌에 비례해 확대·축소
    this.coreScreen.scale = clamp(this._fitRadius / Math.max(coreDist, 0.001), 0.45, 2.4);
    this.coreScreen.alpha = 1;

    for (const entry of this._nodeEntries.values()) {
      tmp.copy(entry.local);
      this._galaxyGroup.localToWorld(tmp);
      const dist = camPos.distanceTo(tmp);
      const z = this._projectToStage(tmp, entry.projected);
      // 3D 원근 깊이감 + 중심핵 뒤쪽(후경) 성간 안개 감쇠
      const depthRatio = this._radius / Math.max(dist, 0.001);
      const scale = clamp(Math.pow(depthRatio, 1.08), 0.70, 1.28);
      const behindCore = dist > coreDist + 1.2;
      const baseAlpha = clamp(0.42 + Math.pow(depthRatio, 1.45) * 0.58, 0.44, 1.0);
      entry.projected.scale = scale;
      entry.projected.alpha = behindCore ? baseAlpha * 0.88 : baseAlpha;
      entry.projected.dist = dist;
      entry.projected.behindCore = behindCore;
      entry.projected.behind = z > 1;
    }
  }

  /* --------------------------- 리사이즈/루프 --------------------------- */

  _defaultRadius(winW, winH) {
    return galaxyFitRadius(winW, winH, this._stageRect);
  }

  resize(winW, winH, stageRect) {
    if (this._disposed || !(winW > 0) || !(winH > 0)) return;
    this._winW = winW;
    this._winH = winH;
    this._stageRect = stageRect && stageRect.width > 0
      ? { left: stageRect.left || 0, top: stageRect.top || 0, width: stageRect.width, height: stageRect.height }
      : null;
    this.camera.aspect = winW / winH;
    // 은하 중심(원점)이 스테이지 중앙보다 약간 위에 오도록 뷰 오프셋 적용 (전경 하단 노드 잘림 방지)
    if (this._stageRect) {
      const dy = (this._stageRect.top + this._stageRect.height / 2 - this._stageRect.height * 0.085) - winH / 2;
      const dx = (this._stageRect.left + this._stageRect.width / 2) - winW / 2;
      this.camera.setViewOffset(winW, winH, dx, -dy, winW, winH);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(winW, winH, false);
    this.composer.setSize(winW, winH);
    this._sharedPixelRatio.value = this.renderer.getPixelRatio();
    const fitD = this._defaultRadius(winW, winH);
    this._fitRadius = fitD;
    if (!this._userZoomed) {
      this._targetRadius = fitD;
      this._radius = fitD;
    }
    this._galaxyGroup.updateMatrixWorld(true);
    this._updateProjections();
    this._dirty = true;
    if (!this._running) this.render();
  }

  start() {
    if (this._running || this._disposed) return;
    this._running = true;
    this._lastTs = performance.now();
    this._rafId = requestAnimationFrame(this._frame);
  }

  stop() {
    this._running = false;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = 0;
  }

  _tick(ts) {
    if (!this._running || this._disposed) return;
    const dt = Math.min(0.05, Math.max(0, (ts - this._lastTs) / 1000));
    this._lastTs = ts;
    if (!this._paused && !(typeof document !== 'undefined' && document.hidden)) {
      this.update(dt);
      if (!this.reducedMotion || this._dirty) {
        this.render();
        this._dirty = false;
      }
    }
    this._rafId = requestAnimationFrame(this._frame);
  }

  update(dtSec) {
    if (this._disposed) return;
    const dt = Math.min(Math.max(dtSec || 0, 0), 0.05);
    if (!this.reducedMotion) {
      this._time += dt;
      this._sharedTime.value = this._time;
      // 배경 성운·항성과 서비스 노드·필라멘트가 동일한 차등 공전 시간(uFlowTime)을 공유
      const flowActive = shouldAdvanceNodeFlow({
        reducedMotion: this.reducedMotion,
        dragging: this._dragging,
        flowPaused: this._nodeFlowPaused,
      });
      const flowTarget = flowActive ? 1 : 0;
      const flowRate = flowActive ? 5 : 24;
      this._flowScale += (flowTarget - this._flowScale) * Math.min(1, dt * flowRate);
      if (this._flowScale > 0.001) {
        this._flowTime += dt * this._flowScale;
        this._sharedFlowTime.value = this._flowTime;
        this._syncFlowPositions();
      }
      if (!this._dragging) {
        // 관성 감쇠
        if (Math.abs(this._velAz) > 0.0001 || Math.abs(this._velPol) > 0.0001) {
          this._targetAzimuth += this._velAz * dt;
          this._targetPolar = clamp(this._targetPolar + this._velPol * dt, GALAXY_CONFIG.polarMin, GALAXY_CONFIG.polarMax);
          const decay = Math.exp(-dt * 2.4);
          this._velAz *= decay;
          this._velPol *= decay;
        }
      }
    }

    // 궤도 카메라 damped lerp — _radius와 _lookTarget이 정확히 같은 k로 보간해 커서 아래 노드 화면 좌표 고정
    const k = Math.min(1, dt * 8.5);
    this._azimuth += (this._targetAzimuth - this._azimuth) * k;
    this._polar += (this._targetPolar - this._polar) * k;
    this._radius += (this._targetRadius - this._radius) * k;
    this._lookTarget.lerp(this._targetLookTarget, k);
    const az = this._azimuth;
    const pol = clamp(this._polar, GALAXY_CONFIG.polarMin, GALAXY_CONFIG.polarMax);
    const sp = Math.sin(pol);
    this.camera.position.set(
      this._lookTarget.x + this._radius * sp * Math.sin(az),
      this._lookTarget.y + this._radius * Math.cos(pol),
      this._lookTarget.z + this._radius * sp * Math.cos(az),
    );
    this.camera.lookAt(this._lookTarget);

    // 빌보드 배경/코어 광휘 + 원근 기준 거리 동기화
    this._sharedCamDist.value = this._radius;
    if (this._corePulse > 0) {
      this._corePulse = Math.max(0, this._corePulse - dt * 1.6);
    }
    this._sharedCorePulse.value = this._corePulse;
    this._bgMesh.lookAt(this.camera.position);
    if (this._coreGlow) this._coreGlow.lookAt(this.camera.position);

    // 팔 하이라이트 보간
    const boostK = Math.min(1, dt * 4.5);
    for (let i = 0; i < 3; i++) {
      this._armBoosts[i] += (this._armBoostTargets[i] - this._armBoosts[i]) * boostK;
    }
    this._bulgeBoost += (this._bulgeBoostTarget - this._bulgeBoost) * boostK;
    this._galaxyUniforms.uArmBoost0.value = this._armBoosts[0];
    this._galaxyUniforms.uArmBoost1.value = this._armBoosts[1];
    this._galaxyUniforms.uArmBoost2.value = this._armBoosts[2];
    this._galaxyUniforms.uArmBoostBulge.value = this._bulgeBoost;
    if (this._nebulaUniforms) {
      this._nebulaUniforms.uArmBoost0.value = this._armBoosts[0];
      this._nebulaUniforms.uArmBoost1.value = this._armBoosts[1];
      this._nebulaUniforms.uArmBoost2.value = this._armBoosts[2];
    }

    // 필라멘트 부스트/디밍
    for (const fil of this._filaments) {
      fil.boost += (fil.targetBoost - fil.boost) * boostK;
      fil.dim += (fil.targetDim - fil.dim) * boostK;
      fil.mat.uniforms.uBoost.value = fil.boost;
      fil.mat.uniforms.uDim.value = fil.dim;
    }
    this._updateNodeClusters();
    this._updatePulses(dt);
    this._galaxyGroup.updateMatrixWorld(true);
    this._updateProjections();
  }

  _updatePulses(dt) {
    if (!this._pulsePoints || this._pulseParticles.length === 0) return;
    const tmp = this._tmpV;
    const posArr = this._pulsePosAttr.array;
    const colArr = this._pulseColorAttr.array;
    this._pulseParticles.forEach((particle, i) => {
      const fil = this._filaments[particle.edgeIdx];
      if (!fil) return;
      if (!this.reducedMotion) {
        const speed = particle.speed * (1 + fil.boost * 1.9);
        particle.t += particle.dir * speed * dt;
        if (particle.t > 1) particle.t -= 1;
        if (particle.t < 0) particle.t += 1;
      }
      fil.curve.getPoint(particle.t, tmp);
      posArr[i * 3] = tmp.x;
      posArr[i * 3 + 1] = tmp.y;
      posArr[i * 3 + 2] = tmp.z;
      const fade = Math.sin(Math.min(1, Math.max(0, particle.t)) * Math.PI);
      const gain = (0.55 + fil.boost * 2.0) * fil.dim * (0.35 + fade * 0.65);
      colArr[i * 3] = fil.baseColor.r * gain * 1.9;
      colArr[i * 3 + 1] = fil.baseColor.g * gain * 1.9;
      colArr[i * 3 + 2] = fil.baseColor.b * gain * 1.9;
    });
    this._pulsePosAttr.needsUpdate = true;
    this._pulseColorAttr.needsUpdate = true;
  }

  render() {
    if (this._disposed || !this.composer) return;
    this.composer.render();
  }

  renderOnce() {
    this.update(0);
    this._dirty = false;
    this.render();
  }

  /* --------------------------- 정리 --------------------------- */

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.stop();
    window.removeEventListener('resize', this._onWindowResize);
    document.removeEventListener('visibilitychange', this._onVisibility);
    this._clearFilaments();
    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      const materials = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const mat of materials) {
        for (const value of Object.values(mat)) {
          if (value && typeof value === 'object' && value.isTexture) value.dispose();
        }
        mat.dispose();
      }
    });
    if (this.bloomPass?.dispose) this.bloomPass.dispose();
    if (this.composer?.dispose) this.composer.dispose();
    this.renderer.dispose();
  }
}

