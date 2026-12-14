import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GALAXY_CONFIG,
  GALAXY_FLOW_SPEED,
  assignGalaxyAnchors,
  detectCosmicQuality,
  differentialAngularSpeed,
  galaxyFitRadius,
  generateFarStarData,
  generateGalaxyData,
  generateNebulaData,
  hash01,
  initialPolarForAspect,
  mulberry32,
  orbitPolarAfterDrag,
  orbitPolarVelocity,
  rotatePositionByFlow,
  shouldAdvanceNodeFlow,
  spiralAngle,
} from '../src/scripts/cosmic/CosmicNeuralScene.js';
import { resolveServiceStatus } from '../src/scripts/service-status.js';

function svc(id, catKo, catEn) {
  return {
    id,
    category: { ko: catKo, en: catEn },
    categoryTokens: catKo.split('·').map((t, i) => ({ ko: t.trim(), en: catEn.split('·')[i]?.trim() ?? t.trim() })),
  };
}

describe('neural galaxy anchors', () => {
  test('같은 대분류 카테고리는 같은 나선팔에 군집화된다', () => {
    const services = [
      svc('derm', '생활 · 의료', 'Health · Local'),
      svc('valuerate-ai', 'AI · 가격비교', 'AI · Pricing'),
      svc('feedlog', '아카이브 · 콘텐츠', 'Archive · Content'),
      svc('tempus', '생활 · 날씨', 'Lifestyle · Weather'),
      svc('pulse', 'AI · 트래커', 'AI · Tracker'),
      svc('dotway', '금융 · 투자', 'Finance · Investing'),
      svc('honestfruit', 'IT · 스펙비교', 'Tech · Specs'),
    ];
    const anchors = assignGalaxyAnchors(services);
    assert.equal(anchors.size, services.length);
    // 생활 그룹(derm,tempus) 같은 팔, AI 그룹 같은 팔
    assert.equal(anchors.get('derm').arm, anchors.get('tempus').arm);
    assert.equal(anchors.get('valuerate-ai').arm, anchors.get('pulse').arm);
    // 그룹 순서대로 팔이 분배된다: 생활=0, AI=1, 아카이브=2, 금융=0, IT=1
    assert.equal(anchors.get('derm').arm, 0);
    assert.equal(anchors.get('valuerate-ai').arm, 1);
    assert.equal(anchors.get('feedlog').arm, 2);
    assert.equal(anchors.get('dotway').arm, 0);
    // 같은 팔에서는 슬롯 순서대로 반경이 커진다
    assert.ok(anchors.get('tempus').radius > anchors.get('derm').radius);
    assert.ok(anchors.get('dotway').radius > anchors.get('feedlog').radius);
    for (const a of anchors.values()) {
      assert.ok(Number.isFinite(a.position[0]) && Number.isFinite(a.position[1]) && Number.isFinite(a.position[2]));
      assert.ok(a.radius >= 2.4 && a.radius <= 7.6, `축소된 앵커 반경 상한 보장: ${a.radius}`);
      assert.ok(Math.abs(a.position[1]) < 1.2, '은하 평면 근처에 머문다');
    }
    // 인접 앵커 최소 이격 보장 (카드가 닿지 않음)
    const list = [...anchors.values()];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const d = Math.hypot(
          list[i].position[0] - list[j].position[0],
          list[i].position[2] - list[j].position[2],
        );
        assert.ok(d >= 3.55, `최소 이격 ${list[i].id}~${list[j].id}: ${d}`);
      }
    }
  });

  test('spiralAngle은 로그 나선(반경 증가 시 각도 회전)을 따른다', () => {
    const a1 = spiralAngle(2.2, 0);
    const a2 = spiralAngle(8, 0);
    assert.ok(Math.abs(a1) < 1e-9);
    assert.ok(a2 > a1 + 1, `Δθ=${a2 - a1}`);
    assert.ok(Math.abs(spiralAngle(5, 1) - spiralAngle(5, 0) - (Math.PI * 2) / 3) < 1e-9);
    assert.equal(GALAXY_CONFIG.polarMin <= GALAXY_CONFIG.polarMax, true);
    assert.ok(Math.abs(GALAXY_CONFIG.polarMin - (25 * Math.PI) / 180) < 1e-9);
    assert.ok(Math.abs(GALAXY_CONFIG.polarMax - (75 * Math.PI) / 180) < 1e-9);
    // 첫 화면 극각은 62~68° (뚜렷한 3D 타원 원근감)
    const initDeg = (GALAXY_CONFIG.initialPolar * 180) / Math.PI;
    assert.ok(initDeg >= 62 && initDeg <= 68, `initialPolar=${initDeg}`);
    // 세로 화면에서는 원반을 더 열어 노드 겹침을 줄인다
    assert.ok(Math.abs((initialPolarForAspect(0.46) * 180) / Math.PI - 52) < 1);
    assert.ok(Math.abs((initialPolarForAspect(1.6) * 180) / Math.PI - initDeg) < 1);
  });

  test('galaxyFitRadius: 스테이지 안전 영역에 노드가 들어가도록 거리를 잡는다', () => {
    const desktop = galaxyFitRadius(1000, 700, { left: 24, top: 270, width: 952, height: 386 });
    assert.ok(desktop >= 19.5 && desktop <= 29, `desktop=${desktop}`);
    const mobile = galaxyFitRadius(390, 844, { left: 16, top: 424, width: 358, height: 327 });
    assert.ok(mobile > desktop, `mobile(${mobile}) > desktop(${desktop})`);
    assert.ok(mobile >= 32 && mobile <= 55);
    // 스테이지 없으면 윈도우 기준 폴백
    const fallback = galaxyFitRadius(1000, 700, null);
    assert.ok(fallback >= 17 && fallback <= 52);
  });

  test('hash01은 결정적이다', () => {
    assert.equal(hash01('derm:r'), hash01('derm:r'));
    assert.ok(hash01('derm:r') >= 0 && hash01('derm:r') < 1);
    assert.notEqual(hash01('derm:r'), hash01('pulse:r'));
  });
});

