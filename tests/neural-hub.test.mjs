import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveShortName,
  deriveTags,
  ensureNeuralFields,
  collectCategoryTokens,
  collectPrimaryCategoryTokens,
  matchesQuery,
  visibleServices,
} from '../src/scripts/neural-hub/adapter.js';
import { buildSynapses, CORE_NODE_ID, cosine, jaccard, neighborsOf, topicTags } from '../src/scripts/neural-hub/buildSynapses.js';
import { NeuralLayoutEngine, DEFAULT_PHYSICS, CORE_POINT } from '../src/scripts/neural-hub/layoutEngine.js';
import {
  PulseEngine,
  createPulse,
  evalQuadraticBezier,
  getCurveControlPoint,
  pulseSpeedPerSec,
} from '../src/scripts/neural-hub/pulseEngine.js';
import { renderInspectorHTML } from '../src/scripts/neural-hub/inspector.js';

// 현재 운영 4개 서비스 (projects.generated.json 기준, SERVICE_META 큐레이션 적용본)
function curatedFour() {
  return [
    { id: 'derm', name: { ko: '진짜 피부과 찾기', en: 'Dermatology Finder' }, category: { ko: '생활 · 의료', en: 'Health · Local' }, description: { ko: '건강보험심사평가원 공공데이터 기반 피부과 전문의 의원 위치·지도 검색 서비스', en: 'Map search for dermatology clinics' }, domain: 'derm.yunyun.page', url: 'https://derm.yunyun.page', tags: ['의료', '지도', '공공데이터', 'pwa'], platforms: ['Web', 'PWA'], nodeColor: '#f97316' },
    { id: 'feedlog', name: { ko: 'FeedLog', en: 'FeedLog' }, category: { ko: '아카이브 · 콘텐츠', en: 'Archive · Content' }, description: { ko: '기술 노트와 업계 동향을 축적하는 퍼블릭 지식 아카이브', en: 'Public knowledge archive' }, domain: 'feedlog.yunyun.page', url: 'https://feedlog.yunyun.page', tags: ['콘텐츠', '아카이브', '기술노트', 'rss'], platforms: ['Web', 'RSS'], nodeColor: '#d97706' },
    { id: 'sunday', name: { ko: '일요일 요정', en: 'Sunday Fairy' }, category: { ko: '게임 · 알림', en: 'Gaming · Alerts' }, description: { ko: '이번 주 썬데이 메이플 이벤트 소식과 푸시 알림', en: 'Weekly Sunday Maple alerts' }, domain: 'sundaynotification.yunyun.page', url: 'https://sundaynotification.yunyun.page', tags: ['게임', '알림', '메이플', 'pwa'], platforms: ['Web', 'PWA'], nodeColor: '#f59e0b' },
    { id: 'ai', name: { ko: '지능 업데이트', en: 'AI Patch Tracker' }, category: { ko: 'AI · 트래커', en: 'AI · Tracker' }, description: { ko: '실시간 AI 공식 업데이트·패치노트 트래커', en: 'Real-time AI release tracker' }, domain: 'ai.yunyun.page', url: 'https://ai.yunyun.page', tags: ['ai', '트래커', '패치노트'], platforms: ['Web'], nodeColor: '#334155' },
  ].map((s) => ensureNeuralFields(s));
}

// 운영 환경처럼 미등록 서비스가 섞인 n개 시나리오 (태그/짧은이름 없음 → 폴백)
function syntheticServices(n) {
  const cats = [
    { ko: '생활 · 의료', en: 'Health · Local' },
    { ko: '콘텐츠 · 아카이브', en: 'Content · Archive' },
    { ko: '게임 · 알림', en: 'Gaming · Alerts' },
    { ko: 'AI · 트래커', en: 'AI · Tracker' },
    { ko: '웹 서비스', en: 'Web Service' },
  ];
  return Array.from({ length: n }, (_, i) => ({
    id: `svc${i + 1}`,
    name: { ko: `아주 긴 이름의 테스트 서비스 ${i + 1}번입니다`, en: `Very Long Named Test Service Number ${i + 1}` },
    category: cats[i % cats.length],
    description: { ko: `설명 ${i + 1}`, en: `Description ${i + 1}` },
    domain: `svc${i + 1}.yunyun.page`,
    url: `https://svc${i + 1}.yunyun.page`,
    platforms: i % 3 === 0 ? ['Web', 'PWA'] : ['Web'],
    statusTone: 'active',
  })).map((s) => ensureNeuralFields(s));
}

