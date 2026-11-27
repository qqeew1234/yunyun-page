export type ProjectStatus = 'live' | 'beta' | 'coming_soon';

export interface ProjectItem {
  id: string;
  name: string;
  description: string;
  url: string;
  hostname?: string;
  category: string;
  platforms: string[];
  status: ProjectStatus;
  icon: string;
  order: number;
}

export interface ProjectsPayload {
  schemaVersion: number;
  hub: {
    name: string;
    url: string;
  };
  updatedAt: string;
  source: string;
  projects: ProjectItem[];
}

export interface DnsRecordLike {
  type?: string;
  name?: string;
  content?: string;
}

export interface ProjectsRegistry {
  excludeHostnames?: string[];
  excludePatterns?: string[];
  manualProjects?: ProjectItem[];
  overrides?: Record<string, Partial<ProjectItem>>;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function normalizeSiteTitle(rawTitle?: string): string | undefined {
  if (!rawTitle) return undefined;
  const trimmed = rawTitle.trim();
  const primary = trimmed.split(/\s*(?:\||—|–|\s-\s)\s*/)[0]?.trim();
  return primary || trimmed;
}

function extractMetaFromHtml(html: string, baseUrl: string): {
  title?: string;
  description?: string;
  icon?: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? normalizeSiteTitle(decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ')))
    : undefined;

  const descRegex1 = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i;
  const descRegex2 = /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i;
  const descMatch = html.match(descRegex1) || html.match(descRegex2);
  const description = descMatch ? decodeHtmlEntities(descMatch[1].replace(/\s+/g, ' ')) : undefined;

  const iconRegex1 = /<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i;
  const iconRegex2 = /<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*icon[^"']*["']/i;
  const iconMatch = html.match(iconRegex1) || html.match(iconRegex2);
  let icon: string | undefined;
  if (iconMatch && iconMatch[1]) {
    try {
      icon = new URL(iconMatch[1], baseUrl).href;
    } catch {
      icon = undefined;
    }
  }

  return { title, description, icon };
}

async function fetchLiveSubdomainMeta(hostname: string): Promise<{
  title?: string;
  description?: string;
  icon?: string;
}> {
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
    return extractMetaFromHtml(html, url);
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cloudflare DNS 레코드 목록과 레지스트리 설정을 병합하여 중앙 projects.json 페이로드를 생성합니다.
 */
export async function buildProjectsPayload(options: {
  dnsRecords: DnsRecordLike[];
  registry: ProjectsRegistry;
  rootDomain?: string;
  fetchLiveMeta?: boolean;
  source?: string;
}): Promise<ProjectsPayload> {
  const rootDomain = (options.rootDomain ?? 'yunyun.page').toLowerCase();
  const excludeHostnames = new Set(
    (options.registry.excludeHostnames ?? []).map((h) => h.toLowerCase())
  );
  const excludeRegexes = (options.registry.excludePatterns ?? []).map((p) => new RegExp(p, 'i'));
  const overrides = options.registry.overrides ?? {};

  const discoveredSubdomains = new Map<string, string>();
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

  const projects: ProjectItem[] = [];
  const seenIds = new Set<string>();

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
      });
      seenIds.add(id);
      continue;
    }

    const liveMeta = options.fetchLiveMeta ? await fetchLiveSubdomainMeta(hostname) : {};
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

  for (const manual of options.registry.manualProjects ?? []) {
    if (!manual?.id || seenIds.has(manual.id)) continue;
    projects.push({
      ...manual,
      hostname: manual.hostname ?? (() => {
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
    updatedAt: new Date().toISOString(),
    source: options.source ?? 'cloudflare-dns',
    projects,
  };
}
