// 동기화 엔드포인트용 Bearer 인증 헬퍼 (worker에서 공유).

export function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

/**
 * expectedSecret이 비어 있으면 기본값으로 대체하지 않고 503으로 실패 닫는다.
 * @returns {{ ok: true } | { ok: false, status: number, error: string }}
 */
export function authorizeSyncRequest(authorizationHeader, expectedSecret) {
  const expected = (expectedSecret ?? '').trim();
  if (!expected) {
    return { ok: false, status: 503, error: 'CRON_SECRET is not configured' };
  }
  const header = authorizationHeader ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!provided || !timingSafeEqual(provided, expected)) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }
  return { ok: true };
}