describe('differential rotation', () => {
  test('차등 공전 각속도: 중심 0.08~0.14 rad/s, 외곽 0.03~0.05 rad/s, 반경 증가 시 단조 감소', () => {
    const inner = differentialAngularSpeed(2);
    const mid = differentialAngularSpeed(6);
    const outer = differentialAngularSpeed(11.5);
    assert.ok(inner >= 0.08 && inner <= 0.14, `inner=${inner}`);
    assert.ok(outer >= 0.03 && outer <= 0.05, `outer=${outer}`);
    assert.ok(inner > mid && mid > outer, `단조 감소 ${inner} > ${mid} > ${outer}`);
    assert.equal(differentialAngularSpeed(2), GALAXY_FLOW_SPEED / (0.6 + 2 * 0.45));
    // 2초 후 중심부는 눈에 띄게 (~0.24 rad), 외곽도 부드럽게 (~0.06 rad) 이동한다
    assert.ok(inner * 2 > 0.15, `2초 중심부 이동각=${inner * 2}`);
    assert.ok(outer * 2 > 0.05, `2초 외곽 이동각=${outer * 2}`);
  });

  test('노드 공전 진행 조건: reduced-motion·드래그·호버/선택 시 정지', () => {
    assert.equal(shouldAdvanceNodeFlow(), true);
    assert.equal(shouldAdvanceNodeFlow({}), true);
    assert.equal(shouldAdvanceNodeFlow({ reducedMotion: true }), false);
    assert.equal(shouldAdvanceNodeFlow({ dragging: true }), false);
    assert.equal(shouldAdvanceNodeFlow({ flowPaused: true }), false);
  });

  test('rotatePositionByFlow: 반경 보존 + 셰이더와 동일한 차등 공전 각도', () => {
    const base = [4.2, 0.25, -3.1];
    const r0 = Math.hypot(base[0], base[2]);
    const t = 3.5;
    const rotated = rotatePositionByFlow(base, t);
    const r1 = Math.hypot(rotated[0], rotated[2]);
    assert.ok(Math.abs(r1 - r0) < 1e-9, '반경 보존');
    assert.equal(rotated[1], base[1], 'y 좌표 보존');
    const ang = t * differentialAngularSpeed(r0);
    assert.ok(Math.abs(rotated[0] - (Math.cos(ang) * base[0] + Math.sin(ang) * base[2])) < 1e-9);
    assert.ok(Math.abs(rotated[2] - (-Math.sin(ang) * base[0] + Math.cos(ang) * base[2])) < 1e-9);
  });

  test('rotatePositionByFlow(phase): 장시간(60s~3600s) 공전해도 노드 쏠림·충돌이 발생하지 않는다', () => {
    const services = [
      svc('derm', '생활 · 의료', 'Health · Local'),
      svc('valuerate-ai', 'AI · 가격비교', 'AI · Pricing'),
      svc('feedlog', '아카이브 · 콘텐츠', 'Archive · Content'),
      svc('tempus', '생활 · 날씨', 'Lifestyle · Weather'),
      svc('pulse', 'AI · 트래커', 'AI · Tracker'),
      svc('dotway', '금융 · 투자', 'Finance · Investing'),
      svc('honestfruit', 'IT · 스펙비교', 'Tech · Specs'),
    ];
    const anchors = [...assignGalaxyAnchors(services).values()];
    for (const t of [60, 300, 3600]) {
      const moved = anchors.map((a) => rotatePositionByFlow(a.position, t, hash01(`${a.id}:flow`) * Math.PI * 2));
      for (let i = 0; i < moved.length; i++) {
        for (let j = i + 1; j < moved.length; j++) {
          const d = Math.hypot(moved[i][0] - moved[j][0], moved[i][2] - moved[j][2]);
          assert.ok(d >= 2.2, `t=${t}s에서 노드 과밀/충돌 발생: d=${d}`);
        }
      }
    }
  });
});

