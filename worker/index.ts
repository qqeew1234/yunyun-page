import fallbackPayload from '../src/data/projects.generated.json';
import registry from '../src/data/projects.registry.json';
import { buildProjectsPayload, fetchAllDnsRecords } from '../shared/projects-sync.mjs';
import type { ProjectsRegistry } from '../shared/projects-sync.mjs';

// GitHub Actions의 scheduled 이벤트가 이 저장소에서 발화하지 않아,
// Cloudflare Cron Trigger가 DNS 조회 → KV 갱신을 직접 수행한다.
// GitHub Actions(sync-projects.yml)는 수동 실행/검증용으로만 유지한다.

export interface Env {
  ASSETS: Fetcher;
  PROJECTS_KV: KVNamespace;
  CLOUDFLARE_API_TOKEN: string;
  CLOUDFLARE_ZONE_ID: string;
  ROOT_DOMAIN: string;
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

async function syncProjects(env: Env): Promise<void> {
  const token = (env.CLOUDFLARE_API_TOKEN || '').trim();
  const zoneId = (env.CLOUDFLARE_ZONE_ID || '').trim();
  const rootDomain = (env.ROOT_DOMAIN || 'yunyun.page').trim().toLowerCase();
  if (!token || !zoneId) {
    console.error('[scheduled-sync] Missing CLOUDFLARE_API_TOKEN or CLOUDFLARE_ZONE_ID secret');
    return;
  }

  const dnsRecords = await fetchAllDnsRecords({ token, zoneId });
  const payload = await buildProjectsPayload({
    dnsRecords,
    registry: registry as unknown as ProjectsRegistry,
    rootDomain,
    fetchLiveMeta: true,
    source: 'cloudflare-dns',
  });
  if (!Array.isArray(payload.projects) || payload.projects.length === 0) {
    throw new Error('[scheduled-sync] Empty projects payload; KV left unchanged');
  }

  await env.PROJECTS_KV.put('projects.json', JSON.stringify(payload, null, 2));
  console.log(`[scheduled-sync] Updated projects.json (${payload.projects.length} projects, ${payload.updatedAt})`);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/projects.json') {
      return serveProjectsJson(request, env);
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(syncProjects(env).catch((err) => {
      console.error('[scheduled-sync] Failed:', String(err));
    }));
  },
} satisfies ExportedHandler<Env>;
