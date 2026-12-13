// Cosmic Neural Hub — Three.js 심우주 배경 + 코어 + 시냅스 필라멘트 렌더러.
// 기존 2D 뉴럴 캔버스(아이콘·라벨·포인터/키보드 상호작용)는 DOM 위에 그대로 두고,
// 이 모듈은 그 아래 풀스크린 WebGL 레이어에서 배경·필라멘트·펄스만 그린다.
// 두 레이어는 layoutEngine의 정규화 좌표([0,1] × stage)를 공유하므로 정렬이 유지된다.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CORE_NODE_ID, CORE_POINT } from '../neural-hub/layoutEngine.js';

export const CAMERA_Z = 14;
const FILAMENT_SEGMENTS = 48;
const PULSES_PER_EDGE = 3;
const BASE_BACKGROUND = '#040611';

/* ------------------------------------------------------------------ */
/* 순수 헬퍼 (단위 테스트 대상)                                        */
/* ------------------------------------------------------------------ */

/** 결정적 난수 (시드 고정 별 생성 — 렌더마다 별자리가 바뀌지 않게) */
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

export function hexToRgb01(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ''));
  if (!m) return [0.38, 0.65, 0.98];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function hexLerpRgb(hexA, hexB, t) {
  const a = hexToRgb01(hexA);
  const b = hexToRgb01(hexB);
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/**
 * OBAFGKM 분광형 비율 근사:
 * - O/B (고온 청백색, 전체의 ~6%): #9bb0ff → #aabfff
 * - A/F/G (백/황백색, ~44%): #cad7ff → #fff4ea
 * - K/M (저온 주황·적색, ~50%): #ffd2a1 → #ffcc6f
 */
export function pickSpectralColor(rng = Math.random) {
  const roll = rng();
  if (roll < 0.06) {
    return { spectralClass: 'OB', rgb: hexLerpRgb('#9bb0ff', '#aabfff', rng()) };
  }
  if (roll < 0.5) {
    return { spectralClass: 'AFG', rgb: hexLerpRgb('#cad7ff', '#fff4ea', rng()) };
  }
  return { spectralClass: 'KM', rgb: hexLerpRgb('#ffd2a1', '#ffcc6f', rng()) };
}

/** 모바일/저사양 GPU 감지 시 별 개수와 FBM 옥타브를 낮춘다. */
export function detectCosmicQuality({ width = 1024, hardwareConcurrency = 8 } = {}) {
  const low = width < 768 || hardwareConcurrency <= 4;
  if (low) {
    return { tier: 'low', starCounts: [1050, 550, 250], nebulaOctaves: 3 };
  }
  return { tier: 'high', starCounts: [2200, 1400, 800], nebulaOctaves: 5 };
}

export const STAR_LAYERS = [
  { z: -20, spreadX: 36, spreadY: 21, sizeBase: 0.22, brightness: 0.65 },
  { z: -11, spreadX: 27, spreadY: 16, sizeBase: 0.34, brightness: 0.85 },
  { z: -5.5, spreadX: 20, spreadY: 12, sizeBase: 0.42, brightness: 1.0 },
];

/** 별 레이어 버퍼 생성. rng는 [0,1) 난수 함수. */
export function generateStarLayerData(count, layer, rng = mulberry32(1337)) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const twinkleSpeeds = new Float32Array(count);
  const spikes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rng() * 2 - 1) * layer.spreadX;
    positions[i * 3 + 1] = (rng() * 2 - 1) * layer.spreadY;
    positions[i * 3 + 2] = (rng() - 0.5) * 3;
    const { rgb } = pickSpectralColor(rng);
    // 밝기 분포: 대부분 희미하고 소수만 밝게 (거듭제곱 분포)
    const lum = 0.32 + Math.pow(rng(), 2.4) * 1.05;
    colors[i * 3] = rgb[0] * lum * layer.brightness;
    colors[i * 3 + 1] = rgb[1] * lum * layer.brightness;
    colors[i * 3 + 2] = rgb[2] * lum * layer.brightness;
    sizes[i] = layer.sizeBase * (0.55 + Math.pow(rng(), 2.0) * 1.9);
    phases[i] = rng() * Math.PI * 2;
    twinkleSpeeds[i] = 0.5 + rng() * 1.8;
    spikes[i] = lum > 1.05 ? Math.min(1, (lum - 1.05) * 2.4) : 0;
  }
  return { positions, colors, sizes, phases, twinkleSpeeds, spikes };
}