function degreeMap(edges, services) {
  const deg = new Map(services.map((s) => [s.id, 0]));
  for (const e of edges) {
    deg.set(e.source, (deg.get(e.source) ?? 0) + 1);
    deg.set(e.target, (deg.get(e.target) ?? 0) + 1);
  }
  return deg;
}

describe('adapter: 폴백 도출', () => {
  test('deriveShortName은 단어 경계로 자르고 한글을 깨지 않는다', () => {
    assert.equal(deriveShortName('아주 긴 이름의 테스트 서비스입니다'), '아주 긴 이름의 테스트');
    assert.equal(deriveShortName('  FeedLog  '), 'FeedLog');
    assert.equal(deriveShortName(''), '');
  });

  test('deriveShortName은 구분자 앞 세그먼트를 우선하고 중간 절단을 하지 않는다', () => {
    // '·' 앞 브랜드명 우선 (부제/버전 제거)
    assert.equal(deriveShortName('Tempus · Real-Time Sky & Weather'), 'Tempus');
    assert.equal(deriveShortName('Pulse · AI Releases & Signals'), 'Pulse');
    assert.equal(deriveShortName('멮패치핵심 · v1.2.421'), '멮패치핵심');
    assert.equal(deriveShortName('Tempus - 실시간 날씨'), 'Tempus');
    // 단어 경계: 통째로 유지되거나 단어 단위로 끊긴다 (HonestFrui 같은 깨짐 없음)
    assert.equal(deriveShortName('HonestFruit · 정직한 과일'), 'HonestFruit');
    assert.equal(deriveShortName('Value Prism'), 'Value Prism');
    assert.equal(deriveShortName('검증된 저비용 AI 허브 · 가성비 모델 디렉토리'), '검증된 저비용 AI');
    assert.equal(deriveShortName('Real-Time Sky'), 'Real-Time');
  });

  test('미등록 서비스 태그는 category 토큰만으로 도출되고 플랫폼은 제외된다', () => {
    const svc = ensureNeuralFields({
      id: 'newsvc',
      name: { ko: '새로운 서비스', en: 'New Service' },
      category: { ko: '게임 · 알림', en: 'Gaming · Alerts' },
      platforms: ['Web', 'PWA'],
    });
    assert.ok(!svc.tags.includes('pwa'));
    assert.ok(!svc.tags.includes('web'));
    assert.ok(svc.tags.includes('게임'));
    assert.ok(svc.tags.length >= 3);
    assert.ok(svc.categoryTokens.length === 2);
    assert.equal(svc.categoryTokens[0].en, 'Gaming');
    assert.ok(svc.nodeColor.startsWith('#'));
  });

  test('ko가 비어 있으면 한국어 모드에서도 영문명을 폴백한다', () => {
    const svc = ensureNeuralFields({
      id: 'englishonly',
      name: { ko: '', en: 'English Only' },
      shortName: { ko: '', en: 'Eng' },
      category: { ko: '웹', en: 'Web' },
      description: { ko: '설명', en: 'desc' },
      domain: 'englishonly.yunyun.page',
      url: 'https://englishonly.yunyun.page',
      platforms: ['Web'],
      tags: ['웹'],
      status: { ko: '관측 중', en: 'Live' },
      statusTone: 'active',
    });
    assert.equal(svc.name.ko, 'English Only');
    assert.equal(svc.shortName.ko, 'Eng');
    assert.ok(renderInspectorHTML(svc, 'ko', { emptyHint: '선택하세요' }).includes('English Only'));
    assert.ok(renderInspectorHTML(svc, 'en', { emptyHint: 'Select' }).includes('English Only'));
  });

  test('ko가 생략돼도 영문명으로 폴백하고 en도 동일 규칙을 쓴다', () => {
    const onlyEn = ensureNeuralFields({
      id: 'onlyen',
      name: { en: 'Only English' },
      category: { ko: '웹', en: 'Web' },
      platforms: ['Web'],
    });
    assert.equal(onlyEn.name.ko, 'Only English');
    assert.equal(onlyEn.name.en, 'Only English');
    const onlyKo = ensureNeuralFields({
      id: 'onlyko',
      name: { ko: '한국어만' },
      category: { ko: '웹', en: 'Web' },
      platforms: ['Web'],
    });
    assert.equal(onlyKo.name.ko, '한국어만');
    assert.equal(onlyKo.name.en, '한국어만');
  });

  test('이름이 모두 비면 id로 폴백한다', () => {
    const svc = ensureNeuralFields({
      id: 'fallbackid',
      name: { ko: ' ', en: '' },
      category: { ko: '웹', en: 'Web' },
      platforms: ['Web'],
    });
    assert.equal(svc.name.ko, 'fallbackid');
    assert.equal(svc.name.en, 'fallbackid');
    assert.equal(svc.shortName.ko, 'fallbackid');
  });

  test('shortName이 양쪽 모두 비면 이름에서 도출한다', () => {
    const svc = ensureNeuralFields({
      id: 'derive',
      name: { ko: '아주 긴 한국어 서비스 이름입니다', en: 'Very Long English Service Name' },
      shortName: { ko: '', en: '' },
      category: { ko: '웹', en: 'Web' },
      platforms: ['Web'],
    });
    assert.equal(svc.shortName.ko, '아주 긴 한국어 서비스');
    assert.equal(svc.shortName.en, 'Very Long');
  });

  test('deriveTags는 중복을 제거한다', () => {
    const tags = deriveTags({ category: { ko: '웹 서비스', en: 'Web Service' }, platforms: ['Web'] });
    assert.equal(new Set(tags).size, tags.length);
  });

  test('collectCategoryTokens와 visibleServices 필터가 동작한다', () => {
    const services = curatedFour();
    const tokens = collectCategoryTokens(services);
    assert.ok(tokens.some((t) => t.key === 'health'));
    assert.ok(tokens.some((t) => t.key === 'ai'));
    assert.equal(visibleServices(services, { categoryKey: 'gaming' }).length, 1);
    assert.equal(visibleServices(services, { query: '피부과' }).length, 1);
    assert.equal(visibleServices(services, { query: 'pwa' }).length, 2);
    assert.ok(matchesQuery(services[0], 'derm.yunyun'));
  });

  test('collectPrimaryCategoryTokens는 첫 토큰만 중복 제거해 최대 6개 반환한다', () => {
    const mk = (id, ko, en) => ensureNeuralFields({
      id,
      name: { ko: id, en: id },
      category: { ko, en },
      description: { ko: '', en: '' },
      platforms: ['Web'],
    });
    const services = [
      mk('a', '생활 · 의료', 'Health · Local'),
      mk('b', '생활 · 날씨', 'Lifestyle · Weather'),
      mk('c', '게임 · 알림', 'Gaming · Alerts'),
      mk('d', 'AI · 트래커', 'AI · Tracker'),
      mk('e', '금융 · 투자', 'Finance · Investing'),
      mk('f', 'IT · 스펙비교', 'Tech · Specs'),
      mk('g', '아카이브 · 콘텐츠', 'Archive · Content'),
      mk('h', '쇼핑 · 특가', 'Shopping · Deals'),
    ];
    const primaries = collectPrimaryCategoryTokens(services);
    assert.deepEqual(primaries.map((t) => t.ko), ['생활', '게임', 'AI', '금융', 'IT', '아카이브']);
    assert.equal(primaries.length, 6);
    // 세부 토큰은 수집하지 않는다 (시냅스 계산용 collectCategoryTokens와 별개)
    assert.ok(!primaries.some((t) => t.ko === '의료'));
    assert.ok(!primaries.some((t) => t.ko === '날씨'));
    // 대분류 필터(한국어 키)는 en 표기가 달라도 '생활' 두 서비스를 모두 매칭한다
    assert.equal(visibleServices(services, { categoryKey: '생활' }).length, 2);
    assert.equal(visibleServices(services, { categoryKey: primaries[0].key }).length, 2);
  });
});

