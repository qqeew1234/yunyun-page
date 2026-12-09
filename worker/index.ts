import registry from '../src/data/projects.registry.json';
import fallbackPayload from '../src/data/projects.generated.json';
import { buildProjectsPayload, type DnsRecordLike, type ProjectsRegistry } from './projects-sync';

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
  'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
};

const SYNC_API_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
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

function timingSafeEqual(a: string, b: string): boolean {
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

async function serveProjectsJson(request: Request, env: Env): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: PROJECTS_JSON_HEADERS });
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
    headers: PROJECTS_JSON_HEADERS,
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

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records?per_page=100`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    }
  );

  if (!res.ok) {
    throw new Error(`Cloudflare DNS API returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    success?: boolean;
    errors?: Array<{ message?: string }>;
    result?: DnsRecordLike[];
  };

  if (!data.success || !Array.isArray(data.result)) {
    throw new Error(`Cloudflare DNS API error: ${JSON.stringify(data.errors ?? [])}`);
  }

  const payload = await buildProjectsPayload({
    dnsRecords: data.result,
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
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: SYNC_API_HEADERS });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
      status: 405,
      headers: SYNC_API_HEADERS,
    });
  }

  const expectedSecret = env.CRON_SECRET?.trim() || '';
  if (!expectedSecret) {
    // 시크릿 미설정 시 기본값으로 대체하지 않고 실패로 닫는다 (가입자 우회 방지).
    return new Response(JSON.stringify({ ok: false, error: 'CRON_SECRET is not configured' }), {
      status: 503,
      headers: SYNC_API_HEADERS,
    });
  }
  const authHeader = request.headers.get('Authorization') || '';
  const providedSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!providedSecret || !timingSafeEqual(providedSecret, expectedSecret)) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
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
    const message = err instanceof Error ? err.message : String(err);
    console.error('[manual-sync] Failed:', message);
    return new Response(JSON.stringify({ ok: false, error: message }), {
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
    ctx.waitUntil(syncProjectsToKv(env, 'cloudflare-dns-cron'));
  },
} satisfies ExportedHandler<Env>;
