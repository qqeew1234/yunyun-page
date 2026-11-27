import registry from '../src/data/projects.registry.json';
import fallbackPayload from '../src/data/projects.generated.json';
import { buildProjectsPayload, type DnsRecordLike, type ProjectsRegistry } from './projects-sync';

export interface Env {
  ASSETS: Fetcher;
  PROJECTS_KV: KVNamespace;
  CLOUDFLARE_ZONE_ID: string;
  ROOT_DOMAIN?: string;
  CF_DNS_READ_TOKEN?: string;
}

const PROJECTS_JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
};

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

async function syncProjectsToKv(env: Env): Promise<void> {
  const token = env.CF_DNS_READ_TOKEN?.trim();
  const zoneId = env.CLOUDFLARE_ZONE_ID?.trim();
  const rootDomain = env.ROOT_DOMAIN?.trim() || 'yunyun.page';

  if (!token || !zoneId) {
    console.warn('[cron] CF_DNS_READ_TOKEN or CLOUDFLARE_ZONE_ID is not configured; skipping DNS sync.');
    return;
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
    source: 'cloudflare-dns-cron',
  });

  await env.PROJECTS_KV.put('projects.json', JSON.stringify(payload, null, 2));
  console.log(`[cron] Synced ${payload.projects.length} projects to PROJECTS_KV.`);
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
    ctx.waitUntil(syncProjectsToKv(env));
  },
} satisfies ExportedHandler<Env>;