describe('orbit drag (grab style)', () => {
  const D2R = Math.PI / 180;
  test('아래로 끌면(dy>0) polar 감소, 위로 끌면(dy<0) polar 증가', () => {
    const cur = 65 * D2R;
    assert.ok(orbitPolarAfterDrag(cur, 100) < cur, 'dy>0 → polar 감소 (위에서 내려다봄)');
    assert.ok(Math.abs(orbitPolarAfterDrag(cur, 100) - (cur - 100 * 0.0052)) < 1e-9);
    assert.ok(orbitPolarAfterDrag(cur, -40) > cur, 'dy<0 → polar 증가 (납작하게 봄)');
    assert.equal(orbitPolarVelocity(600), -600 * 0.0052);
    assert.ok(orbitPolarVelocity(600) < 0 && orbitPolarVelocity(-600) > 0, '관성도 드래그 방향과 같은 부호 규칙');
  });

  test('극각 클램프: minPolar~maxPolar 밖으로 나가지 않는다', () => {
    assert.equal(orbitPolarAfterDrag(65 * D2R, 100000), GALAXY_CONFIG.polarMin);
    assert.equal(orbitPolarAfterDrag(65 * D2R, -100000), GALAXY_CONFIG.polarMax);
    assert.equal(orbitPolarAfterDrag(GALAXY_CONFIG.polarMin, 500), GALAXY_CONFIG.polarMin);
    assert.equal(orbitPolarAfterDrag(GALAXY_CONFIG.polarMax, -500), GALAXY_CONFIG.polarMax);
  });
});

