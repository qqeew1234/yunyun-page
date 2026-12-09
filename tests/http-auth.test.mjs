import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeSyncRequest, timingSafeEqual } from '../shared/http-auth.mjs';

describe('authorizeSyncRequest', () => {
  test('시크릿이 없으면 기본값 없이 503으로 실패 닫는다', () => {
    assert.deepEqual(authorizeSyncRequest('Bearer 1234567890', undefined), {
      ok: false,
      status: 503,
      error: 'CRON_SECRET is not configured',
    });
    assert.equal(authorizeSyncRequest('Bearer x', '').status, 503);
    assert.equal(authorizeSyncRequest('Bearer x', '   ').status, 503);
  });

  test('올바른 Bearer 토큰만 허용한다', () => {
    assert.deepEqual(authorizeSyncRequest('Bearer s3cret-value', 's3cret-value'), { ok: true });
    assert.equal(authorizeSyncRequest('Bearer wrong', 's3cret-value').status, 401);
    assert.equal(authorizeSyncRequest('s3cret-value', 's3cret-value').status, 401);
    assert.equal(authorizeSyncRequest(null, 's3cret-value').status, 401);
    assert.equal(authorizeSyncRequest('', 's3cret-value').status, 401);
  });
});

describe('timingSafeEqual', () => {
  test('동일 문자열은 true, 다르면 false', () => {
    assert.equal(timingSafeEqual('abc', 'abc'), true);
    assert.equal(timingSafeEqual('abc', 'abd'), false);
    assert.equal(timingSafeEqual('abc', 'abcd'), false);
  });
});
