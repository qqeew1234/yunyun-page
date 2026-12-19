// 서비스 메타데이터 정규화: 기존 CelestialService(한/영 로컬라이즈)에
// shortName/tags/categoryTokens/nodeColor를 보강한다. 순수 함수 (단위 테스트 대상).

export const DEFAULT_NODE_COLOR = '#47C6FF';

const MAX_SHORT_NAME_CHARS = 12;

/**
 * 캔버스 라벨용 짧은 이름 도출.
 * 1) '·' 또는 ' - ' 구분자 앞 세그먼트를 우선한다 ("Tempus · Real-Time..." → "Tempus").
 * 2) 단어 경계로만 절단한다 ("Value Prism"은 통째로, "HonestFrui" 같은 중간 절단 없음).
 *    단일 단어는 브랜드명이므로 길이 제한 없이 그대로 반환한다.
 */
export function deriveShortName(name) {
  const text = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return '';
  const segment = text
    .split(/\s*[·•]\s*|\s+-\s+/)
    .map((s) => s.trim())
    .filter(Boolean)[0] ?? text;
  const words = segment.split(' ').filter(Boolean);
  if (words.length <= 1) return segment;
  let out = '';
  for (const word of words) {
    const next = out ? `${out} ${word}` : word;
    if (Array.from(next).length <= MAX_SHORT_NAME_CHARS) out = next;
    else break;
  }
  return out || words[0];
}

