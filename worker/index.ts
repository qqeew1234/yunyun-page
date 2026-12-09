import registry from '../src/data/projects.registry.json';
import fallbackPayload from '../src/data/projects.generated.json';
import { authorizeSyncRequest } from '../shared/http-auth.mjs';
import {
  buildProjectsPayload,
  fetchAllDnsRecords,
  type ProjectsRegistry,
} from './projects-sync';

export interface Env {
  ASSETS: Fetcher;
  PROJECTS_KV: KVNamespace;
  CLOUDFLARE_ZONE_ID: string;
  ROOT_DOMAIN?: string;
  CF_DNS_READ_TOKEN?: string;
  CRON_SECRET?: string;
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

// 동기화 엔드포인트는 동일 출처 허브 UI에서만 호출하므로 CORS를 허용하지 않는다.
const SYNC_API_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

interface SyncResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  count: number;
  syncedAt: string;
  source: string;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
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

async function syncProjectsToKv(
  env: Env,
  source: 'cloudflare-dns-cron' | 'cloudflare-dns-manual' = 'cloudflare-dns-cron'
): Promise<SyncResult> {
  const token = env.CF_DNS_READ_TOKEN?.trim();
  const zoneId = env.CLOUDFLARE_ZONE_ID?.trim();
  const rootDomain = env.ROOT_DOMAIN?.trim() || 'yunyun.page';

  if (!token || !zoneId) {
    const reason = 'CF_DNS_READ_TOKEN or CLOUDFLARE_ZONE_ID is not configured.';
    console.warn(`[cron] ${reason} Skipping DNS sync.`);
    return {
      ok: false,
      skipped: true,
      reason,
      count: 0,
      syncedAt: new Date().toISOString(),
      source,
    };
  }

  const dnsRecords = await fetchAllDnsRecords({ token, zoneId });

  const payload = await buildProjectsPayload({
    dnsRecords,
    registry: registry as ProjectsRegistry,
    rootDomain,
    fetchLiveMeta: true,
    source,
  });

  await env.PROJECTS_KV.put('projects.json', JSON.stringify(payload, null, 2));
  console.log(`[cron] Synced ${payload.projects.length} projects to PROJECTS_KV (${source}).`);

  return {
    ok: true,
    count: payload.projects.length,
    syncedAt: payload.updatedAt,
    source,
  };
}

async function handleManualSync(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
      status: 405,
      headers: { ...SYNC_API_HEADERS, Allow: 'POST' },
    });
  }

  const auth = authorizeSyncRequest(request.headers.get('Authorization'), env.CRON_SECRET);
  if (!auth.ok) {
    return new Response(JSON.stringify({ ok: false, error: auth.error }), {
      status: auth.status,
      headers: SYNC_API_HEADERS,
    });
  }

  try {
    const result = await syncProjectsToKv(env, 'cloudflare-dns-manual');
    if (result.skipped) {
      return new Response(
        JSON.stringify({ ok: false, error: result.reason, source: result.source }),
        { status: 503, headers: SYNC_API_HEADERS }
      );
    }
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: SYNC_API_HEADERS,
    });
  } catch (err) {
    // 내부 오류 상세는 로그에만 남기고 클라이언트에는 일반 메시지만 반환한다.
    console.error('[manual-sync] Failed:', err instanceof Error ? err.message : String(err));
    return new Response(JSON.stringify({ ok: false, error: 'Internal Server Error' }), {
      status: 500,
      headers: SYNC_API_HEADERS,
    });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/projects.json') {
      return serveProjectsJson(request, env);
    }
    if (url.pathname === '/api/cron/sync') {
      return handleManualSync(request, env);
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      syncProjectsToKv(env, 'cloudflare-dns-cron').catch((err) => {
        console.error(
          '[scheduled] Sync failed:',
          err instanceof Error ? err.message : String(err)
        );
      })
    );
  },
} satisfies ExportedHandler<Env>;
