import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');

const ZONE_ID = process.env.CLOUDFLARE_ZONE_ID || '517ca4256d0c953da96d0721a07eb2e4';
const ROOT_DOMAIN = (process.env.ROOT_DOMAIN || 'yunyun.page').toLowerCase();

function decodeHtmlEntities(input) {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function normalizeSiteTitle(rawTitle) {
  if (!rawTitle) return undefined;
  const trimmed = rawTitle.trim();
  const primary = trimmed.split(/\s*(?:\||—|–|\s-\s)\s*/)[0]?.trim();
  return primary || trimmed;
}

async function fetchLiveSubdomainMeta(hostname) {
  const url = `https://${hostname}/`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'YunYun-Hub-Sync/1.0 (+https://yunyun.page)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) return {};
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html')) return {};
    const html = (await res.text()).slice(0, 65536);

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch
      ? normalizeSiteTitle(decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ')))
      : undefined;

    const descMatch =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
    const description = descMatch ? decodeHtmlEntities(descMatch[1].replace(/\s+/g, ' ')) : undefined;

    const iconMatch =
      html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i) ||
      html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*icon[^"']*["']/i);
    let icon;
    if (iconMatch?.[1]) {
      try {
        icon = new URL(iconMatch[1], url).href;
      } catch {
        icon = undefined;
      }
    }
    return { title, description, icon };
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDnsRecordsFromApi(token) {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/zones/${ZONE_ID}/dns_records?per_page=100`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    }
  );
  if (!res.ok) {
    throw new Error(`Cloudflare API HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!data.success || !Array.isArray(data.result)) {
    throw new Error(`Cloudflare API error: ${JSON.stringify(data.errors || [])}`);
  }
  return data.result;
}

async function fetchDnsRecordsFromCfCli() {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'cmd.exe' : 'npx';
  const args = isWin
    ? ['/c', 'npx', 'cf', 'dns', 'records', 'list', '--zone', ZONE_ID]
    : ['cf', 'dns', 'records', 'list', '--zone', ZONE_ID];
  const { stdout } = await execFileAsync(cmd, args, {
    cwd: ROOT_DIR,
    maxBuffer: 4 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout);
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.result)) return parsed.result;
  throw new Error('Unexpected cf dns records list output');
}

async function main() {
  const offline = process.argv.includes('--offline');
  const registryPath = resolve(ROOT_DIR, 'src/data/projects.registry.json');
  const registry = JSON.parse(await readFile(registryPath, 'utf8'));

  let dnsRecords = [];
  let source = 'cloudflare-dns';

  if (offline) {
    source = 'registry-offline';
  } else {
    const token = (process.env.CF_DNS_READ_TOKEN || process.env.CLOUDFLARE_API_TOKEN || '').trim();
    try {
      dnsRecords = token ? await fetchDnsRecordsFromApi(token) : await fetchDnsRecordsFromCfCli();
    } catch (err) {
      console.warn(`[sync-projects] Live DNS lookup failed (${err.message}); falling back to registry overrides.`);
      source = 'registry-fallback';
      dnsRecords = Object.keys(registry.overrides || {}).map((id) => ({
        type: 'AAAA',
        name: `${id}.${ROOT_DOMAIN}`,
        content: '100::',
      }));
    }
  }

  if (offline) {
    dnsRecords = Object.keys(registry.overrides || {}).map((id) => ({
      type: 'AAAA',
      name: `${id}.${ROOT_DOMAIN}`,
      content: '100::',
    }));
  }

  const excludeHostnames = new Set((registry.excludeHostnames || []).map((h) => h.toLowerCase()));
  const excludeRegexes = (registry.excludePatterns || []).map((p) => new RegExp(p, 'i'));
  const overrides = registry.overrides || {};
  const allowedTypes = new Set(['A', 'AAAA', 'CNAME']);

  const discovered = new Map();
  for (const record of dnsRecords) {
    const type = (record.type || '').toUpperCase();
    if (!allowedTypes.has(type)) continue;
    const hostname = (record.name || '').trim().toLowerCase().replace(/\.$/, '');
    const content = (record.content || '').trim().toLowerCase();
    if (!hostname || hostname === ROOT_DOMAIN) continue;
    if (!hostname.endsWith(`.${ROOT_DOMAIN}`)) continue;
    if (content.endsWith('.r2.dev') || content.includes('.r2.cloudflarestorage.com')) continue;
    if (excludeHostnames.has(hostname)) continue;

    const label = hostname.slice(0, -(ROOT_DOMAIN.length + 1));
    if (!label || label.includes('.')) continue;
    if (excludeRegexes.some((rx) => rx.test(label))) continue;

    if (!discovered.has(label)) discovered.set(label, hostname);
  }

  const projects = [];
  const seenIds = new Set();

  for (const [id, hostname] of discovered.entries()) {
    const override = overrides[id];
    if (override) {
      projects.push({
        id,
        name: override.name ?? id,
        description: override.description ?? `${hostname} 웹 서비스`,
        url: override.url ?? `https://${hostname}`,
        hostname,
        category: override.category ?? '웹 서비스',
        platforms: Array.isArray(override.platforms) && override.platforms.length > 0 ? override.platforms : ['Web'],
        status: override.status ?? 'live',
        icon: override.icon ?? `https://${hostname}/favicon.ico`,
        order: typeof override.order === 'number' ? override.order : 50,
      });
      seenIds.add(id);
      continue;
    }

    const liveMeta = offline ? {} : await fetchLiveSubdomainMeta(hostname);
    projects.push({
      id,
      name: liveMeta.title || id,
      description: liveMeta.description || `${hostname}에서 운영 중인 윤윤 웹 서비스`,
      url: `https://${hostname}`,
      hostname,
      category: '웹 서비스',
      platforms: ['Web'],
      status: 'live',
      icon: liveMeta.icon || `https://${hostname}/favicon.ico`,
      order: 99,
    });
    seenIds.add(id);
  }

  for (const manual of registry.manualProjects || []) {
    if (!manual?.id || seenIds.has(manual.id)) continue;
    projects.push(manual);
    seenIds.add(manual.id);
  }

  projects.sort((a, b) => (a.order !== b.order ? a.order - b.order : a.name.localeCompare(b.name, 'ko-KR')));

  const payload = {
    schemaVersion: 1,
    hub: { name: '윤윤', url: `https://${ROOT_DOMAIN}` },
    updatedAt: new Date().toISOString(),
    source,
    projects,
  };

  const formatted = JSON.stringify(payload, null, 2) + '\n';
  await writeFile(resolve(ROOT_DIR, 'src/data/projects.generated.json'), formatted, 'utf8');
  await writeFile(resolve(ROOT_DIR, 'public/projects.json'), formatted, 'utf8');

  console.log(`[sync-projects] Generated ${projects.length} projects (source: ${source}): ${projects.map((p) => p.id).join(', ')}`);
}

main().catch((err) => {
  console.error('[sync-projects] Fatal error:', err);
  process.exit(1);
});
