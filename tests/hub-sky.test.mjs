import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SKY_PALETTE_24H,
  formatClock,
  getInterpolatedSky,
  getStaticBodyProgress,
} from '../src/scripts/hub-sky.js';
import { resolveServiceStatus } from '../src/scripts/service-status.js';

describe('hub-sky', () => {
  test('팔레트는 24개 항목을 가진다', () => {
    assert.equal(SKY_PALETTE_24H.length, 24);
  });

  test('정시에서는 팔레트 색과 일치하고 밤/낮이 구분된다', () => {
    const midnight = getInterpolatedSky(0);
    assert.equal(midnight.isDay, false);
    assert.equal(midnight.topCss, 'rgb(3, 6, 18)');
    const noon = getInterpolatedSky(12);
    assert.equal(noon.isDay, true);
    assert.equal(noon.topCss, 'rgb(24, 102, 194)');
  });

  test('시간 래핑(-1시=23시, 25시=1시)과 보간이 동작한다', () => {
    assert.equal(getInterpolatedSky(-1).topCss, getInterpolatedSky(23).topCss);
    assert.equal(getInterpolatedSky(25).topCss, getInterpolatedSky(1).topCss);
    // 6:30은 6시와 7시 top의 중간값
    assert.equal(getInterpolatedSky(6.5).topCss, 'rgb(50, 86, 142)');
  });

  test('천체 진행도는 낮/밤 구간 경계에서 0~1에 머문다', () => {
    assert.equal(getStaticBodyProgress(6, 0), 0);
    assert.equal(getStaticBodyProgress(12, 0), 0.5);
    assert.equal(getStaticBodyProgress(18, 0), 1);
    assert.ok(Math.abs(getStaticBodyProgress(0, 0) - 5 / 11) < 1e-9);
    assert.ok(Math.abs(getStaticBodyProgress(23, 0) - 4 / 11) < 1e-9);
  });

  test('formatClock은 두 자리로 맞춘다', () => {
    assert.equal(formatClock(4, 5), '04:05');
    assert.equal(formatClock(23, 59), '23:59');
  });
});

describe('resolveServiceStatus', () => {
  test('상태별 톤 매핑', () => {
    assert.equal(resolveServiceStatus('live').tone, 'active');
    assert.equal(resolveServiceStatus('beta').tone, 'active');
    assert.equal(resolveServiceStatus('beta').label.ko, '관측 중 · 베타');
    assert.equal(resolveServiceStatus('coming_soon').tone, 'standby');
    assert.equal(resolveServiceStatus('offline').tone, 'error');
    assert.equal(resolveServiceStatus('inactive').tone, 'inactive');
    assert.equal(resolveServiceStatus(undefined).tone, 'active');
  });
});
