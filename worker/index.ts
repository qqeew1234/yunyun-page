import fallbackPayload from '../src/data/projects.generated.json';
import { validateProjectsPayload } from '../shared/projects-schema.mjs';

// 동기화(Cloudflare DNS 조회 → KV 갱신)는 GitHub Actions(sync-projects.yml)가 담당한다.
// 이 Worker는 KV의 projects.json을 읽어 서빙하는 역할만 하며, 동기화 쓰기는 하지 않는다.

export interface Env {
  ASSETS: Fetcher;
  PROJECTS_KV: KVNamespace;
}

const PROJECTS_JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
};

const NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

async function serveProjectsJson(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: PROJECTS_JSON_HEADERS });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
      status: 405,
      headers: { ...PROJECTS_JSON_HEADERS, Allow: 'GET, HEAD, OPTIONS' },
    });
  }

  let body: string | null = null;
  try {
    body = await env.PROJECTS_KV.get('projects.json');
    if (body) {
      let valid = false;
      try {
        valid = validateProjectsPayload(JSON.parse(body), { allowEmpty: false }).length === 0;
      } catch {
        valid = false;
      }
      if (!valid) {
        console.warn('[projects.json] KV payload failed new-schema validation, falling back to bundled payload');
        body = null;
      }
    }
  } catch (err) {
    console.warn('[projects.json] KV read failed, falling back to bundled payload:', String(err));
  }

  if (!body) {
    body = JSON.stringify(fallbackPayload, null, 2);
  }

  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: { ...PROJECTS_JSON_HEADERS, 'Content-Length': String(byteLength(body)) },
  });
}

// /version.json은 정적 에셋으로 두되 Worker가 응답 헤더를 강제해 엣지/브라우저 캐시를 방지한다.
async function serveVersionJson(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const assetUrl = new URL('/version.json', request.url);
  const assetResponse = await env.ASSETS.fetch(new Request(assetUrl, request));
  if (!assetResponse.ok) {
    return jsonResponse({ ok: false, error: 'version.json unavailable' }, 502, NO_STORE_HEADERS);
  }
  const headers = new Headers(assetResponse.headers);
  for (const [key, value] of Object.entries(NO_STORE_HEADERS)) {
    headers.set(key, value);
  }
  headers.delete('ETag');
  return new Response(request.method === 'HEAD' ? null : assetResponse.body, {
    status: assetResponse.status,
    headers,
  });
}

// /404 직접 접근도 실제 404 상태코드를 반환한다.
async function serveNotFound(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const assetResponse = await env.ASSETS.fetch(new Request(new URL('/404.html', request.url), request));
  const headers = new Headers(assetResponse.headers);
  return new Response(request.method === 'HEAD' ? null : assetResponse.body, {
    status: 404,
    headers,
  });
}

async function serveHealth(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405, {
      Allow: 'GET, HEAD',
      ...NO_STORE_HEADERS,
    });
  }

  let kvOk = false;
  let kvState: 'populated' | 'empty' | 'invalid' = 'empty';
  try {
    const value = await env.PROJECTS_KV.get('projects.json');
    if (value) {
      try {
        kvOk = validateProjectsPayload(JSON.parse(value), { allowEmpty: false }).length === 0;
        kvState = kvOk ? 'populated' : 'invalid';
      } catch {
        kvState = 'invalid';
      }
    } else {
      kvOk = true;
      kvState = 'empty';
    }
  } catch {
    kvOk = false;
  }

  const body = {
    ok: kvOk,
    service: 'yunyun-page',
    timestamp: new Date().toISOString(),
    kv: {
      ok: kvOk,
      state: kvState,
      fallback: !kvOk || kvState === 'empty',
    },
  };
  return jsonResponse(body, kvOk ? 200 : 503, NO_STORE_HEADERS);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/projects.json') {
      return serveProjectsJson(request, env);
    }
    if (url.pathname === '/version.json') {
      return serveVersionJson(request, env);
    }
    if (url.pathname === '/404' || url.pathname === '/404/') {
      return serveNotFound(request, env);
    }
    if (url.pathname === '/health') {
      return serveHealth(request, env);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;