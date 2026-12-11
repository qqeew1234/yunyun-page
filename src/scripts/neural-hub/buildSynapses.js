// 서비스 메타데이터(tags/categoryTokens/선택적 embedding)로 시냅스 엣지를 자동 생성한다.
// 플랫폼/기술 태그(web/pwa/rss)는 유사도에서 제외하고 주제 연관성만으로 서비스 간 간선을 잇는다.
// 주제 간선이 없는 독립 서비스와 각 클러스터 대표는 중앙 코어(__core__)에 허브 간선으로 연결한다.
// 순수 함수 (단위 테스트 대상). embedding이 없으면 tag/category 경로를 사용한다.

import { categoryTokenKeys, deriveCategoryTokens } from './adapter.js';
import { CORE_NODE_ID } from './layoutEngine.js';

export { CORE_NODE_ID };

export const PLATFORM_TAGS = new Set(['web', 'pwa', 'rss']);

export function topicTags(tags = []) {
  return tags
    .map((t) => String(t).trim().toLowerCase())
    .filter((t) => t && !PLATFORM_TAGS.has(t));
}

export function jaccard(a = [], b = []) {
  const setA = new Set(a.map((t) => String(t).toLowerCase()));
  const setB = new Set(b.map((t) => String(t).toLowerCase()));
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  setA.forEach((v) => { if (setB.has(v)) inter++; });
  return inter / (setA.size + setB.size - inter);
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? Math.max(0, dot / (Math.sqrt(na) * Math.sqrt(nb))) : 0;
}

function categoryScore(a, b) {
  const keysA = categoryTokenKeys(a);
  const keysB = new Set(categoryTokenKeys(b));
  if (keysA.some((k) => keysB.has(k))) return 1;
  // 한국어 대분류 표기가 겹치면 같은 주제로 본다 (en 표기가 서비스마다 다른 경우 대응)
  const tokensOf = (svc) => deriveCategoryTokens(
    Array.isArray(svc?.categoryTokens) && svc.categoryTokens.length > 0 ? svc.categoryTokens : svc?.category,
  );
  const koB = new Set(tokensOf(b).map((t) => String(t.ko ?? '').trim().toLowerCase()));
  if (tokensOf(a).some((t) => koB.has(String(t.ko ?? '').trim().toLowerCase()))) return 1;
  // categoryTokens가 없는 레퍼런스 형태({category: 'ai'}) 호환
  const rawA = typeof a.category === 'string' ? a.category : '';
  const rawB = typeof b.category === 'string' ? b.category : '';
  return rawA && rawA === rawB ? 1 : 0;
}

export const DEFAULT_SYNAPSE_OPTS = { minThreshold: 0.22, maxDegree: 3 };

export function buildSynapses(services, opts = DEFAULT_SYNAPSE_OPTS) {
  const { minThreshold, maxDegree } = { ...DEFAULT_SYNAPSE_OPTS, ...opts };
  const pairMap = new Map();
  const degree = new Map();
  const candidates = [];

  for (let i = 0; i < services.length; i++) {
    for (let j = i + 1; j < services.length; j++) {
      const a = services[i];
      const b = services[j];
      if (!a?.id || !b?.id || a.id === b.id) continue;
      const embScore = cosine(a.embedding, b.embedding);
      const tagScore = jaccard(topicTags(a.tags ?? []), topicTags(b.tags ?? []));
      const catScore = categoryScore(a, b);
      const hasEmb = Boolean(a.embedding && b.embedding);
      const weight = hasEmb
        ? embScore * 0.55 + tagScore * 0.30 + catScore * 0.15
        : tagScore * 0.70 + catScore * 0.30;
      const reason = hasEmb && embScore >= tagScore
        ? 'embedding'
        : (tagScore > 0 ? 'tag' : 'category');
      candidates.push({ source: a.id, target: b.id, weight, reason });
    }
  }

  // 결정적 정렬: weight 내림차순, 동점 시 id 쌍 오름차순
  candidates.sort((x, y) => {
    if (y.weight !== x.weight) return y.weight - x.weight;
    const kx = `${x.source}::${x.target}`;
    const ky = `${y.source}::${y.target}`;
    return kx < ky ? -1 : kx > ky ? 1 : 0;
  });

  const keyOf = (e) => [e.source, e.target].sort().join('::');
  const addEdge = (edge) => {
    pairMap.set(keyOf(edge), edge);
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  };

  for (const edge of candidates) {
    if (edge.weight < minThreshold) break;
    if ((degree.get(edge.source) ?? 0) >= maxDegree) continue;
    if ((degree.get(edge.target) ?? 0) >= maxDegree) continue;
    if (pairMap.has(keyOf(edge))) continue;
    addEdge(edge);
  }

  // 중앙 코어 허브 간선: 억지 서비스 간 연결 대신, 독립 서비스는 코어에 직결하고
  // 연결된 컴포넌트마다 대표 노드 1개를 은은하게 연결해 코어가 전체 중심처럼 보이게 한다.
  const adjacency = new Map(
    services.filter((s) => s?.id).map((s) => [s.id, []]),
  );
  for (const e of pairMap.values()) {
    adjacency.get(e.source)?.push(e);
    adjacency.get(e.target)?.push(e);
  }
  const visited = new Set();
  for (const svc of services) {
    if (!svc?.id || visited.has(svc.id)) continue;
    const component = [];
    const queue = [svc.id];
    visited.add(svc.id);
    while (queue.length > 0) {
      const id = queue.pop();
      component.push(id);
      for (const e of adjacency.get(id) ?? []) {
        const other = e.source === id ? e.target : e.source;
        if (!visited.has(other)) {
          visited.add(other);
          queue.push(other);
        }
      }
    }
    const scored = component
      .map((id) => ({
        id,
        deg: (adjacency.get(id) ?? []).length,
        sum: (adjacency.get(id) ?? []).reduce((acc, e) => acc + e.weight, 0),
      }))
      .sort((x, y) => y.deg - x.deg || y.sum - x.sum || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const rep = scored[0]?.id;
    if (!rep) continue;
    const coreEdge = {
      source: rep,
      target: CORE_NODE_ID,
      weight: component.length === 1 ? 0.22 : 0.16,
      reason: 'core',
    };
    if (!pairMap.has(keyOf(coreEdge))) addEdge(coreEdge);
  }

  return [...pairMap.values()];
}

export function neighborsOf(edges, serviceId) {
  const out = [];
  for (const e of edges) {
    if (e.source === CORE_NODE_ID || e.target === CORE_NODE_ID) continue;
    if (e.source === serviceId) out.push({ id: e.target, weight: e.weight, reason: e.reason });
    else if (e.target === serviceId) out.push({ id: e.source, weight: e.weight, reason: e.reason });
  }
  out.sort((a, b) => b.weight - a.weight);
  return out;
}