describe('inspector', () => {
  test('연결 섹션과 메타 줄 없이 핵심 정보만 렌더링하고 주제 태그 최대 3개만 표시한다', () => {
    const svc = ensureNeuralFields({
      id: 'derm',
      name: { ko: '진짜 피부과 찾기', en: 'Derm Finder' },
      category: { ko: '생활 · 의료', en: 'Health · Local' },
      description: { ko: '설명', en: 'desc' },
      domain: 'derm.yunyun.page',
      url: 'https://derm.yunyun.page',
      platforms: ['Web', 'PWA'],
      tags: ['의료', 'pwa', '지도', 'web', '공공데이터', '추가태그'],
      status: { ko: '관측 중', en: 'Observing' },
      statusTone: 'active',
      iconClass: 'svc-icon--derm',
      iconSvg: '<svg></svg>',
      iconUrl: 'https://derm.yunyun.page/app-icon.png',
    });
    const html = renderInspectorHTML(svc, 'ko', { emptyHint: '선택하세요' });
    assert.ok(html.includes('진짜 피부과 찾기'));
    assert.ok(html.includes('#의료'));
    assert.ok(html.includes('#지도'));
    assert.ok(html.includes('#공공데이터'));
    assert.ok(!html.includes('#pwa'));
    assert.ok(!html.includes('#web'));
    assert.ok(!html.includes('#추가태그'));
    assert.ok(!html.includes('연결된 서비스'));
    assert.ok(!html.includes('data-neighbor-select'));
    assert.ok(!html.includes('derm.yunyun.page ·'));
    assert.ok(!html.includes('svc-open-btn'));
    assert.ok(!html.includes('data-service-link'));
    assert.ok(!html.includes('열기'));
    assert.ok(!html.includes('<a '));
    assert.ok(html.includes('data-svc-icon-img'));
    assert.ok(html.includes('https://derm.yunyun.page/app-icon.png'));
    assert.ok(html.includes('data-svc-icon-fallback'));
    assert.ok(html.includes('<svg></svg>'));
  });

  test('서비스가 없으면 빈 안내를 렌더링한다', () => {
    const html = renderInspectorHTML(null, 'ko', { emptyHint: '선택하세요' });
    assert.ok(html.includes('선택하세요'));
  });
});

