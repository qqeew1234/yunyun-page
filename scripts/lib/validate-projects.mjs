// 레지스트리 대조 등 CLI 전용 검증. 페이로드 스키마 검증은 shared/projects-schema.mjs에 위임한다.

import { validateProjectsPayload } from '../../shared/projects-schema.mjs';

const ALLOWED_STATUSES = new Set(['live', 'beta', 'coming_soon']);

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function hasUnsafeHtml(v) {
  return typeof v === 'string' && /[<>]/.test(v);
}

function isLocalizedPair(v) {
  return Boolean(v)
    && typeof v === 'object'
    && !Array.isArray(v)
    && (v.ko === undefined || typeof v.ko === 'string')
    && (v.en === undefined || typeof v.en === 'string')
    && (isNonEmptyString(v.ko) || isNonEmptyString(v.en));
}

function parseUrl(v) {
  try {
    return new URL(v);
  } catch {
    return null;
  }
}

function validateProjectFields(project, label, errors) {
  if (!project || typeof project !== 'object') {
    errors.push(`${label}: 객체가 아닙니다.`);
    return;
  }
  if (!isNonEmptyString(project.id)) errors.push(`${label}.id가 비어 있습니다.`);
  if (!isLocalizedPair(project.name)) errors.push(`${label}.name이 {ko,en} 중 하나 이상 비어 있지 않은 문자열 쌍이 아닙니다.`);
  if (!isNonEmptyString(project.description)) errors.push(`${label}.description이 비어 있습니다.`);
  if (hasUnsafeHtml(project.description)) errors.push(`${label}.description에 HTML 위험 문자(<, >)가 있습니다.`);
  if (!isNonEmptyString(project.category)) errors.push(`${label}.category가 비어 있습니다.`);
  if (hasUnsafeHtml(project.category)) errors.push(`${label}.category에 HTML 위험 문자(<, >)가 있습니다.`);
  if (!ALLOWED_STATUSES.has(project.status)) {
    errors.push(`${label}.status가 허용값(live/beta/coming_soon)이 아닙니다: ${String(project.status)}`);
  }
  if (!Array.isArray(project.platforms) || project.platforms.length === 0 || !project.platforms.every(isNonEmptyString)) {
    errors.push(`${label}.platforms가 비어 있지 않은 문자열 배열이 아닙니다.`);
  }
  if (typeof project.order !== 'number' || !Number.isFinite(project.order)) {
    errors.push(`${label}.order가 숫자가 아닙니다.`);
  }
  const url = parseUrl(project.url);
  if (!url || url.protocol !== 'https:') {
    errors.push(`${label}.url이 https URL이 아닙니다: ${String(project.url)}`);
  } else if (project.hostname && project.hostname !== url.hostname) {
    errors.push(`${label}.hostname(${project.hostname})이 url 호스트(${url.hostname})와 다릅니다.`);
  }
  const icon = parseUrl(project.icon ?? '');
  if (!icon || icon.protocol !== 'https:') {
    errors.push(`${label}.icon이 https URL이 아닙니다: ${String(project.icon)}`);
  }
  if (project.tags !== undefined) {
    if (!Array.isArray(project.tags) || !project.tags.every(isNonEmptyString)) {
      errors.push(`${label}.tags가 비어 있지 않은 문자열 배열이 아닙니다.`);
    } else if (project.tags.some(hasUnsafeHtml)) {
      errors.push(`${label}.tags에 HTML 위험 문자(<, >)가 있습니다.`);
    }
  }
  if (project.shortName !== undefined && !isLocalizedPair(project.shortName)) {
    errors.push(`${label}.shortName이 {ko,en} 중 하나 이상 비어 있지 않은 문자열 쌍이 아닙니다.`);
  } else if (
    project.shortName &&
    typeof project.shortName === 'object' &&
    (hasUnsafeHtml(project.shortName.ko) || hasUnsafeHtml(project.shortName.en))
  ) {
    errors.push(`${label}.shortName에 HTML 위험 문자(<, >)가 있습니다.`);
  }
}

export function validateProjectsData({ registry, generated, requireLive = false }) {
  const errors = [];

  if (!registry || typeof registry !== 'object') {
    errors.push('registry: 객체가 아닙니다.');
    return errors;
  }
  for (const pattern of registry.excludePatterns ?? []) {
    try {
      new RegExp(pattern, 'i');
    } catch {
      errors.push(`registry.excludePatterns의 정규식이 올바르지 않습니다: ${pattern}`);
    }
  }

  const seenSourceIds = new Set();
  for (const [key, override] of Object.entries(registry.overrides ?? {})) {
    if (override && typeof override === 'object') {
      if (override.id !== undefined && override.id !== key) {
        errors.push(`registry.overrides.${key}.id(${override.id})가 키와 다릅니다.`);
      }
      if (override.status !== undefined && !ALLOWED_STATUSES.has(override.status)) {
        errors.push(`registry.overrides.${key}.status가 허용값이 아닙니다: ${String(override.status)}`);
      }
      if (override.name !== undefined && !isLocalizedPair(override.name)) {
        errors.push(`registry.overrides.${key}.name이 {ko,en} 중 하나 이상 비어 있지 않은 문자열 쌍이 아닙니다.`);
      }
      if (override.shortName !== undefined && !isLocalizedPair(override.shortName)) {
        errors.push(`registry.overrides.${key}.shortName이 {ko,en} 중 하나 이상 비어 있지 않은 문자열 쌍이 아닙니다.`);
      }
      const url = override.url ? parseUrl(override.url) : null;
      if (url && override.hostname === undefined && url.hostname !== `${key}.yunyun.page` && !url.hostname.endsWith('.yunyun.page')) {
        errors.push(`registry.overrides.${key}.url 호스트가 yunyun.page 하위가 아닙니다: ${url.hostname}`);
      }
    }
    seenSourceIds.add(key);
  }

  for (const manual of registry.manualProjects ?? []) {
    validateProjectFields(manual, `registry.manualProjects(${manual?.id ?? '?'})`, errors);
    if (manual?.id && seenSourceIds.has(manual.id)) {
      errors.push(`registry.manualProjects(${manual.id}): overrides와 id가 중복되어 동기화 시 누락됩니다.`);
    }
    if (manual?.id) seenSourceIds.add(manual.id);
  }

  if (!generated || typeof generated !== 'object') {
    errors.push('generated: 객체가 아닙니다.');
  } else {
    for (const error of validateProjectsPayload(generated, { allowEmpty: !requireLive })) {
      errors.push(error.replace(/^payload/, 'generated'));
    }
    if (requireLive && generated.source !== 'cloudflare-dns') {
      errors.push(`generated.source가 cloudflare-dns가 아닙니다: ${String(generated.source)}`);
    }
  }

  return errors;
}
