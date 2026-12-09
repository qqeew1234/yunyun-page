export function timingSafeEqual(a: string, b: string): boolean;

export type SyncAuthorizationResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: string };

export function authorizeSyncRequest(
  authorizationHeader: string | null | undefined,
  expectedSecret: string | undefined,
): SyncAuthorizationResult;
