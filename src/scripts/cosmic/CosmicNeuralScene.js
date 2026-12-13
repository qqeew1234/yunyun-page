// Neural Galaxy — Three.js 로그 나선 은하 배경 + 3D 시냅스 필라멘트.
// 칠흑 배경 위에 나선팔 입자 은하가 떠 있고, 10개 서비스 노드는 나선팔 성단 좌표에 올라탄다.
// 매 프레임 vector.project(camera)로 노드 월드 좌표를 2D 화면 좌표에 투영해
// 위쪽 2D 캔버스(아이콘·라벨·상호작용)와 동기화한다. (기하학 링/성운 레이어 없음)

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
  initialPolar: THREE.MathUtils.degToRad(65),
  zoomMin: 12,
  zoomMax: 60,
};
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
  if (!m) return [0.49, 0.83, 0.99];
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
    const radius = Math.min(10.4, Math.max(2.4, 2.9 + slot * 1.35 + rJitter));
    const angle = spiralAngle(radius, arm) + (hash01(`${svc.id}:a`) - 0.5) * 0.16;
    const y = (hash01(`${svc.id}:y`) - 0.5) * (0.35 + radius * 0.05);
    anchors.set(svc.id, {
      id: svc.id,
      arm,
      radius,
      angle,
      position: [Math.cos(angle) * radius, y, Math.sin(angle) * radius],
    });
  }
  return anchors;
}

/** 모바일/저사양 GPU 감지 시 입자 수를 낮춘다. */
export function detectCosmicQuality({ width = 1024, hardwareConcurrency = 8 } = {}) {
  const low = width < 768 || hardwareConcurrency <= 4;
  if (low) return { tier: 'low', galaxyCount: 7000, farStarCount: 900 };
  return { tier: 'high', galaxyCount: 21000, farStarCount: 1500 };
}

const CORE_COLORS = ['#e6f4ff', '#7dd3fc'];
const MID_COLORS = ['#2563eb', '#38bdf8'];
const OUTER_COLOR = '#1e1b4b';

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
  const nodeR = 7.4;
  const cosPol = Math.cos(initialPolarForAspect(aspect));
  const stageHFrac = stageRect.height / winH;
  const stageWFrac = stageRect.width / winW;
  const fitH = (2 * nodeR * cosPol) / (0.72 * stageHFrac * 2 * tanV);
  const fitW = (2 * nodeR) / (0.86 * stageWFrac * 2 * tanV * aspect);
  return clamp(Math.max(fitH, fitW), 14, 55);
}

function galaxyColor(radius01, rng) {
  if (radius01 < 0.42) {
    const t = radius01 / 0.42;
    const core = hexLerpRgb(CORE_COLORS[0], CORE_COLORS[1], rng());
    const mid = hexToRgb01(MID_COLORS[rng() < 0.5 ? 0 : 1]);
    return toLinear([core[0] + (mid[0] - core[0]) * t, core[1] + (mid[1] - core[1]) * t, core[2] + (mid[2] - core[2]) * t]);
  }
  const t = (radius01 - 0.42) / 0.58;
  const mid = hexToRgb01(MID_COLORS[rng() < 0.5 ? 0 : 1]);
  const outer = hexToRgb01(OUTER_COLOR);
  return toLinear([mid[0] + (outer[0] - mid[0]) * t, mid[1] + (outer[1] - mid[1]) * t, mid[2] + (outer[2] - mid[2]) * t]);
}

