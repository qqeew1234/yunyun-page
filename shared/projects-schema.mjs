// 프로젝트 페이로드({ schemaVersion, updatedAt, hub, projects }) 순수 스키마 검증.
// Node 전용 API(fs/path/process 등)를 사용하지 않아 Worker와 Node CLI가 함께 import할 수 있다.

const ALLOWED_STATUSES = new Set(['live', 'beta', 'coming_soon']);

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

// 외부 메타데이터가 SSR HTML로 렌더될 때 마크업/스크립트 주입을 막기 위해 <, >를 거부한다.
function hasUnsafeHtml(v) {
  return typeof v === 'string' && /[<>]/.test(v);
}

// name은 ko/en 양쪽 모두 문자열이어야 하며, 둘 중 하나 이상이 비어 있지 않아야 한다.
function isValidLocalizedName(v) {
  return Boolean(v)
    && typeof v === 'object'
    && !Array.isArray(v)
    && typeof v.ko === 'string'
    && typeof v.en === 'string'
    && (v.ko.trim().length > 0 || v.en.trim().length > 0);
}

// shortName 같은 선택 필드용: 한쪽만 있어도 허용한다.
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

export function validateProjectsPayload(payload, options = {}) {
  const allowEmpty = Boolean(options?.allowEmpty);
  const errors = [];

  if (!payload || typeof payload !== 'object') {
    errors.push('payload: 객체가 아닙니다.');
    return errors;
  }
  if (payload.schemaVersion !== 1) errors.push(`payload.schemaVersion이 1이 아닙니다: ${String(payload.schemaVersion)}`);
  if (!parseUrl(payload.hub?.url)) errors.push('payload.hub.url이 올바른 URL이 아닙니다.');
  if (Number.isNaN(Date.parse(payload.updatedAt))) errors.push('payload.updatedAt이 올바른 날짜가 아닙니다.');
  if (!Array.isArray(payload.projects)) {
    errors.push('payload.projects가 배열이 아닙니다.');
    return errors;
  }
  if (!allowEmpty && payload.projects.length === 0) {
    errors.push('payload.projects가 비어 있습니다.');
  }

  const ids = new Set();
  let prevOrder = -Infinity;
  payload.projects.forEach((project, index) => {
    const label = `payload.projects(${project?.id ?? index})`;
    if (!project || typeof project !== 'object') {
      errors.push(`${label}: 객체가 아닙니다.`);
      return;
    }
    if (!isNonEmptyString(project.id)) errors.push(`${label}.id가 비어 있습니다.`);
    if (!isValidLocalizedName(project.name)) errors.push(`${label}.name이 {ko,en} 문자열 쌍이 아닙니다.`);
    if (
      project.name &&
      typeof project.name === 'object' &&
      (hasUnsafeHtml(project.name.ko) || hasUnsafeHtml(project.name.en))
    ) {
      errors.push(`${label}.name에 HTML 위험 문자(<, >)가 있습니다.`);
    }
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
    if (project.tags !== undefined && (!Array.isArray(project.tags) || !project.tags.every(isNonEmptyString))) {
      errors.push(`${label}.tags가 비어 있지 않은 문자열 배열이 아닙니다.`);
    } else if (Array.isArray(project.tags) && project.tags.some(hasUnsafeHtml)) {
      errors.push(`${label}.tags에 HTML 위험 문자(<, >)가 있습니다.`);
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
    if (project.id) {
      if (ids.has(project.id)) errors.push(`payload.projects: id가 중복되었습니다: ${project.id}`);
      ids.add(project.id);
    }
    if (typeof project.order === 'number') {
      if (project.order < prevOrder) errors.push('payload.projects가 order 오름차순으로 정렬되어 있지 않습니다.');
      prevOrder = project.order;
    }
  });

  return errors;
}