function splitCategoryTokens(text) {
  return String(text ?? '')
    .split('·')
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * category({ko,en} | string)를 언어 쌍 토큰으로 정규화한다.
 * 한/영 토큰이 index 기준으로 정렬되도록 맞춘다 (ko가 기준).
 */
export function deriveCategoryTokens(category) {
  if (Array.isArray(category)) {
    return category
      .map((tok) => {
        if (typeof tok === 'string') return { ko: tok, en: tok };
        return { ko: tok?.ko ?? tok?.en ?? '', en: tok?.en ?? tok?.ko ?? '' };
      })
      .filter((tok) => tok.ko || tok.en);
  }
  if (category && typeof category === 'object') {
    const koTokens = splitCategoryTokens(category.ko ?? category.en ?? '');
    const enTokens = splitCategoryTokens(category.en ?? category.ko ?? '');
    const len = Math.max(koTokens.length, enTokens.length);
    const out = [];
    for (let i = 0; i < len; i++) {
      const ko = koTokens[i] ?? enTokens[i] ?? '';
      const en = enTokens[i] ?? koTokens[i] ?? '';
      if (ko || en) out.push({ ko, en });
    }
    return out;
  }
  return splitCategoryTokens(category).map((t) => ({ ko: t, en: t }));
}

export function categoryTokenKey(token) {
  return String(token?.en ?? token?.ko ?? '').trim().toLowerCase();
}

export function categoryTokenKeys(svc) {
  const tokens = Array.isArray(svc?.categoryTokens) && svc.categoryTokens.length > 0
    ? svc.categoryTokens
    : deriveCategoryTokens(svc?.category);
  return tokens.map(categoryTokenKey).filter(Boolean);
}

/**
 * 태그 폴백: 카테고리 토큰(한/영)만 사용한다.
 * platform(web/pwa/rss)은 유사도 태그가 아니므로 제외한다 (표시는 platforms 메타로 별도 유지).
 * 큐레이션 태그가 있으면 그대로 사용한다.
 */
export function deriveTags(svc) {
  const seen = new Set();
  const tags = [];
  const push = (raw) => {
    const v = String(raw ?? '').trim().toLowerCase();
    if (v && !seen.has(v)) {
      seen.add(v);
      tags.push(v);
    }
  };
  for (const tok of deriveCategoryTokens(svc?.category)) {
    push(tok.ko);
    push(tok.en);
  }
  return tags;
}

function trimText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * 언어 쌍 폴백 규칙(공통):
 * - ko: ko.trim() || en.trim() || fallback
 * - en: en.trim() || ko.trim() || fallback
 * 문자열 입력은 양쪽에 동일하게 적용한다 (스크래핑 제목 등 단일 값).
 */
export function resolveLocalizedPair(value, fallback = '') {
  const fallbackText = trimText(fallback);
  if (typeof value === 'string') {
    const text = value.trim() || fallbackText;
    return { ko: text, en: text };
  }
  const koRaw = trimText(value?.ko);
  const enRaw = trimText(value?.en);
  const resolved = koRaw || enRaw || fallbackText;
  return { ko: koRaw || resolved, en: enRaw || resolved };
}

/**
 * shortName도 동일한 ko/en 폴백을 쓰되, 양쪽이 모두 비어 있을 때만 이름에서 도출한다.
 */
export function resolveLocalizedShortName(value, namePair) {
  const pair = resolveLocalizedPair(value, '');
  return {
    ko: pair.ko || deriveShortName(namePair?.ko ?? ''),
    en: pair.en || deriveShortName(namePair?.en ?? ''),
  };
}

/**
 * 기존 서비스 객체에 뉴럴 허브용 필드를 채운다 (기존 필드는 모두 보존).
 * prev를 주면 이전 큐레이션 값(shortName/tags/색상/아이콘)을 우선한다.
 */
export function ensureNeuralFields(svc, prev) {
  if (!svc) return svc;
  const fallbackId = trimText(svc.id);
  const resolvedName = resolveLocalizedPair(svc.name, fallbackId);
  const categoryTokens =
    (Array.isArray(svc.categoryTokens) && svc.categoryTokens.length > 0
      ? svc.categoryTokens
      : Array.isArray(prev?.categoryTokens) && prev.categoryTokens.length > 0
        ? prev.categoryTokens
        : deriveCategoryTokens(svc.category));
  const tags =
    Array.isArray(svc.tags) && svc.tags.length > 0
      ? svc.tags
      : Array.isArray(prev?.tags) && prev.tags.length > 0
        ? prev.tags
        : deriveTags(svc);
  return {
    ...svc,
    name: resolvedName,
    category: svc.category && typeof svc.category === 'object'
      ? svc.category
      : { ko: String(svc.category ?? ''), en: String(svc.category ?? '') },
    description: svc.description && typeof svc.description === 'object'
      ? svc.description
      : { ko: String(svc.description ?? ''), en: String(svc.description ?? '') },
    shortName: resolveLocalizedShortName(svc.shortName ?? prev?.shortName, resolvedName),
    tags,
    categoryTokens,
    nodeColor: svc.nodeColor || prev?.nodeColor || DEFAULT_NODE_COLOR,
    platforms: svc.platforms ?? prev?.platforms ?? ['Web'],
    iconClass: svc.iconClass || prev?.iconClass || 'svc-icon--default',
    iconSvg: svc.iconSvg || prev?.iconSvg || '',
    iconUrl: svc.iconUrl || prev?.iconUrl || '',
  };
}

export function visibleServices(services, { categoryKey = 'all', query = '' } = {}) {
  const q = String(query ?? '').trim().toLowerCase();
  return services.filter((svc) => {
    if (categoryKey && categoryKey !== 'all') {
      // 대분류 칩(한국어 키)과 세부 토큰 en 키를 모두 허용한다
      if (categoryKey !== primaryTokenKoKey(svc) && !categoryTokenKeys(svc).includes(categoryKey)) return false;
    }
    if (q && !matchesQuery(svc, q)) return false;
    return true;
  });
}

export function matchesQuery(svc, rawQuery) {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  if (!q) return true;
  const haystacks = [
    svc.name?.ko, svc.name?.en,
    svc.category?.ko, svc.category?.en,
    svc.description?.ko, svc.description?.en,
    svc.shortName?.ko, svc.shortName?.en,
    svc.domain,
    ...(svc.tags ?? []),
    ...(svc.platforms ?? []),
  ];
  return haystacks.some((v) => String(v ?? '').toLowerCase().includes(q));
}

export const PRIMARY_CATEGORY_LIMIT = 6;

/**
 * 필터 칩용 대분류 토큰만 수집한다 (category 첫 토큰, 등장 순서 유지, en 키 기준 중복 제거).
 * 시냅스 계산용 세부 토큰(collectCategoryTokens/categoryTokenKeys)은 그대로 유지한다.
 */
export function collectPrimaryCategoryTokens(services) {
  const seen = new Map();
  for (const svc of services) {
    const tokens = Array.isArray(svc?.categoryTokens) && svc.categoryTokens.length > 0
      ? svc.categoryTokens
      : deriveCategoryTokens(svc?.category);
    const tok = tokens[0];
    if (!tok) continue;
    // 대분류는 한국어 표기를 정본으로 중복 제거한다 ("생활" 중복 방지, en 표기는 서비스마다 다를 수 있음)
    const key = String(tok.ko ?? '').trim().toLowerCase() || categoryTokenKey(tok);
    if (key && !seen.has(key)) seen.set(key, { key, ko: tok.ko, en: tok.en });
    if (seen.size >= PRIMARY_CATEGORY_LIMIT) break;
  }
  return [...seen.values()];
}

function primaryTokenKoKey(svc) {
  const tokens = Array.isArray(svc?.categoryTokens) && svc.categoryTokens.length > 0
    ? svc.categoryTokens
    : deriveCategoryTokens(svc?.category);
  return String(tokens[0]?.ko ?? '').trim().toLowerCase();
}

/** 필터 칩용 카테고리 토큰 목록 (등장 순서 유지, en 키 기준 중복 제거) */
export function collectCategoryTokens(services) {
  const seen = new Map();
  for (const svc of services) {
    const tokens = Array.isArray(svc.categoryTokens) && svc.categoryTokens.length > 0
      ? svc.categoryTokens
      : deriveCategoryTokens(svc.category);
    for (const tok of tokens) {
      const key = categoryTokenKey(tok);
      if (key && !seen.has(key)) seen.set(key, { key, ko: tok.ko, en: tok.en });
    }
  }
  return [...seen.values()];
}