/** 나선 은하 입자 데이터 (팔 3개 + 중심 벌지). arm=3은 벌지. */
export function generateGalaxyData(count, rng = mulberry32(2026)) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const sizes = new Float32Array(count);
  const arms = new Float32Array(count);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let x;
    let y;
    let z;
    let arm;
    let radius;
    if (rng() < 0.18) {
      // 중심 벌지 (Core Bulge)
      radius = 2.7 * Math.pow(rng(), 1.5);
      const th = rng() * Math.PI * 2;
      x = Math.cos(th) * radius;
      z = Math.sin(th) * radius;
      y = (rng() + rng() - 1) * Math.max(0.18, 0.85 - radius * 0.2);
      arm = 3;
      alphas[i] = 0.25 + rng() * 0.3;
      sizes[i] = 0.36 + Math.pow(rng(), 2) * 0.5;
    } else {
      arm = Math.floor(rng() * GALAXY_CONFIG.arms);
      radius = 1.8 + 9.8 * Math.pow(rng(), 1.15);
      const spread = (rng() + rng() - 1) * (0.06 + radius * 0.018);
      const th = spiralAngle(radius, arm) + spread;
      const rr = radius + (rng() - 0.5) * 0.4;
      x = Math.cos(th) * rr;
      z = Math.sin(th) * rr;
      y = (rng() + rng() - 1) * (0.16 + radius * 0.035);
      // 외곽으로 갈수록 얇게 사라진다 (alpha <= 0.15 구간 포함)
      const r01 = Math.min(1, radius / GALAXY_CONFIG.maxRadius);
      alphas[i] = Math.pow(1 - r01, 1.25) * 0.58 * (0.55 + rng() * 0.45);
      sizes[i] = (0.36 + Math.pow(rng(), 2) * 0.62) * (1.15 - r01 * 0.45);
    }
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    const rgb = galaxyColor(Math.min(1, radius / GALAXY_CONFIG.maxRadius), rng);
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
  const palette = ['#ffffff', '#dbeafe', '#bae6fd', '#fde68a'];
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
// 칠흑 비네팅: 중앙 #060b18 → 가장자리 #020308
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 1.45;
  // 선형 작업 공간 값 → 화면 표시 기준 중심 #060a16 / 가장자리 #03050c 수준
  vec3 center = vec3(0.0012, 0.0028, 0.0085);
  vec3 edge = vec3(0.0004, 0.0007, 0.0022);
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
  vec2 pc = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(pc, pc);
  if (d2 > 1.0) discard;
  float a = exp(-d2 * 4.0);
  gl_FragColor = vec4(vColor * a, a);
}
`;

const GALAXY_VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aAlpha;
attribute float aArm;
attribute float aPhase;
uniform float uTime;
uniform float uPixelRatio;
uniform vec3 uCursorPos;
uniform float uCursorStrength;
uniform float uArmBoost0;
uniform float uArmBoost1;
uniform float uArmBoost2;
uniform float uArmBoostBulge;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec3 pos = position;
  // 커서 중력 파동: 은하 평면 위 커서 주변 입자들이 일렁이며 밝아진다
  vec3 delta = pos - uCursorPos;
  float dist = length(delta);
  float wave = exp(-dist * dist * 0.45) * (0.65 + 0.35 * sin(dist * 4.5 - uTime * 5.0));
  pos += (delta / max(dist, 0.001)) * wave * 0.16 * uCursorStrength;
  float armBoost = uArmBoostBulge;
  if (aArm < 0.5) armBoost = uArmBoost0;
  else if (aArm < 1.5) armBoost = uArmBoost1;
  else if (aArm < 2.5) armBoost = uArmBoost2;
  float tw = 0.88 + 0.12 * sin(uTime * 0.9 + aPhase);
  vColor = aColor * (1.9 + armBoost * 2.4 + wave * uCursorStrength * 2.0) * tw;
  vAlpha = aAlpha * (1.15 + armBoost * 0.65) * (1.0 + wave * uCursorStrength * 0.6);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_PointSize = clamp(aSize * uPixelRatio * (150.0 / -mv.z), 1.0, 4.2 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`;

const GALAXY_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 pc = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(pc, pc);
  if (d2 > 1.0) discard;
  float a = exp(-d2 * 4.5);
  gl_FragColor = vec4(vColor * a, vAlpha * a);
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
  // 비호버: 모든 필라멘트 균일 opacity 0.24~0.28 / 호버·선택: 최대 ~1.0
  vec3 col = uColor * (1.5 + wave * 0.35 + uBoost * 2.2);
  float alpha = (0.24 + wave * 0.04) * (1.0 + uBoost * 2.6) * uDim;
  gl_FragColor = vec4(col, alpha);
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

