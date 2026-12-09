import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectsPayload, fetchAllDnsRecords } from '../shared/projects-sync.mjs';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');

const ROOT_DOMAIN = (process.env.ROOT_DOMAIN || 'yunyun.page').toLowerCase();

function requireZoneId() {
  const zoneId = (process.env.CLOUDFLARE_ZONE_ID || '').trim();
  if (!zoneId) {
    throw new Error(
      'CLOUDFLARE_ZONE_ID가 설정되지 않았습니다. 환경 변수에 Zone ID를 지정하세요.'
    );
  }
  return zoneId;
}

async function fetchDnsRecordsFromCfCli(zoneId) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'cmd.exe' : 'npx';
  const args = isWin
    ? ['/c', 'npx', 'cf', 'dns', 'records', 'list', '--zone', zoneId]
    : ['cf', 'dns', 'records', 'list', '--zone', zoneId];
  const { stdout } = await execFileAsync(cmd, args, {
    cwd: ROOT_DIR,
    maxBuffer: 4 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout);
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.result)) return parsed.result;
  throw new Error('Unexpected cf dns records list output');
}

function registryFallbackRecords(registry) {
  return Object.keys(registry.overrides || {}).map((id) => ({
    type: 'AAAA',
    name: `${id}.${ROOT_DOMAIN}`,
    content: '100::',
  }));
}

async function main() {
  const offline = process.argv.includes('--offline');
  const registryPath = resolve(ROOT_DIR, 'src/data/projects.registry.json');
  const registry = JSON.parse(await readFile(registryPath, 'utf8'));

  let dnsRecords = [];
  let source = 'cloudflare-dns';

  if (offline) {
    source = 'registry-offline';
    dnsRecords = registryFallbackRecords(registry);
  } else {
    const token = (process.env.CF_DNS_READ_TOKEN || process.env.CLOUDFLARE_API_TOKEN || '').trim();
    try {
      dnsRecords = token
        ? await fetchAllDnsRecords({ token, zoneId: requireZoneId() })
        : await fetchDnsRecordsFromCfCli(requireZoneId());
    } catch (err) {
      console.warn(`[sync-projects] Live DNS lookup failed (${err.message}); falling back to registry overrides.`);
      source = 'registry-fallback';
      dnsRecords = registryFallbackRecords(registry);
    }
  }

  const payload = await buildProjectsPayload({
    dnsRecords,
    registry,
    rootDomain: ROOT_DOMAIN,
    fetchLiveMeta: !offline,
    source,
  });

  const formatted = JSON.stringify(payload, null, 2) + '\n';
  await writeFile(resolve(ROOT_DIR, 'src/data/projects.generated.json'), formatted, 'utf8');
  await writeFile(resolve(ROOT_DIR, 'public/projects.json'), formatted, 'utf8');

  console.log(`[sync-projects] Generated ${payload.projects.length} projects (source: ${payload.source}): ${payload.projects.map((p) => p.id).join(', ')}`);
}

main().catch((err) => {
  console.error('[sync-projects] Fatal error:', err);
  process.exit(1);
});