/* ------------------------------------------------------------------ */
/* 셰이더                                                              */
/* ------------------------------------------------------------------ */

const STAR_VERTEX = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute float aTwinkleSpeed;
attribute float aSpike;
attribute vec3 aColor;
uniform float uTime;
uniform float uPixelRatio;
uniform vec3 uCorePos;
uniform float uLensStrength;
varying vec3 vColor;
varying float vTwinkle;
varying float vSpike;
void main() {
  vec3 pos = position;
  // 중력 렌즈 근사: 아인슈타인 링 반경 부근의 별을 방사형으로 미세 변위
  vec2 delta = pos.xy - uCorePos.xy;
  float dist = length(delta);
  float ring = exp(-pow((dist - 1.5) * 1.4, 2.0));
  pos.xy += (delta / max(dist, 0.001)) * ring * uLensStrength * exp(-dist * 0.22);
  float twinkle = 0.78 + 0.22 * sin(uTime * aTwinkleSpeed + aPhase);
  vTwinkle = twinkle;
  vColor = aColor;
  vSpike = aSpike;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_PointSize = clamp(aSize * uPixelRatio * twinkle * (150.0 / -mv.z), 1.0, 30.0 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`;

const STAR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vTwinkle;
varying float vSpike;
void main() {
  vec2 pc = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(pc, pc);
  if (d2 > 1.0) discard;
  float core = exp(-d2 * 4.6);
  float spikeH = exp(-abs(pc.y) * 9.0) * exp(-abs(pc.x) * 1.3);
  float spikeV = exp(-abs(pc.x) * 9.0) * exp(-abs(pc.y) * 1.3);
  float intensity = core + vSpike * (spikeH + spikeV) * 0.5;
  gl_FragColor = vec4(vColor * intensity * vTwinkle, intensity);
}
`;

const NEBULA_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uCoreUV;
uniform vec2 uParallax;
uniform int uOctaves;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.55;
  for (int i = 0; i < 5; i++) {
    if (i >= uOctaves) break;
    v += amp * noise(p);
    p = p * 2.03 + vec2(11.7, 5.3);
    amp *= 0.52;
  }
  return v;
}
void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 uv = vUv;
  // 중력 렌즈 굴절: 코어 주변을 미세 확대 + 아인슈타인 링(고리) 변위
  vec2 centered = uv - uCoreUV;
  centered.x *= aspect;
  float distC = length(centered);
  float ring = exp(-pow((distC - 0.17) * 13.0, 2.0));
  vec2 dirC = centered / max(distC, 0.001);
  uv += vec2(dirC.x / aspect, dirC.y) * ring * 0.014;
  uv = uCoreUV + (uv - uCoreUV) * (1.0 + 0.085 * exp(-distC * 6.0));

  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 2.6 + uParallax * 0.05;
  float t = uTime * 0.045;
  // Domain Warping: 두 겹의 FBM 흐름장이 서로를 밀며 20~30초 주기로 아주 느리게 유동
  vec2 q = vec2(
    fbm(p + vec2(0.0, 0.0) + vec2(0.03 * t, -0.02 * t)),
    fbm(p + vec2(5.2, 1.3) - vec2(0.025 * t, 0.018 * t))
  );
  vec2 r = vec2(
    fbm(p + 2.4 * q + vec2(1.7, 9.2) + vec2(0.015 * t, 0.012 * t)),
    fbm(p + 2.4 * q + vec2(8.3, 2.8) - vec2(0.011 * t, 0.016 * t))
  );
  float f = fbm(p + 2.6 * r);

  vec3 base = mix(vec3(0.016, 0.023, 0.067), vec3(0.075, 0.065, 0.20), smoothstep(0.0, 1.15, uv.y + f * 0.35));
  vec3 halpha = vec3(0.545, 0.176, 0.361); // H-alpha 방출 계열 (저채도 마젠타·로즈)
  vec3 oiii = vec3(0.070, 0.306, 0.472);   // 이온화 가스 계열 (딥 시안)
  float mHa = smoothstep(0.50, 0.95, f);
  float mOiii = smoothstep(0.48, 0.95, r.x) * (1.0 - mHa * 0.65);
  vec3 col = base + halpha * mHa * 0.17 + oiii * mOiii * 0.15;

  // 암흑 분자운: 대각 띠를 따라 별빛을 가리는 먼지 마스크
  float lane = exp(-pow((p.y + p.x * 0.38 - 0.30) * 1.35, 2.0));
  float lane2 = exp(-pow((p.y * 0.8 - p.x * 0.30 + 0.85) * 1.8, 2.0));
  float dustN = fbm(p * 2.7 + vec2(7.7, 3.1));
  float dust = smoothstep(0.42, 0.82, dustN) * lane * 0.85 + smoothstep(0.5, 0.9, fbm(p * 3.4 + 4.2)) * lane2 * 0.6;
  col *= 1.0 - clamp(dust, 0.0, 1.0) * 0.74;

  float vig = 1.0 - 0.38 * pow(length(uv - 0.5), 1.6);
  gl_FragColor = vec4(col * vig * 0.5, 1.0);
}
`;

const NEBULA_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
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
  float speed = 1.15 + uBoost * 2.3;
  float w1 = pow(0.5 + 0.5 * sin(vT * 25.13 - uTime * speed * 3.0), 3.0);
  float w2 = pow(0.5 + 0.5 * sin(vT * 25.13 + uTime * speed * 2.4 + 1.7), 3.0);
  float wave = max(w1, w2 * 0.7);
  float bright = 0.62 + wave * 0.75 + uBoost * 1.7;
  vec3 col = uColor * bright * (1.0 + uBoost * 0.9);
  float alpha = (0.16 + uBoost * 0.5 + wave * 0.12) * uDim;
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
  gl_PointSize = clamp(aSize * uPixelRatio * (120.0 / -mv.z), 1.0, 26.0 * uPixelRatio);
  gl_Position = projectionMatrix * mv;
}
`;

