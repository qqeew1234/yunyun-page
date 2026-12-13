import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STAR_LAYERS,
  detectCosmicQuality,
  generateStarLayerData,
  hexLerpRgb,
  mulberry32,
  pickSpectralColor,
} from '../src/scripts/cosmic/CosmicNeuralScene.js';
import { resolveServiceStatus } from '../src/scripts/service-status.js';

describe('cosmic spectral starfield', () => {
  test('OBAFGKM 비율 근사: O/B 소수, A/F/G 중, K/M 다수', () => {
    const rng = mulberry32(42);
    const counts = { OB: 0, AFG: 0, KM: 0 };
    const n = 6000;
    for (let i = 0; i < n; i++) counts[pickSpectralColor(rng).spectralClass] += 1;
    const ob = counts.OB / n;
    const afg = counts.AFG / n;
    const km = counts.KM / n;
    assert.ok(ob > 0.02 && ob < 0.12, `OB=${ob}`);
    assert.ok(afg > 0.35 && afg < 0.55, `AFG=${afg}`);
    assert.ok(km > 0.38 && km < 0.62, `KM=${km}`);
  });

  test('분광형 색상: O/B 청백색, K/M 온난색', () => {
    const ob = hexLerpRgb('#9bb0ff', '#aabfff', 0.5);
    assert.ok(ob[2] > ob[0], 'OB는 파란 채널이 우세');
    const km = hexLerpRgb('#ffd2a1', '#ffcc6f', 0.5);
    assert.ok(km[0] > km[1] && km[1] > km[2] * 0.8, 'KM은 적색 우세 온난색');
    assert.deepEqual(hexLerpRgb('#9bb0ff', '#aabfff', 0), hexLerpRgb('#9bb0ff', '#9bb0ff', 0));
  });

  test('별 레이어 데이터는 결정적이고 범위 안에 든다', () => {
    const layer = STAR_LAYERS[1];
    const a = generateStarLayerData(500, layer, mulberry32(7));
    const b = generateStarLayerData(500, layer, mulberry32(7));
    assert.deepEqual([...a.positions.slice(0, 6)], [...b.positions.slice(0, 6)]);
    assert.equal(a.positions.length, 1500);
    assert.equal(a.colors.length, 1500);
    assert.equal(a.sizes.length, 500);
    for (let i = 0; i < 500; i++) {
      assert.ok(Math.abs(a.positions[i * 3]) <= layer.spreadX);
      assert.ok(Math.abs(a.positions[i * 3 + 1]) <= layer.spreadY);
      assert.ok(a.sizes[i] > 0);
      assert.ok(a.spikes[i] >= 0 && a.spikes[i] <= 1);
      assert.ok(a.colors[i * 3] >= 0 && a.colors[i * 3 + 2] >= 0);
    }
    // 밝은 별 일부에만 회절 스파이크가 붙는다
    assert.ok(a.spikes.some((v) => v > 0));
    assert.ok(a.spikes.some((v) => v === 0));
  });

  test('3개 깊이 레이어와 품질 감지', () => {
    assert.equal(STAR_LAYERS.length, 3);
    const zs = STAR_LAYERS.map((l) => l.z);
    assert.ok(zs[0] < zs[1] && zs[1] < zs[2], '원경·중경·근경 깊이 순서');
    const high = detectCosmicQuality({ width: 1440, hardwareConcurrency: 8 });
    assert.equal(high.tier, 'high');
    assert.ok(high.starCounts.reduce((s, c) => s + c, 0) >= 3000);
    assert.equal(high.nebulaOctaves, 5);
    const lowMobile = detectCosmicQuality({ width: 375, hardwareConcurrency: 8 });
    assert.equal(lowMobile.tier, 'low');
    assert.ok(lowMobile.starCounts.reduce((s, c) => s + c, 0) < high.starCounts.reduce((s, c) => s + c, 0));
    assert.equal(lowMobile.nebulaOctaves, 3);
    const lowGpu = detectCosmicQuality({ width: 1280, hardwareConcurrency: 2 });
    assert.equal(lowGpu.tier, 'low');
  });
});

describe('resolveServiceStatus', () => {
  test('상태별 톤 매핑', () => {
    assert.equal(resolveServiceStatus('live').tone, 'active');
    assert.equal(resolveServiceStatus('beta').tone, 'active');
    assert.equal(resolveServiceStatus('beta').label.ko, '베타 · 온라인');
    assert.equal(resolveServiceStatus('coming_soon').tone, 'standby');
    assert.equal(resolveServiceStatus('offline').tone, 'error');
    assert.equal(resolveServiceStatus('inactive').tone, 'inactive');
    assert.equal(resolveServiceStatus(undefined).tone, 'active');
    assert.equal(resolveServiceStatus('live').label.ko, '온라인');
  });
});
