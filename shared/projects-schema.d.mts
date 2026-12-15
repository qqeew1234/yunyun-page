export type ProjectStatus = 'live' | 'beta' | 'coming_soon';

export interface ProjectItem {
  id: string;
  name: { ko: string; en: string };
  description: string;
  url: string;
  hostname?: string;
  category: string;
  categoryEn?: string;
  descriptionEn?: string;
  platforms: string[];
  status: ProjectStatus;
  icon: string;
  order: number;
  tags?: string[];
  shortName?: { ko?: string; en?: string };
}

export interface ProjectsPayload {
  schemaVersion: number;
  hub: { name: string; url: string };
  updatedAt: string;
  source: string;
  projects: ProjectItem[];
}

export interface ValidateProjectsPayloadOptions {
  allowEmpty?: boolean;
}

export function validateProjectsPayload(payload: unknown, options?: ValidateProjectsPayloadOptions): string[];