const PULSE_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 pc = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(pc, pc);
  if (d2 > 1.0) discard;
  float a = exp(-d2 * 3.0);
  gl_FragColor = vec4(vColor * a, a);
}
`;

const GLOW_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  vec2 c = vUv - 0.5;
  float d = length(c) * 2.0;
  float a = exp(-d * d * 3.4);
  gl_FragColor = vec4(uColor * a * uIntensity, a);
}
`;

function clamp01(v) {
  return Math.min(1, Math.max(-1, v));
}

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
    renderer.setClearColor(new THREE.Color(BASE_BACKGROUND), 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BASE_BACKGROUND);
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.1, 220);
    this.camera.position.set(0, 0, CAMERA_Z);

    // 렌더 루프 중 할당을 피하기 위한 사전 할당 임시 객체
    this._tmpV = new THREE.Vector3();
    this._sharedTime = { value: 0 };
    this._sharedPixelRatio = { value: renderer.getPixelRatio() };
    this._sharedCorePos = { value: new THREE.Vector3(0, 0, 0) };

    this._winW = Math.max(window.innerWidth || 1, 1);
    this._winH = Math.max(window.innerHeight || 1, 1);
    this._stageRect = null;
    this._time = 0;
    this._parallaxX = 0;
    this._parallaxY = 0;
    this._targetParallaxX = 0;
    this._targetParallaxY = 0;
    this._corePulse = 0;
    this._filamentsVisible = true;
    this._focus = { activeId: null, selectedId: null, visibleIds: null };
    this._filaments = [];
    this._nodeEntries = new Map();
    this._pulseParticles = [];
    this._pulsePoints = null;
    this._pulseGeom = null;
    this._pulseMat = null;
    this._coreRings = [];
    this._dirty = true;
    this._running = false;
    this._paused = false;
    this._disposed = false;
    this._lastTs = 0;
    this._rafId = 0;

    this._bgGroup = new THREE.Group();
    this._synapseGroup = new THREE.Group();
    this.scene.add(this._bgGroup, this._synapseGroup);
    this._starLayers = [];

    this._buildNebula();
    this._buildStars();
    this._buildCore();

    // 후처리: 밝은 별·코어·펄스만 발광하도록 높은 임계값 + 절제된 강도
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this._winW, this._winH),
      0.55,
      0.55,
      0.8,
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

  _buildNebula() {
    this._nebulaUniforms = {
      uTime: this._sharedTime,
      uResolution: { value: new THREE.Vector2(1, 1) },
      uCoreUV: { value: new THREE.Vector2(0.5, 0.5) },
      uParallax: { value: new THREE.Vector2(0, 0) },
      uOctaves: { value: this.quality.nebulaOctaves },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this._nebulaUniforms,
      vertexShader: NEBULA_VERTEX,
      fragmentShader: NEBULA_FRAGMENT,
      depthWrite: false,
      depthTest: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.position.set(0, 0, -20);
    mesh.renderOrder = -10;
    mesh.frustumCulled = false;
    this._nebulaMesh = mesh;
    this._bgGroup.add(mesh);
  }

  _buildStars() {
    const rng = mulberry32(0x5eed);
    STAR_LAYERS.forEach((layer, idx) => {
      const count = this.quality.starCounts[idx] ?? 0;
      if (count <= 0) return;
      const data = generateStarLayerData(count, layer, mulberry32(0x5eed + idx * 101));
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
      geom.setAttribute('aColor', new THREE.BufferAttribute(data.colors, 3));
      geom.setAttribute('aSize', new THREE.BufferAttribute(data.sizes, 1));
      geom.setAttribute('aPhase', new THREE.BufferAttribute(data.phases, 1));
      geom.setAttribute('aTwinkleSpeed', new THREE.BufferAttribute(data.twinkleSpeeds, 1));
      geom.setAttribute('aSpike', new THREE.BufferAttribute(data.spikes, 1));
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: this._sharedTime,
          uPixelRatio: this._sharedPixelRatio,
          uCorePos: this._sharedCorePos,
          uLensStrength: { value: idx === 2 ? 0.045 : 0.07 },
        },
        vertexShader: STAR_VERTEX,
        fragmentShader: STAR_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      });
      const points = new THREE.Points(geom, mat);
      points.position.set(0, 0, layer.z);
      points.renderOrder = -5 + idx;
      points.frustumCulled = false;
      points.userData.parallaxFactor = [0.1, 0.2, 0.32][idx] ?? 0.15;
      points.userData.baseZ = layer.z;
      this._starLayers.push(points);
      this._bgGroup.add(points);
    });
    void rng;
  }

  _buildCore() {
    const group = new THREE.Group();
    group.renderOrder = 2;

    const glowMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#38bdf8') },
        uIntensity: { value: 0.34 },
      },
      vertexShader: NEBULA_VERTEX,
      fragmentShader: GLOW_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this._glowMat = glowMat;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), glowMat);
    glow.position.z = -0.55;
    glow.renderOrder = 1;
    glow.frustumCulled = false;
    group.add(glow);

    // 내부 코어 글로브 (2D 로고 원 아래에서 은은하게 빛남)
    const orbColor = new THREE.Color('#2563eb').multiplyScalar(0.55);
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.47, 32, 20),
      new THREE.MeshBasicMaterial({
        color: orbColor,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    orb.position.z = -0.3;
    orb.renderOrder = 2;
    group.add(orb);

    // 다중 회전 궤도 링 3개
    const ringDefs = [
      { radius: 0.64, tube: 0.014, color: '#7dd3fc', speed: 0.55, tiltX: 1.05, tiltZ: 0.25, opacity: 0.85 },
      { radius: 0.97, tube: 0.011, color: '#a5b4fc', speed: -0.38, tiltX: 1.32, tiltZ: -0.35, opacity: 0.7 },
      { radius: 1.3, tube: 0.009, color: '#67e8f9', speed: 0.24, tiltX: 0.82, tiltZ: 0.6, opacity: 0.55 },
    ];
    for (const def of ringDefs) {
      const col = new THREE.Color(def.color).multiplyScalar(1.7);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(def.radius, def.tube, 8, 140),
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: def.opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ring.position.z = 0.05;
      ring.renderOrder = 3;
      ring.rotation.set(def.tiltX, 0, def.tiltZ);
      ring.userData = { speed: def.speed, baseTiltX: def.tiltX, baseTiltZ: def.tiltZ };
      this._coreRings.push(ring);
      group.add(ring);
    }

    // 아인슈타인 링: 코어 주변 은은한 고리
    const einstein = new THREE.Mesh(
      new THREE.RingGeometry(1.46, 1.56, 128),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#7dd3fc').multiplyScalar(1.25),
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    einstein.position.z = -0.15;
    einstein.renderOrder = 2;
    this._einsteinRing = einstein;
    group.add(einstein);

    this._coreGroup = group;
    this._synapseGroup.add(group);
  }

  /* --------------------------- 좌표 매핑 --------------------------- */

  _visibleSizeAtZ0() {
    const dist = CAMERA_Z;
    const h = 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return { w: h * this.camera.aspect, h };
  }

  _normToWorld(normX, normY, out) {
    const { w, h } = this._visibleSizeAtZ0();
    let nx;
    let ny;
    const rect = this._stageRect;
    if (rect && rect.width > 0 && rect.height > 0) {
      const px = rect.left + normX * rect.width;
      const py = rect.top + normY * rect.height;
      nx = (px / this._winW) * 2 - 1;
      ny = 1 - (py / this._winH) * 2;
    } else {
      nx = normX * 2 - 1;
      ny = 1 - normY * 2;
    }
    out.set(nx * (w / 2), ny * (h / 2), 0);
    return out;
  }

  _recomputeWorlds() {
    for (const entry of this._nodeEntries.values()) {
      this._normToWorld(entry.normX, entry.normY, entry.world);
    }
    const core = this._nodeEntries.get(CORE_NODE_ID);
    if (core) {
      this._coreGroup.position.set(core.world.x, core.world.y, 0);
      this._sharedCorePos.value.set(core.world.x, core.world.y, 0);
      const rect = this._stageRect;
      if (rect && rect.width > 0) {
        this._nebulaUniforms.uCoreUV.value.set(
          (rect.left + CORE_POINT.x * rect.width) / this._winW,
          1 - (rect.top + CORE_POINT.y * rect.height) / this._winH,
        );
      } else {
        this._nebulaUniforms.uCoreUV.value.set(0.5, 0.5);
      }
    }
    this._dirty = true;
  }

  /* --------------------------- 그래프 동기 --------------------------- */

  setGraph({ services = [], edges = [], layout = null } = {}) {
    if (this._disposed) return;
    this._clearFilaments();

    this._nodeEntries = new Map();
    for (const svc of services) {
      if (!svc?.id) continue;
      this._nodeEntries.set(svc.id, {
        id: svc.id,
        normX: 0.5,
        normY: 0.5,
        world: new THREE.Vector3(),
        colorHex: typeof svc.nodeColor === 'string' ? svc.nodeColor : '#60a5fa',
      });
    }
    this._nodeEntries.set(CORE_NODE_ID, {
      id: CORE_NODE_ID,
      normX: CORE_POINT.x,
      normY: CORE_POINT.y,
      world: new THREE.Vector3(),
      colorHex: '#7dd3fc',
    });

    if (layout?.nodes) this._applyLayoutNorms(layout.nodes);
    this._recomputeWorlds();

    const filaments = [];
    const particles = [];
    edges.forEach((edge, edgeIdx) => {
      const source = this._nodeEntries.get(edge.source);
      const target = this._nodeEntries.get(edge.target);
      if (!source || !target) return;
      const curve = new THREE.CubicBezierCurve3(
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
      );
      const positions = new Float32Array((FILAMENT_SEGMENTS + 1) * 3);
      const ts = new Float32Array(FILAMENT_SEGMENTS + 1);
      for (let i = 0; i <= FILAMENT_SEGMENTS; i++) ts[i] = i / FILAMENT_SEGMENTS;
      const geom = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(positions, 3);
      posAttr.setUsage(THREE.DynamicDrawUsage);
      geom.setAttribute('position', posAttr);
      geom.setAttribute('aT', new THREE.BufferAttribute(ts, 1));

      const mixColor = new THREE.Color(source.colorHex).lerp(new THREE.Color(target.colorHex), 0.5);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: this._sharedTime,
          uBoost: { value: 0 },
          uDim: { value: 1 },
          uColor: { value: mixColor },
        },
        vertexShader: FILAMENT_VERTEX,
        fragmentShader: FILAMENT_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(geom, mat);
      line.renderOrder = 4;
      line.frustumCulled = false;
      this._synapseGroup.add(line);

      const seedFlip = ((edgeIdx * 37) % 10) / 10 - 0.5;
      const fil = {
        edge,
        sourceId: edge.source,
        targetId: edge.target,
        weight: edge.weight ?? 0.3,
        curve,
        line,
        geom,
        mat,
        posAttr,
        baseColor: mixColor.clone(),
        boost: 0,
        targetBoost: 0,
        dim: 1,
        targetDim: 1,
        bend: 0.14 + Math.abs(seedFlip) * 0.22,
        bendSign: seedFlip >= 0 ? 1 : -1,
        lift: 0.25 + ((edgeIdx * 29) % 10) / 10 * 0.45,
      };
      filaments.push(fil);

      for (let p = 0; p < PULSES_PER_EDGE; p++) {
        particles.push({
          edgeIdx: filaments.length - 1,
          t: (p + 1) / (PULSES_PER_EDGE + 1) + ((edgeIdx * 13 + p * 7) % 10) * 0.013,
          dir: p % 2 === 0 ? 1 : -1,
          speed: 0.1 + ((edgeIdx * 17 + p * 11) % 10) * 0.008 + (edge.weight ?? 0.3) * 0.06,
        });
      }
    });
    this._filaments = filaments;
    this._pulseParticles = particles;
    this._buildPulsePoints();
    this._applyFocusTargets();
    this._updateFilamentGeometry();
    this._dirty = true;
  }

  _buildPulsePoints() {
    const count = this._pulseParticles.length;
    if (count === 0) {
      this._pulsePoints = null;
      return;
    }
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) sizes[i] = 0.85 + (i % PULSES_PER_EDGE) * 0.3;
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
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this._pulsePoints = new THREE.Points(this._pulseGeom, this._pulseMat);
    this._pulsePoints.renderOrder = 6;
    this._pulsePoints.frustumCulled = false;
    this._synapseGroup.add(this._pulsePoints);
  }

  _clearFilaments() {
    for (const fil of this._filaments) {
      this._synapseGroup.remove(fil.line);
      fil.geom.dispose();
      fil.mat.dispose();
    }
    this._filaments = [];
    if (this._pulsePoints) {
      this._synapseGroup.remove(this._pulsePoints);
      this._pulseGeom?.dispose();
      this._pulseMat?.dispose();
      this._pulsePoints = null;
      this._pulseGeom = null;
      this._pulseMat = null;
    }
    this._pulseParticles = [];
  }

  _applyLayoutNorms(layoutNodes) {
    for (const node of layoutNodes) {
      const entry = this._nodeEntries.get(node.id);
      if (!entry) continue;
      entry.normX = node.x;
      entry.normY = node.y;
    }
  }

  /** layoutEngine 노드(정규화 좌표) 동기화 — 매 프레임 호출해도 할당 없음. */
  syncPositions(layoutNodes) {
    if (this._disposed || !layoutNodes) return;
    this._applyLayoutNorms(layoutNodes);
    this._recomputeWorlds();
  }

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
  }

  setFilamentsVisible(visible) {
    this._filamentsVisible = !!visible;
    this._synapseGroup.visible = this._filamentsVisible;
    this._dirty = true;
  }

  setParallaxTarget(nx, ny) {
    this._targetParallaxX = clamp01(nx || 0);
    this._targetParallaxY = clamp01(ny || 0);
    this._dirty = true;
  }

  setReducedMotion(reduced) {
    this.reducedMotion = !!reduced;
    if (this.reducedMotion) {
      this._targetParallaxX = 0;
      this._targetParallaxY = 0;
    }
    this._dirty = true;
  }

  setPaused(paused) {
    this._paused = !!paused;
    if (!this._paused) this._lastTs = performance.now();
  }

  pulseCore() {
    this._corePulse = 1;
    this._dirty = true;
  }

  /* --------------------------- 필라멘트 곡선 --------------------------- */

  _updateFilamentGeometry() {
    const tmp = this._tmpV;
    for (const fil of this._filaments) {
      const a = this._nodeEntries.get(fil.sourceId)?.world;
      const b = this._nodeEntries.get(fil.targetId)?.world;
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 0.001;
      const px = (-dy / len) * fil.bendSign;
      const py = (dx / len) * fil.bendSign;
      const bendAmt = len * fil.bend * fil.bendSign * 0.35;
      const { v0, v1, v2, v3 } = fil.curve;
      v0.copy(a);
      v3.copy(b);
      v1.set(a.x + dx * 0.33 + px * bendAmt, a.y + dy * 0.33 + py * bendAmt, fil.lift);
      v2.set(a.x + dx * 0.66 - px * bendAmt * 0.55, a.y + dy * 0.66 - py * bendAmt * 0.55, fil.lift * 0.62);
      const arr = fil.posAttr.array;
      for (let i = 0; i <= FILAMENT_SEGMENTS; i++) {
        fil.curve.getPoint(i / FILAMENT_SEGMENTS, tmp);
        arr[i * 3] = tmp.x;
        arr[i * 3 + 1] = tmp.y;
        arr[i * 3 + 2] = tmp.z;
      }
      fil.posAttr.needsUpdate = true;
    }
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
        const speed = particle.speed * (1 + fil.boost * 1.7);
        particle.t += particle.dir * speed * dt;
        if (particle.t > 1) particle.t -= 1;
        if (particle.t < 0) particle.t += 1;
      }
      fil.curve.getPoint(particle.t, tmp);
      posArr[i * 3] = tmp.x;
      posArr[i * 3 + 1] = tmp.y;
      posArr[i * 3 + 2] = tmp.z;
      const fade = Math.sin(Math.min(1, Math.max(0, particle.t)) * Math.PI);
      const gain = (0.55 + fil.boost * 2.1) * fil.dim * (0.35 + fade * 0.65);
      colArr[i * 3] = fil.baseColor.r * gain * 1.6;
      colArr[i * 3 + 1] = fil.baseColor.g * gain * 1.6;
      colArr[i * 3 + 2] = fil.baseColor.b * gain * 1.6;
    });
    this._pulsePosAttr.needsUpdate = true;
    this._pulseColorAttr.needsUpdate = true;
  }

  /* --------------------------- 리사이즈/루프 --------------------------- */

  resize(winW, winH, stageRect) {
    if (this._disposed || !(winW > 0) || !(winH > 0)) return;
    this._winW = winW;
    this._winH = winH;
    this._stageRect = stageRect
      ? { left: stageRect.left || 0, top: stageRect.top || 0, width: stageRect.width || 0, height: stageRect.height || 0 }
      : null;
    this.camera.aspect = winW / winH;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(winW, winH, false);
    this.composer.setSize(winW, winH);
    this._sharedPixelRatio.value = this.renderer.getPixelRatio();
    this._nebulaUniforms.uResolution.value.set(winW, winH);

    // 성운 평면이 해당 깊이에서 화면을 덮도록 스케일
    const nebDist = CAMERA_Z + 20;
    const nebH = 2 * nebDist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this._nebulaMesh.scale.set(nebH * this.camera.aspect * 1.18, nebH * 1.18, 1);
    this._recomputeWorlds();
    this._updateFilamentGeometry();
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
    }

    // 패럴랙스: damped lerp. 카메라와 시냅스 그룹을 함께 이동해 정렬은 유지하고,
    // 배경 레이어는 깊이별로 다르게 이동시켜 시차를 만든다.
    const k = Math.min(1, dt * 3.2);
    this._parallaxX += (this._targetParallaxX - this._parallaxX) * k;
    this._parallaxY += (this._targetParallaxY - this._parallaxY) * k;
    const camX = this._parallaxX * 0.22;
    const camY = -this._parallaxY * 0.15;
    this.camera.position.set(camX, camY, CAMERA_Z);
    this._synapseGroup.position.set(camX, camY, 0);
    for (const layer of this._starLayers) {
      const f = layer.userData.parallaxFactor ?? 0.15;
      layer.position.set(-this._parallaxX * f, this._parallaxY * f * 0.8, layer.userData.baseZ ?? 0);
    }
    this._nebulaMesh.position.set(this._parallaxX * 0.08, -this._parallaxY * 0.06, -20);
    this._nebulaUniforms.uParallax.value.set(this._parallaxX, this._parallaxY);

    // 코어 링 회전 + 맥동
    if (!this.reducedMotion) {
      for (const ring of this._coreRings) {
        ring.rotation.z += ring.userData.speed * dt;
        ring.rotation.x = ring.userData.baseTiltX + Math.sin(this._time * 0.3 + ring.userData.baseTiltZ) * 0.08;
      }
    }
    if (this._corePulse > 0.001) {
      this._corePulse *= Math.exp(-dt * 2.4);
    } else {
      this._corePulse = 0;
    }
    const pulseScale = 1 + (this.reducedMotion ? 0 : 0.03 * Math.sin(this._time * 1.6)) + this._corePulse * 0.1;
    this._coreGroup.scale.set(pulseScale, pulseScale, 1);
    this._glowMat.uniforms.uIntensity.value = 0.34 + this._corePulse * 1.6
      + (this.reducedMotion ? 0 : 0.05 * Math.sin(this._time * 1.6));
    if (this._einsteinRing) {
      this._einsteinRing.material.opacity = 0.07 + this._corePulse * 0.2;
    }

    // 필라멘트 부스트/디밍 보간
    const boostK = Math.min(1, dt * 5.5);
    for (const fil of this._filaments) {
      fil.boost += (fil.targetBoost - fil.boost) * boostK;
      fil.dim += (fil.targetDim - fil.dim) * boostK;
      fil.mat.uniforms.uBoost.value = fil.boost;
      fil.mat.uniforms.uDim.value = fil.dim;
    }
    this._updateFilamentGeometry();
    this._updatePulses(dt);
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