const CORE_GLOW_FRAGMENT = /* glsl */ `
// 기하학 링 없는 부드러운 방사형 광휘만
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  vec2 c = vUv - 0.5;
  float d = length(c) * 2.0;
  float a = exp(-d * d * 2.6);
  vec3 col = mix(uColorB, uColorA, smoothstep(0.0, 0.55, d));
  gl_FragColor = vec4(col * a * uIntensity, a * uIntensity);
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
    renderer.setClearColor(new THREE.Color('#020308'), 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#020308');
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.1, 400);
    this.camera.position.set(0, 8, 24);

    this._tmpV = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this._sharedTime = { value: 0 };
    this._sharedPixelRatio = { value: renderer.getPixelRatio() };
    this._raycaster = new THREE.Raycaster();
    this._galaxyPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._cursorNDC = new THREE.Vector2(0, 0);
    this._cursorActive = false;
    this._cursorStrength = 0;

    this._winW = Math.max(window.innerWidth || 1, 1);
    this._winH = Math.max(window.innerHeight || 1, 1);
    this._stageRect = null;
    this._time = 0;

    // 궤도 카메라 상태
    this._azimuth = -0.7;
    this._polar = initialPolarForAspect(
      (typeof window !== 'undefined' ? window.innerWidth : 1024) / Math.max(typeof window !== 'undefined' ? window.innerHeight : 768, 1),
    );
    this._targetAzimuth = this._azimuth;
    this._targetPolar = this._polar;
    this._radius = 26;
    this._targetRadius = 26;
    this._userZoomed = false;
    this._dragging = false;
    this._velAz = 0;
    this._velPol = 0;
    this._parallaxX = 0;
    this._parallaxY = 0;
    this._targetParallaxX = 0;
    this._targetParallaxY = 0;

    this._armBoosts = [0.55, 0.55, 0.55];
    this._armBoostTargets = [0.55, 0.55, 0.55];
    this._bulgeBoost = 0.5;
    this._bulgeBoostTarget = 0.5;

    this._filaments = [];
    this._nodeEntries = new Map();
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
    this._buildCoreGlow();

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // 절제된 블룸: 코어 광휘와 펄스만 은은하게
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this._winW, this._winH),
      0.35,
      0.3,
      0.9,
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
      uPixelRatio: this._sharedPixelRatio,
      uCursorPos: { value: new THREE.Vector3(0, -100, 0) },
      uCursorStrength: { value: 0 },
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

  _buildCoreGlow() {
    this._coreGlowMat = new THREE.ShaderMaterial({
      uniforms: {
        uColorA: { value: new THREE.Color('#7dd3fc') },
        uColorB: { value: new THREE.Color('#e6f4ff') },
        uIntensity: { value: 0.32 },
      },
      vertexShader: PLANE_VERTEX,
      fragmentShader: CORE_GLOW_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 6.5), this._coreGlowMat);
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    this._coreGlow = mesh;
    this.scene.add(mesh);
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
      const entry = {
        id,
        arm: anchor.arm,
        radius: anchor.radius,
        local: new THREE.Vector3(anchor.position[0], anchor.position[1], anchor.position[2]),
        projected: { x: 0, y: 0, scale: 1, alpha: 1 },
        colorHex: typeof svc?.nodeColor === 'string' ? svc.nodeColor : '#60a5fa',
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
      // 나선 곡률을 따라 휘는 제어점 (은하 로컬 XZ 평면 + 미세한 y 리프트)
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 0.001;
      const px = -dz / len;
      const pz = dx / len;
      const bendSign = ((edgeIdx * 37) % 10) / 10 - 0.5 >= 0 ? 1 : -1;
      const bendAmt = len * (0.045 + ((edgeIdx * 29) % 10) / 10 * 0.05) * bendSign;
      const lift = 0.14 + ((edgeIdx * 13) % 10) / 10 * 0.26;
      curve.v1.set(a.x + dx * 0.33 + px * bendAmt, a.y + (b.y - a.y) * 0.33 + lift, a.z + dz * 0.33 + pz * bendAmt);
      curve.v2.set(a.x + dx * 0.66 - px * bendAmt * 0.55, a.y + (b.y - a.y) * 0.66 + lift * 0.6, a.z + dz * 0.66 - pz * bendAmt * 0.55);

      const positions = new Float32Array((FILAMENT_SEGMENTS + 1) * 3);
      const ts = new Float32Array(FILAMENT_SEGMENTS + 1);
      const tmp = this._tmpV;
      for (let i = 0; i <= FILAMENT_SEGMENTS; i++) {
        ts[i] = i / FILAMENT_SEGMENTS;
        curve.getPoint(ts[i], tmp);
        positions[i * 3] = tmp.x;
        positions[i * 3 + 1] = tmp.y;
        positions[i * 3 + 2] = tmp.z;
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('aT', new THREE.BufferAttribute(ts, 1));
      const srcEntry = this._nodeEntries.get(edge.source);
      const tgtEntry = this._nodeEntries.get(edge.target);
      const baseColor = new THREE.Color(srcEntry?.colorHex ?? '#7dd3fc')
        .lerp(new THREE.Color(tgtEntry?.colorHex ?? '#7dd3fc'), 0.5);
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
        curve,
        line,
        geom,
        mat,
        baseColor: baseColor.clone(),
        boost: 0,
        targetBoost: 0,
        dim: 1,
        targetDim: 1,
      };
      filaments.push(fil);
      for (let p = 0; p < PULSES_PER_EDGE; p++) {
        particles.push({
          edgeIdx: filaments.length - 1,
          t: (p + 1) / (PULSES_PER_EDGE + 1) + ((edgeIdx * 13 + p * 7) % 10) * 0.013,
          dir: p % 2 === 0 ? 1 : -1,
          speed: 0.09 + ((edgeIdx * 17 + p * 11) % 10) * 0.007 + (edge.weight ?? 0.3) * 0.05,
        });
      }
    });
    this._filaments = filaments;
    this._pulseParticles = particles;
    this._buildPulsePoints();
    this._applyFocusTargets();
    this._galaxyGroup.updateMatrixWorld(true);
    this._updateProjections();
    this._dirty = true;
  }

  _endpointLocal(id) {
    if (id === CORE_NODE_ID) return this._origin;
    return this._nodeEntries.get(id)?.local ?? null;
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
    this._dirty = true;
  }

  orbitBy(dxPx, dyPx) {
    this._targetAzimuth -= (dxPx || 0) * 0.0052;
    this._targetPolar = clamp(this._targetPolar + (dyPx || 0) * 0.0052, GALAXY_CONFIG.polarMin, GALAXY_CONFIG.polarMax);
    this._dirty = true;
  }

  orbitEnd(velXpxPerSec = 0, velYpxPerSec = 0) {
    this._dragging = false;
    this._velAz = -(velXpxPerSec || 0) * 0.0052;
    this._velPol = (velYpxPerSec || 0) * 0.0052;
    this._dirty = true;
  }

  zoomBy(deltaY) {
    const d = deltaY || 0;
    this._targetRadius = clamp(this._targetRadius * Math.exp(d * 0.0011), GALAXY_CONFIG.zoomMin, GALAXY_CONFIG.zoomMax);
    this._userZoomed = true;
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

  setCursorWindow(clientX, clientY) {
    this._cursorNDC.set(
      (clientX / Math.max(this._winW, 1)) * 2 - 1,
      -(clientY / Math.max(this._winH, 1)) * 2 + 1,
    );
    this._cursorActive = true;
    this._dirty = true;
  }

  setCursorActive(active) {
    this._cursorActive = !!active;
    this._dirty = true;
  }

  setParallaxTarget(nx, ny) {
    this._targetParallaxX = this.reducedMotion ? 0 : clamp(nx || 0, -1, 1);
    this._targetParallaxY = this.reducedMotion ? 0 : clamp(ny || 0, -1, 1);
    this._dirty = true;
  }

  setGalaxyVisible(visible) {
    this._galaxyVisible = !!visible;
    this._galaxyGroup.visible = this._galaxyVisible;
    if (this._coreGlow) this._coreGlow.visible = this._galaxyVisible;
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
      this._targetParallaxX = 0;
      this._targetParallaxY = 0;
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
    for (const entry of this._nodeEntries.values()) {
      tmp.copy(entry.local);
      this._galaxyGroup.localToWorld(tmp);
      const dist = camPos.distanceTo(tmp);
      const z = this._projectToStage(tmp, entry.projected);
      const scale = clamp(this._radius / Math.max(dist, 0.001), 0.55, 1.5);
      entry.projected.scale = scale;
      entry.projected.alpha = clamp((this._radius * 1.4) / Math.max(dist, 0.001), 0.45, 1);
      entry.projected.behind = z > 1;
    }
    // 코어 (원점) 투영
    tmp.set(0, 0, 0);
    const coreDist = camPos.distanceTo(tmp);
    this._projectToStage(tmp, this.coreScreen);
    this.coreScreen.scale = clamp(this._radius / Math.max(coreDist, 0.001), 0.7, 1.3);
    this.coreScreen.alpha = 1;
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
    // 은하 중심(원점)이 스테이지 중앙보다 약간 위에 오도록 뷰 오프셋 적용 (하단 라벨 여유 확보)
    if (this._stageRect) {
      const dy = (this._stageRect.top + this._stageRect.height / 2 - this._stageRect.height * 0.055) - winH / 2;
      const dx = (this._stageRect.left + this._stageRect.width / 2) - winW / 2;
      this.camera.setViewOffset(winW, winH, dx, -dy, winW, winH);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(winW, winH, false);
    this.composer.setSize(winW, winH);
    this._sharedPixelRatio.value = this.renderer.getPixelRatio();
    if (!this._userZoomed) {
      const d = this._defaultRadius(winW, winH);
      this._targetRadius = d;
      this._radius = d;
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
      if (!this._dragging) {
        // 아주 느린 자전
        this._galaxyGroup.rotation.y += dt * 0.02;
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

    // 궤도 카메라 damped lerp + 미세 패럴랙스
    const k = Math.min(1, dt * 5.5);
    this._parallaxX += (this._targetParallaxX - this._parallaxX) * Math.min(1, dt * 3.2);
    this._parallaxY += (this._targetParallaxY - this._parallaxY) * Math.min(1, dt * 3.2);
    this._azimuth += (this._targetAzimuth - this._azimuth) * k;
    this._polar += (this._targetPolar - this._polar) * k;
    this._radius += (this._targetRadius - this._radius) * k;
    const az = this._azimuth + this._parallaxX * 0.06;
    const pol = clamp(this._polar - this._parallaxY * 0.03, GALAXY_CONFIG.polarMin, GALAXY_CONFIG.polarMax);
    const sp = Math.sin(pol);
    this.camera.position.set(
      this._radius * sp * Math.sin(az),
      this._radius * Math.cos(pol),
      this._radius * sp * Math.cos(az),
    );
    this.camera.lookAt(0, 0, 0);

    // 빌보드 배경/글로우
    this._bgMesh.lookAt(this.camera.position);
    this._coreGlow.lookAt(this.camera.position);

    // 커서 레이캐스트 → 은하 평면 로컬 좌표
    const cursorTarget = (!this.reducedMotion && this._cursorActive) ? 1 : 0;
    this._cursorStrength += (cursorTarget - this._cursorStrength) * Math.min(1, dt * 6);
    this._galaxyUniforms.uCursorStrength.value = this._cursorStrength;
    if (this._cursorStrength > 0.01) {
      this._galaxyGroup.updateMatrixWorld(true);
      this._raycaster.setFromCamera(this._cursorNDC, this.camera);
      const hit = this._raycaster.ray.intersectPlane(this._galaxyPlane, this._tmpV);
      if (hit) {
        this._galaxyGroup.worldToLocal(this._tmpV);
        this._galaxyUniforms.uCursorPos.value.copy(this._tmpV);
      }
    }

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

    // 코어 글로우 맥동 (링 없음)
    if (this._corePulse > 0.001) this._corePulse *= Math.exp(-dt * 2.4);
    else this._corePulse = 0;
    this._coreGlowMat.uniforms.uIntensity.value = 0.18
      + (this.reducedMotion ? 0 : 0.04 * Math.sin(this._time * 1.4))
      + this._corePulse * 1.1;

    // 필라멘트 부스트/디밍
    for (const fil of this._filaments) {
      fil.boost += (fil.targetBoost - fil.boost) * boostK;
      fil.dim += (fil.targetDim - fil.dim) * boostK;
      fil.mat.uniforms.uBoost.value = fil.boost;
      fil.mat.uniforms.uDim.value = fil.dim;
    }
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
      const gain = (0.42 + fil.boost * 1.9) * fil.dim * (0.35 + fade * 0.65);
      colArr[i * 3] = fil.baseColor.r * gain * 1.5;
      colArr[i * 3 + 1] = fil.baseColor.g * gain * 1.5;
      colArr[i * 3 + 2] = fil.baseColor.b * gain * 1.5;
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