describe('buildSynapses', () => {
  test('jaccard/cosine 기본값', () => {
    assert.equal(jaccard(['a', 'b'], ['b', 'c']), 1 / 3);
    assert.equal(jaccard([], ['a']), 0);
    assert.ok(Math.abs(cosine([1, 0], [1, 0]) - 1) < 1e-9);
    assert.equal(cosine(undefined, [1]), 0);
    assert.equal(cosine([1], [1, 2]), 0);
  });

  test('n=4: 주제가 겹치지 않으면 서비스 간선 없이 코어에 직결되고 중복 간선이 없다', () => {
    const services = curatedFour();
    const edges = buildSynapses(services);
    const deg = degreeMap(edges, services);
    for (const svc of services) assert.ok(deg.get(svc.id) >= 1, `${svc.id} 고립`);
    // derm↔sunday는 플랫폼(pwa)만 공유하므로 서비스 간 간선이 생기지 않는다
    const serviceEdges = edges.filter((e) => e.source !== CORE_NODE_ID && e.target !== CORE_NODE_ID);
    assert.equal(serviceEdges.length, 0);
    assert.equal(edges.filter((e) => e.reason === 'core').length, services.length);
    for (const e of edges) assert.notEqual(e.source, e.target);
    const keys = edges.map((e) => [e.source, e.target].sort().join('::'));
    assert.equal(new Set(keys).size, keys.length);
    assert.ok(edges.every((e) => e.weight >= 0 && e.weight <= 1));
  });

  test('n=12~15 (미등록 폴백 포함): degree 상한 준수, 고립 없음', () => {
    for (const n of [12, 15]) {
      const services = syntheticServices(n);
      for (const s of services) {
        assert.ok(s.tags.length > 0, `${s.id} tags 비어있음`);
        assert.ok(Array.from(s.shortName.ko).length <= 12);
      }
      const edges = buildSynapses(services);
      const svcDeg = new Map(services.map((s) => [s.id, 0]));
      const totalDeg = degreeMap(edges, services);
      for (const e of edges) {
        if (e.source === CORE_NODE_ID || e.target === CORE_NODE_ID) continue;
        svcDeg.set(e.source, svcDeg.get(e.source) + 1);
        svcDeg.set(e.target, svcDeg.get(e.target) + 1);
      }
      for (const svc of services) {
        assert.ok(totalDeg.get(svc.id) >= 1, `n=${n} ${svc.id} 고립 (코어 포함)`);
        assert.ok(svcDeg.get(svc.id) <= 3, `n=${n} ${svc.id} service-degree=${svcDeg.get(svc.id)}`);
      }
    }
  });

  test('embedding이 있으면 embedding reason이 붙을 수 있다', () => {
    const services = [
      { id: 'a', tags: [], categoryTokens: [{ ko: 'x', en: 'x' }], embedding: [1, 0] },
      { id: 'b', tags: [], categoryTokens: [{ ko: 'y', en: 'y' }], embedding: [1, 0] },
      { id: 'c', tags: [], categoryTokens: [{ ko: 'z', en: 'z' }], embedding: [0, 1] },
    ].map((s) => ensureNeuralFields({ name: { ko: s.id, en: s.id }, description: { ko: '', en: '' }, ...s }));
    const edges = buildSynapses(services);
    const ab = edges.find((e) => [e.source, e.target].sort().join('::') === 'a::b');
    assert.ok(ab);
    assert.equal(ab.reason, 'embedding');
  });

  test('플랫폼 태그(web/pwa/rss)는 유사도에서 제외된다', () => {
    assert.deepEqual(topicTags(['의료', 'PWA', 'web', 'RSS']), ['의료']);
    const mk = (id, tags, catKo, catEn) => ensureNeuralFields({
      id,
      name: { ko: id, en: id },
      category: { ko: catKo, en: catEn },
      description: { ko: '', en: '' },
      platforms: ['Web', 'PWA'],
      tags,
    });
    const services = [
      mk('dermLike', ['의료', '지도', 'pwa'], '생활 · 의료', 'Health · Local'),
      mk('sundayLike', ['게임', '알림', 'pwa'], '게임 · 알림', 'Gaming · Alerts'),
    ];
    const edges = buildSynapses(services);
    // pwa 공유만으로는 연결하지 않고, 둘 다 코어에 직결된다
    assert.equal(edges.some((e) => e.source === 'dermLike' && e.target === 'sundayLike'), false);
    assert.equal(edges.filter((e) => e.reason === 'core').length, 2);
    assert.deepEqual(neighborsOf(edges, 'dermLike'), []);
  });

  test('주제 클러스터 대표는 코어에 연결되고 나머지는 서비스 간선만 갖는다', () => {
    const mk = (id, tags, catKo, catEn) => ensureNeuralFields({
      id,
      name: { ko: id, en: id },
      category: { ko: catKo, en: catEn },
      description: { ko: '', en: '' },
      platforms: ['Web'],
      tags,
    });
    const services = [
      mk('dermLike', ['의료', '지도'], '생활 · 의료', 'Health · Local'),
      mk('tempusLike', ['날씨', '하늘'], '생활 · 날씨', 'Lifestyle · Weather'),
      mk('lonely', ['금융'], '금융 · 투자', 'Finance · Investing'),
    ];
    const edges = buildSynapses(services);
    const svcEdges = edges.filter((e) => e.reason !== 'core');
    assert.deepEqual(svcEdges.map((e) => [e.source, e.target].sort().join('-')), ['dermLike-tempusLike']);
    const coreEdges = edges.filter((e) => e.reason === 'core');
    // 클러스터 대표 1개 + 고립 1개
    assert.equal(coreEdges.length, 2);
    assert.ok(coreEdges.some((e) => e.source === 'lonely' && e.target === CORE_NODE_ID));
    assert.equal(coreEdges.filter((e) => e.source === 'dermLike' || e.source === 'tempusLike').length, 1);
    // neighborsOf는 코어를 제외하고 실제 연관만 반환한다
    assert.deepEqual(neighborsOf(edges, 'dermLike').map((n) => n.id), ['tempusLike']);
    assert.deepEqual(neighborsOf(edges, 'lonely'), []);
  });

  test('neighborsOf는 weight 내림차순으로 이웃을 반환한다', () => {
    const edges = [
      { source: 'a', target: 'b', weight: 0.3, reason: 'tag' },
      { source: 'a', target: 'c', weight: 0.9, reason: 'tag' },
    ];
    assert.deepEqual(neighborsOf(edges, 'a').map((n) => n.id), ['c', 'b']);
  });
});

