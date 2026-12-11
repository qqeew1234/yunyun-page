// 프로젝트 동기화 공유 코어.
// worker/projects-sync.ts(타입 셸)와 scripts/sync-projects.mjs(CLI)가 함께 사용하며,
// 여기서 구현을 단일화해 양쪽 동작이 어긋나지 않게 한다.

export function decodeHtmlEntities(input) {
  return String(input)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .trim();
}

function safeCodePoint(code) {
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

export function normalizeSiteTitle(rawTitle) {
  if (!rawTitle) return undefined;
  const trimmed = rawTitle.trim();
  const primary = trimmed.split(/\s*(?:\||—|–|\s-\s)\s*/)[0]?.trim();
  return primary || trimmed;
}

function getAttribute(tag, name) {
  const doubleQuoted = new RegExp(`${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  if (doubleQuoted) return doubleQuoted[1];
  const singleQuoted = new RegExp(`${name}\\s*=\\s*'([^']*)'`, 'i').exec(tag);
  return singleQuoted ? singleQuoted[1] : undefined;
}

export function extractMetaFromHtml(html, baseUrl) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? normalizeSiteTitle(decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ')))
    : undefined;

  let description;
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = getAttribute(tag, 'name');
    if (name && name.toLowerCase() === 'description') {
      const content = getAttribute(tag, 'content');
      if (content) description = decodeHtmlEntities(content.replace(/\s+/g, ' '));
      break;
    }
  }

  let icon;
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = getAttribute(tag, 'rel');
    if (!rel || !/icon/i.test(rel)) continue;
    const href = getAttribute(tag, 'href');
    if (!href) continue;
    try {
      icon = new URL(href, baseUrl).href;
    } catch {
      icon = undefined;
    }
    break;
  }

  return { title, description, icon };
}

export async function fetchLiveSubdomainMeta(hostname, fetchImpl = fetch) {
  const url = `https://${hostname}/`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetchImpl(url, {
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
    return extractMetaFromHtml(html, url);
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cloudflare DNS 레코드 목록과 레지스트리 설정을 병합하여 중앙 projects.json 페이로드를 생성합니다.
 * options.metaFetcher를 주입하면 테스트에서 네트워크 없이 liveMeta를 시뮬레이션할 수 있습니다.
 */
export async function buildProjectsPayload(options) {
  const rootDomain = (options.rootDomain ?? 'yunyun.page').toLowerCase();
  const excludeHostnames = new Set(
    (options.registry.excludeHostnames ?? []).map((h) => h.toLowerCase())
  );
  const excludeRegexes = (options.registry.excludePatterns ?? []).map((p) => new RegExp(p, 'i'));
  const overrides = options.registry.overrides ?? {};
  const fetchMeta =
    options.metaFetcher ?? (options.fetchLiveMeta ? (h) => fetchLiveSubdomainMeta(h) : null);

  const discoveredSubdomains = new Map();
  const allowedTypes = new Set(['A', 'AAAA', 'CNAME']);

  for (const record of options.dnsRecords) {
    const type = (record.type ?? '').toUpperCase();
    if (!allowedTypes.has(type)) continue;

    const hostname = (record.name ?? '').trim().toLowerCase().replace(/\.$/, '');
    const content = (record.content ?? '').trim().toLowerCase();

    if (!hostname || hostname === rootDomain) continue;
    if (!hostname.endsWith(`.${rootDomain}`)) continue;
    if (content.endsWith('.r2.dev') || content.includes('.r2.cloudflarestorage.com')) continue;
    if (excludeHostnames.has(hostname)) continue;

    const label = hostname.slice(0, -(rootDomain.length + 1));
    if (!label || label.includes('.')) continue;
    if (excludeRegexes.some((rx) => rx.test(label))) continue;

    if (!discoveredSubdomains.has(label)) {
      discoveredSubdomains.set(label, hostname);
    }
  }

  const projects = [];
  const seenIds = new Set();

  // override가 있는 항목은 네트워크 조회 없이 즉시 확정하고, 나머지는 병렬로 조회한다.
  const pendingMeta = [];
  for (const [id, hostname] of discoveredSubdomains.entries()) {
    const override = overrides[id];
    if (override) {
      projects.push({
        id,
        name: override.name ?? id,
        description: override.description ?? `${hostname} 웹 서비스`,
        url: override.url ?? `https://${hostname}`,
        hostname,
        category: override.category ?? '웹 서비스',
        platforms: override.platforms && override.platforms.length > 0 ? override.platforms : ['Web'],
        status: override.status ?? 'live',
        icon: override.icon ?? `https://${hostname}/favicon.ico`,
        order: typeof override.order === 'number' ? override.order : 50,
        ...(Array.isArray(override.tags) ? { tags: override.tags } : {}),
        ...(override.shortName ? { shortName: override.shortName } : {}),
      });
      seenIds.add(id);
      continue;
    }
    pendingMeta.push({ id, hostname });
  }

  const liveMetas = await Promise.all(pendingMeta.map((entry) => fetchMeta?.(entry.hostname) ?? {}));
  pendingMeta.forEach(({ id, hostname }, index) => {
    const liveMeta = liveMetas[index] ?? {};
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
  });

  for (const manual of options.registry.manualProjects ?? []) {
    if (!manual?.id || seenIds.has(manual.id)) continue;
    projects.push({
      ...manual,
      hostname:
        manual.hostname ??
        (() => {
          try {
            return new URL(manual.url).hostname;
          } catch {
            return undefined;
          }
        })(),
    });
    seenIds.add(manual.id);
  }

  projects.sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.name.localeCompare(b.name, 'ko-KR');
  });

  return {
    schemaVersion: 1,
    hub: {
      name: '윤윤',
      url: `https://${rootDomain}`,
    },
    updatedAt: (options.now ? options.now() : new Date()).toISOString(),
    source: options.source ?? 'cloudflare-dns',
    projects,
  };
}

/**
 * Cloudflare DNS API를 페이지네이션으로 순회해 전체 레코드를 수집한다.
 * 기존 per_page=100 단일 조회로는 레코드가 100개를 넘으면 누락이 발생했다.
 */
export async function fetchAllDnsRecords({
  token,
  zoneId,
  fetchImpl = fetch,
  perPage = 100,
  maxPages = 20,
}) {
  const records = [];
  for (let page = 1; page <= maxPages; page++) {
    const res = await fetchImpl(
      `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records?per_page=${perPage}&page=${page}`,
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
    const data = await res.json();
    if (!data.success || !Array.isArray(data.result)) {
      throw new Error(`Cloudflare DNS API error: ${JSON.stringify(data.errors ?? [])}`);
    }
    records.push(...data.result);
    const totalPages = data.result_info?.total_pages;
    if (typeof totalPages === 'number' ? page >= totalPages : data.result.length < perPage) {
      break;
    }
  }
  return records;
}
