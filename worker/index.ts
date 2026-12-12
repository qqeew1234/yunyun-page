import fallbackPayload from '../src/data/projects.generated.json';

// 동기화(Cloudflare DNS 조회 → KV 갱신)는 GitHub Actions(sync-projects.yml)가 단독 담당한다.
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

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function isNewSchemaPayload(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const payload = value as { schemaVersion?: unknown; projects?: unknown };
  if (payload.schemaVersion !== 1 || !Array.isArray(payload.projects) || payload.projects.length === 0) return false;
  return payload.projects.every((p) => {
    const name = (p as { name?: unknown } | null)?.name;
    if (!name || typeof name !== 'object' || Array.isArray(name)) return false;
    const n = name as { ko?: unknown; en?: unknown };
    return typeof n.ko === 'string' && typeof n.en === 'string' && (n.ko.trim().length > 0 || n.en.trim().length > 0);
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
        valid = isNewSchemaPayload(JSON.parse(body));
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/projects.json') {
      return serveProjectsJson(request, env);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