describe('layoutEngine', () => {
  test('preSettle 후 모든 노드가 bounds 안에 있고 유한하다', () => {
    for (const n of [4, 15]) {
      const services = n === 4 ? curatedFour() : syntheticServices(n);
      const edges = buildSynapses(services);
      const engine = new NeuralLayoutEngine(services, edges, DEFAULT_PHYSICS, 1.7);
      engine.preSettle(120);
      const { minX, maxX, minY, maxY } = DEFAULT_PHYSICS.bounds;
      for (const node of engine.nodes) {
        assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y));
        assert.ok(node.x >= minX && node.x <= maxX, `x=${node.x}`);
        assert.ok(node.y >= minY && node.y <= maxY, `y=${node.y}`);
      }
    }
  });

  test('alpha가 냉각되고 reheat로 다시 올라간다', () => {
    const services = syntheticServices(6);
    const engine = new NeuralLayoutEngine(services, buildSynapses(services));
    engine.alpha = 1;
    for (let i = 0; i < 200; i++) engine.stepFixed(-1);
    assert.ok(engine.alpha < DEFAULT_PHYSICS.alphaMin);
    engine.reheat(0.8);
    assert.ok(engine.alpha >= 0.8);
  });

  test('드래그 중인 노드는 고정 스텝에서 움직이지 않는다', () => {
    const services = syntheticServices(4);
    const engine = new NeuralLayoutEngine(services, buildSynapses(services));
    const before = { ...engine.nodes[0] };
    engine.stepFixed(0);
    assert.equal(engine.nodes[0].x, before.x);
    assert.equal(engine.nodes[0].y, before.y);
  });

  test('dt 누적 스텝은 프레임레이트와 무관하게 근사하게 수렴한다', () => {
    const services = syntheticServices(8);
    const run = (steps, dt) => {
      const engine = new NeuralLayoutEngine(services, buildSynapses(services), DEFAULT_PHYSICS, 1.7);
      for (let i = 0; i < steps; i++) engine.stepNeural(dt, -1);
      return engine.nodes.map((n) => [n.x, n.y]);
    };
    const at60 = run(180, 1 / 60);
    const at120 = run(360, 1 / 120);
    let maxDiff = 0;
    at60.forEach((p, i) => {
      maxDiff = Math.max(maxDiff, Math.abs(p[0] - at120[i][0]), Math.abs(p[1] - at120[i][1]));
    });
    assert.ok(maxDiff < 0.02, `maxDiff=${maxDiff}`);
  });

  test('픽셀 분리 후 라벨 사각형이 서로 겹치지 않는다 (n=15)', () => {
    const services = syntheticServices(15);
    const engine = new NeuralLayoutEngine(services, buildSynapses(services), DEFAULT_PHYSICS, 1.75);
    engine.preSettle(120);
    const W = 900, H = 540;
    const rects = services.map(() => ({ w: 92, h: 34 }));
    engine.applyPixelSeparation(rects, W, H, {
      obstacleRect: { x: CORE_POINT.x, y: CORE_POINT.y, w: 88, h: 88 },
    });
    for (let i = 0; i < engine.nodes.length; i++) {
      for (let j = i + 1; j < engine.nodes.length; j++) {
        const a = engine.nodes[i], b = engine.nodes[j];
        const ox = (rects[i].w + rects[j].w) / 2 - Math.abs(a.x * W - b.x * W);
        const oy = (rects[i].h + rects[j].h) / 2 - Math.abs(a.y * H - b.y * H);
        assert.ok(ox <= 0.01 || oy <= 0.01, `겹침 ${i}-${j}: ox=${ox.toFixed(1)} oy=${oy.toFixed(1)}`);
      }
      // 코어 회피
      const a = engine.nodes[i];
      const ox = (rects[i].w + 88) / 2 - Math.abs(a.x * W - CORE_POINT.x * W);
      const oy = (rects[i].h + 88) / 2 - Math.abs(a.y * H - CORE_POINT.y * H);
      assert.ok(ox <= 0.01 || oy <= 0.01, `코어 겹침 ${i}`);
    }
  });

  test('은하 나선: n=15에서도 반경이 정규화 범위 안에 든다', () => {
    const services = syntheticServices(15);
    const engine = new NeuralLayoutEngine(services, buildSynapses(services), DEFAULT_PHYSICS, 1.75);
    for (let step = 0; step < 600; step++) engine.stepGalaxy(1 / 60, step / 60, -1);
    for (const node of engine.nodes) {
      const scaledR = Math.hypot((node.x - CORE_POINT.x) / 1.24, (node.y - CORE_POINT.y) / 0.82);
      assert.ok(scaledR <= 0.315, `${node.id} scaledR=${scaledR}`);
      assert.ok(node.x >= 0 && node.x <= 1 && node.y >= 0 && node.y <= 1);
    }
    // galaxyTarget 자체도 상한을 지킨다
    for (const node of engine.nodes) {
      assert.ok(engine.galaxyTarget(node, 3.7).radius <= 0.3001);
    }
  });
});

