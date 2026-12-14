import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveShortName,
  deriveTags,
  ensureNeuralFields,
  collectCategoryTokens,
  collectPrimaryCategoryTokens,
  visibleServices,
} from '../src/scripts/neural-hub/adapter.js';
import { resolveServiceStatus } from '../src/scripts/service-status.js';

function curatedFour() {
  return [
    { id: 'derm', name: { ko: '진짜 피부과 찾기', en: 'Dermatology Finder' }, category: { ko: '생활 · 의료', en: 'Health · Local' }, description: { ko: '건강보험심사평가원 공공데이터 기반 피부과 전문의 의원 위치·지도 검색 서비스', en: 'Map search for dermatology clinics' }, domain: 'derm.yunyun.page', url: 'https://derm.yunyun.page', tags: ['의료', '지도', '공공데이터', 'pwa'], platforms: ['Web', 'PWA'] },
    { id: 'feedlog', name: { ko: 'FeedLog', en: 'FeedLog' }, category: { ko: '아카이브 · 콘텐츠', en: 'Archive · Content' }, description: { ko: '기술 노트와 업계 동향을 축적하는 퍼블릭 지식 아카이브', en: 'Public knowledge archive' }, domain: 'feedlog.yunyun.page', url: 'https://feedlog.yunyun.page', tags: ['콘텐츠', '아카이브', '기술노트', 'rss'], platforms: ['Web', 'RSS'] },
    { id: 'sunday', name: { ko: '일요일 요정', en: 'Sunday Fairy' }, category: { ko: '게임 · 알림', en: 'Gaming · Alerts' }, description: { ko: '이번 주 썬데이 메이플 이벤트 소식과 푸시 알림', en: 'Weekly Sunday Maple alerts' }, domain: 'sundaynotification.yunyun.page', url: 'https://sundaynotification.yunyun.page', tags: ['게임', '알림', '메이플', 'pwa'], platforms: ['Web', 'PWA'] },
    { id: 'ai', name: { ko: '지능 업데이트', en: 'AI Patch Tracker' }, category: { ko: 'AI · 트래커', en: 'AI · Tracker' }, description: { ko: '실시간 AI 공식 업데이트·패치노트 트래커', en: 'Real-time AI release tracker' }, domain: 'ai.yunyun.page', url: 'https://ai.yunyun.page', tags: ['ai', '트래커', '패치노트'], platforms: ['Web'] },
  ].map((s) => ensureNeuralFields(s));
}

describe('resolveServiceStatus', () => {
  test('상태별 톤 매핑', () => {
    assert.equal(resolveServiceStatus('live').tone, 'active');
    assert.equal(resolveServiceStatus('beta').tone, 'active');
    assert.equal(resolveServiceStatus('maintenance').tone, 'standby');
  });
});

describe('adapter: 폴백 도출', () => {
  test('deriveShortName은 단어 경계로 자르고 한글을 깨지 않는다', () => {
    assert.equal(deriveShortName('아주 긴 이름의 테스트 서비스입니다'), '아주 긴 이름의 테스트');
    assert.equal(deriveShortName('  FeedLog  '), 'FeedLog');
    assert.equal(deriveShortName(''), '');
  });

  test('deriveShortName은 구분자 앞 세그먼트를 우선하고 중간 절단을 하지 않는다', () => {
    assert.equal(deriveShortName('Tempus · Real-Time Sky & Weather'), 'Tempus');
    assert.equal(deriveShortName('Pulse · AI Releases & Signals'), 'Pulse');
    assert.equal(deriveShortName('멮패치핵심 · v1.2.421'), '멮패치핵심');
    assert.equal(deriveShortName('Tempus - 실시간 날씨'), 'Tempus');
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
      platforms: ['Web'],
    });
    assert.equal(svc.name.ko, 'English Only');
    assert.equal(svc.shortName.ko, 'Eng');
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
    assert.equal(visibleServices(services, { categoryKey: 'health', query: '' }).length, 1);
    assert.equal(visibleServices(services, { categoryKey: null, query: '메이플' }).length, 1);
    assert.equal(visibleServices(services, { categoryKey: null, query: 'feedlog' }).length, 1);
  });

  test('collectPrimaryCategoryTokens는 첫 토큰만 중복 제거해 최대 6개 반환한다', () => {
    const services = curatedFour();
    const primary = collectPrimaryCategoryTokens(services);
    assert.equal(primary.length, 4);
    assert.equal(primary[0].ko, '생활');
  });
});