describe('galaxy particle data', () => {
  test('Layer 1 성운 가스 데이터: 250~400개, 30~90px, opacity 0.03~0.07, 결정적', () => {
    const n = 360;
    const a = generateNebulaData(n, mulberry32(3037));
    const b = generateNebulaData(n, mulberry32(3037));
    assert.deepEqual([...a.positions.slice(0, 6)], [...b.positions.slice(0, 6)]);
    assert.equal(a.positions.length, n * 3);
    for (let i = 0; i < n; i++) {
      assert.ok(a.sizes[i] >= 30 && a.sizes[i] <= 90, `nebula size=${a.sizes[i]}`);
      assert.ok(a.alphas[i] >= 0.03 && a.alphas[i] <= 0.07, `nebula alpha=${a.alphas[i]}`);
      const r = Math.hypot(a.positions[i * 3], a.positions[i * 3 + 2]);
      assert.ok(r <= 12.2, `nebula r=${r}`);
    }
  });

  test('Layer 2 은하 항성 데이터: 3단계 크기 강약(먼지·중간·핵심), 결정적', () => {
    const n = 6000;
    const a = generateGalaxyData(n, mulberry32(9));
    const b = generateGalaxyData(n, mulberry32(9));
    assert.deepEqual([...a.positions.slice(0, 6)], [...b.positions.slice(0, 6)]);
    assert.equal(a.positions.length, n * 3);
    const armSet = new Set();
    let dustCount = 0;
    let midCount = 0;
    let heroCount = 0;
    for (let i = 0; i < n; i++) {
      armSet.add(a.arms[i]);
      const r = Math.hypot(a.positions[i * 3], a.positions[i * 3 + 2]);
      assert.ok(r < 13.5, `r=${r}`);
      assert.ok(a.alphas[i] >= 0 && a.alphas[i] <= 0.95, `alpha=${a.alphas[i]}`);
      const sz = a.sizes[i];
      assert.ok(sz >= 1.4 && sz <= 4.6, `size=${sz}`);
      if (sz <= 2.1) dustCount += 1;
      else if (sz <= 3.2) midCount += 1;
      else heroCount += 1;
    }
    assert.ok(armSet.has(0) && armSet.has(1) && armSet.has(2), '팔 3개');
    assert.ok(dustCount / n > 0.80 && dustCount / n < 0.90, `dust ratio=${dustCount / n}`);
    assert.ok(midCount / n > 0.08 && midCount / n < 0.17, `mid ratio=${midCount / n}`);
    assert.ok(heroCount / n > 0.010 && heroCount / n < 0.05, `hero ratio=${heroCount / n}`);
  });

  test('원경 별 데이터: 핀포인트 크기 범위', () => {
    const data = generateFarStarData(1500, mulberry32(3));
    assert.equal(data.positions.length, 4500);
    for (let i = 0; i < 1500; i++) {
      assert.ok(data.sizes[i] >= 0.9 && data.sizes[i] <= 1.6);
      const r = Math.hypot(data.positions[i * 3], data.positions[i * 3 + 1], data.positions[i * 3 + 2]);
      assert.ok(r >= 65 && r <= 115, `r=${r}`);
    }
  });

  test('품질 감지: 데스크톱 18,000~24,000개, 모바일/저사양 8,000개', () => {
    const high = detectCosmicQuality({ width: 1440, hardwareConcurrency: 8 });
    assert.equal(high.tier, 'high');
    assert.ok(high.galaxyCount >= 18000 && high.galaxyCount <= 24000);
    assert.ok(high.farStarCount >= 1200 && high.farStarCount <= 1800);
    const lowMobile = detectCosmicQuality({ width: 375, hardwareConcurrency: 8 });
    assert.equal(lowMobile.tier, 'low');
    assert.equal(lowMobile.galaxyCount, 8000);
    const lowCpu = detectCosmicQuality({ width: 1280, hardwareConcurrency: 2 });
    assert.equal(lowCpu.tier, 'low');
  });
});

describe('resolveServiceStatus', () => {
  test('상태별 톤 매핑', () => {
    assert.equal(resolveServiceStatus('live').tone, 'active');
    assert.equal(resolveServiceStatus('beta').label.ko, '베타 · 온라인');
    assert.equal(resolveServiceStatus('coming_soon').tone, 'standby');
    assert.equal(resolveServiceStatus('offline').tone, 'error');
    assert.equal(resolveServiceStatus('inactive').tone, 'inactive');
    assert.equal(resolveServiceStatus(undefined).label.ko, '온라인');
  });
});