describe('pulseEngine', () => {
  test('베지어 양 끝점과 제어점 계산', () => {
    const cp = getCurveControlPoint(0, 0, 100, 0);
    assert.deepEqual(cp, { cx: 50, cy: 8 });
    assert.deepEqual(evalQuadraticBezier(0, 0, cp.cx, cp.cy, 100, 0, 0), { x: 0, y: 0 });
    assert.deepEqual(evalQuadraticBezier(0, 0, cp.cx, cp.cy, 100, 0, 1), { x: 100, y: 0 });
    const mid = evalQuadraticBezier(0, 0, cp.cx, cp.cy, 100, 0, 0.5);
    assert.ok(Math.abs(mid.x - 50) < 1e-9 && Math.abs(mid.y - 4) < 1e-9);
  });

  test('펄스 풀: 상한을 지키고 만료되며 비활성 시 비운다', () => {
    const services = syntheticServices(10);
    const edges = buildSynapses(services);
    const engine = new PulseEngine({ maxActive: 4, rng: () => 0.42 });
    engine.update(1 / 60, edges, true);
    assert.ok(engine.pulses.length > 0 && engine.pulses.length <= 4);
    for (let i = 0; i < 60 * 3; i++) engine.update(1 / 60, edges, true);
    assert.ok(engine.pulses.length <= 4);
    assert.ok(engine.pulses.every((p) => p.t >= 0 && p.t < 1));
    engine.update(1 / 60, edges, false);
    assert.equal(engine.pulses.length, 0);
  });

  test('fireAll은 모든 간선에 펄스를 발화하고 시간차를 둔다', () => {
    const engine = new PulseEngine({ rng: () => 0.42 });
    const edges = [
      { source: 'a', target: 'b', weight: 0.8 },
      { source: 'b', target: 'c', weight: 0.4 },
    ];
    engine.fireAll(edges);
    assert.equal(engine.pulses.length, 2);
    assert.ok(engine.pulses[0].t <= 0);
    assert.ok(engine.pulses[1].t < engine.pulses[0].t);
    engine.update(0.5, edges, true);
    assert.ok(engine.pulses.every((p) => p.t > -0.01));
  });

  test('createPulse 속도는 weight에 비례한다', () => {
    const fast = createPulse({ source: 'a', target: 'b', weight: 1 }, () => 0.1);
    const slow = createPulse({ source: 'a', target: 'b', weight: 0 }, () => 0.1);
    assert.ok(fast.speed > slow.speed);
    assert.ok(Math.abs(pulseSpeedPerSec(0.5) - (0.010 + 0.007) * 60) < 1e-9);
  });
});
