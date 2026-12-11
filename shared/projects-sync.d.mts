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
  tags?: string[];
  shortName?: { ko: string; en: string };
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

export interface LiveMeta {
  title?: string;
  description?: string;
  icon?: string;
}

export function decodeHtmlEntities(input: string): string;
export function normalizeSiteTitle(rawTitle?: string): string | undefined;
export function extractMetaFromHtml(html: string, baseUrl: string): LiveMeta;
export function fetchLiveSubdomainMeta(hostname: string, fetchImpl?: typeof fetch): Promise<LiveMeta>;

export function buildProjectsPayload(options: {
  dnsRecords: DnsRecordLike[];
  registry: ProjectsRegistry;
  rootDomain?: string;
  fetchLiveMeta?: boolean;
  metaFetcher?: ((hostname: string) => Promise<LiveMeta>) | null;
  now?: () => Date;
  source?: string;
}): Promise<ProjectsPayload>;

export function fetchAllDnsRecords(options: {
  token: string;
  zoneId: string;
  fetchImpl?: typeof fetch;
  perPage?: number;
  maxPages?: number;
}): Promise<DnsRecordLike[]>;
