import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const services = [
  {
    id: 'derm',
    name: { ko: '진짜 피부과 찾기', en: 'Dermatology Finder' },
    category: { ko: '생활 · 의료', en: 'Health · Local' },
    description: { ko: '피부과 의원 위치·지도 검색', en: 'Map search for dermatology clinics' },
    tags: ['의료', '지도'],
    platforms: ['Web', 'PWA'],
    status: 'live',
  },
  {
    id: 'feedlog',
    name: { ko: '피드로그', en: 'FeedLog' },
    category: { ko: '아카이브 · 콘텐츠', en: 'Archive · Content' },
    description: { ko: '기술 노트 아카이브', en: 'Public knowledge archive' },
    tags: ['콘텐츠', '아카이브'],
    platforms: ['Web', 'RSS'],
    status: 'live',
  },
  {
    id: 'sunday',
    name: { ko: '일요일 요정', en: 'Sunday Fairy' },
    category: { ko: '게임 · 알림', en: 'Gaming · Alerts' },
    description: { ko: '썬데이 메이플 이벤트 알림', en: 'Weekly Sunday Maple alerts' },
    tags: ['게임', '메이플'],
    platforms: ['Web', 'PWA'],
    status: 'live',
  },
  {
    id: 'ai',
    name: { ko: '지능 업데이트', en: 'AI Patch Tracker' },
    category: { ko: 'AI · 트래커', en: 'AI · Tracker' },
    description: { ko: 'AI 공식 업데이트 트래커', en: 'AI release tracker' },
    tags: ['ai', '패치노트'],
    platforms: ['Web'],
    status: 'live',
  },
];

const biz = {
  companyName: '윤윤',
  englishName: 'YunYun',
  registrationNumber: '612-15-18331',
  email: 'contact@yunyun.page',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedLabel: '2026. 01. 01. 09:00',
  year: 2026,
};

const payload = {
  schemaVersion: 1,
  hub: { name: '윤윤', url: 'https://yunyun.page' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  source: 'cloudflare-dns',
  projects: services.map((svc, index) => ({
    id: svc.id,
    name: svc.name,
    description: svc.description.ko,
    url: `https://${svc.id}.yunyun.page`,
    hostname: `${svc.id}.yunyun.page`,
    category: svc.category.ko,
    categoryEn: svc.category.en,
    descriptionEn: svc.description.en,
    platforms: svc.platforms,
    status: svc.status,
    icon: `https://${svc.id}.yunyun.page/favicon.svg`,
    tags: svc.tags,
    order: index + 1,
  })),
};

const fixture = `<!doctype html><html lang="ko"><head>
  <meta name="color-scheme" content="light dark" />
  <meta name="theme-color" content="#f9fafb" />
  </head><body class="editorial-hub">
  <a href="#main-content">본문 바로가기</a>
  <header class="ed-header">
    <span id="ed-brand-title">윤윤</span>
    <button id="ed-sync-btn" data-action="refresh-services" data-syncing="false"><span id="ed-sync-count"></span><span id="ed-sync-time"></span></button>
    <div id="ed-lang-group"><button data-action="set-lang" data-lang="ko" aria-pressed="true">한글</button><button data-action="set-lang" data-lang="en" aria-pressed="false">EN</button></div>
    <button id="ed-theme-btn" data-action="toggle-theme"></button>
  </header>
  <main id="main-content" tabindex="-1">
    <section class="ed-directory-section">
      <h1 id="ed-hero-title"></h1>
      <p id="ed-hero-desc"></p>
      <div class="ed-controls">
        <div id="ed-category-chips" role="group"></div>
        <input id="ed-search-input" type="search" />
      </div>
      <ul id="ed-service-list"></ul>
      <div id="ed-empty-state" hidden><p id="ed-empty-msg"></p><button id="ed-empty-reset" data-action="reset-filters">필터 초기화</button></div>
      <nav id="ed-pagination" aria-label="페이지 탐색" hidden></nav>
    </section>
  </main>
  <footer><div id="ed-footer-biz"></div><span id="ed-footer-copy"></span></footer>
  <div id="ed-toast" role="status" aria-live="polite" data-open="false"></div>
  <script id="services-data" type="application/json">${JSON.stringify(services).replace(/</g, '\\u003c')}</script>
  <script id="biz-data" type="application/json">${JSON.stringify(biz)}</script>
  </body></html>`;

let dom;
let importCounter = 0;
const globalKeys = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'HTMLElement',
  'Node',
  'Element',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'fetch',
];
const savedGlobals = new Map();

function installDom(innerWidth) {
  dom = new JSDOM(fixture, {
    url: 'https://yunyun.page/',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth });
  window.matchMedia = () => ({
    matches: false,
    media: '',
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() { return false; },
  });
  for (const key of globalKeys) {
    if (!savedGlobals.has(key)) savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  const setGlobal = (key, value) => {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  };
  setGlobal('window', window);
  setGlobal('document', window.document);
  setGlobal('navigator', window.navigator);
  setGlobal('localStorage', window.localStorage);
  setGlobal('sessionStorage', window.sessionStorage);
  setGlobal('HTMLElement', window.HTMLElement);
  setGlobal('Node', window.Node);
  setGlobal('Element', window.Element);
  setGlobal('requestAnimationFrame', window.requestAnimationFrame.bind(window));
  setGlobal('cancelAnimationFrame', window.cancelAnimationFrame.bind(window));
  setGlobal('fetch', async () => new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } }));
}

async function loadHub() {
  importCounter += 1;
  await import(`../src/scripts/editorial-hub.js?test=${importCounter}`);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function click(selector) {
  const el = document.querySelector(selector);
  assert.ok(el, `missing element: ${selector}`);
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

function names() {
  return [...document.querySelectorAll('.ed-row-name')].map((el) => el.textContent);
}

beforeEach(() => {
  installDom(375);
});

afterEach(() => {
  dom?.window.close();
  for (const key of globalKeys) {
    const descriptor = savedGlobals.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

describe('editorial-hub core interactions', () => {
  test('초기 렌더: 전체 서비스와 카테고리 칩을 표시한다', async () => {
    await loadHub();
    assert.equal(names().length, 4);
    assert.equal(document.getElementById('ed-sync-count').textContent, '4개 운영 중');
    const chips = [...document.querySelectorAll('.ed-chip')].map((el) => el.textContent.trim());
    assert.ok(chips[0].startsWith('전체'));
    assert.ok(chips.some((text) => text.startsWith('생활')));
    assert.ok(chips.some((text) => text.startsWith('AI')));
  });

  test('검색 필터와 빈 상태 및 초기화가 동작한다', async () => {
    await loadHub();
    const input = document.getElementById('ed-search-input');

    input.value = '메이플';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.deepEqual(names(), ['일요일 요정']);

    input.value = 'zzz-no-match';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(document.querySelectorAll('.ed-row-item').length, 0);
    assert.equal(document.getElementById('ed-empty-state').hidden, false);
    assert.equal(document.getElementById('ed-pagination').hidden, true);

    click('#ed-empty-reset');
    assert.equal(input.value, '');
    assert.equal(document.querySelectorAll('.ed-row-item').length, 4);
    assert.equal(document.getElementById('ed-empty-state').hidden, true);
  });

  test('카테고리 칩 필터가 서비스 목록을 좁힌다', async () => {
    await loadHub();
    click('[data-category="생활"]');
    assert.deepEqual(names(), ['진짜 피부과 찾기']);
    assert.equal(document.querySelector('[data-category="생활"]').getAttribute('aria-pressed'), 'true');
    click('[data-category=""]');
    assert.equal(names().length, 4);
  });

  test('KO/EN 전환이 제목·카드명·placeholder를 갱신한다', async () => {
    await loadHub();
    click('[data-action="set-lang"][data-lang="en"]');
    assert.equal(document.documentElement.lang, 'en');
    assert.equal(document.title, 'YunYun · Service Hub');
    assert.equal(document.getElementById('ed-hero-title').textContent, 'Services by YunYun');
    assert.deepEqual(names(), ['Dermatology Finder', 'FeedLog', 'Sunday Fairy', 'AI Patch Tracker']);
    assert.equal(document.getElementById('ed-search-input').placeholder, 'Search name, domain, tag...');

    click('[data-action="set-lang"][data-lang="ko"]');
    assert.equal(document.title, '윤윤 · 서비스 허브');
    assert.deepEqual(names(), ['진짜 피부과 찾기', '피드로그', '일요일 요정', '지능 업데이트']);
  });

  test('페이지네이션이 이전/다음 버튼과 함께 동작한다', async () => {
    installDom(1200);
    await loadHub();
    const section = document.querySelector('.ed-directory-section');
    Object.defineProperty(section, 'clientHeight', { configurable: true, value: 200 });
    window.dispatchEvent(new window.Event('resize'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(document.querySelectorAll('.ed-row-item').length, 2);
    assert.equal(document.querySelector('.ed-page-info').textContent, '1 / 2');
    assert.equal(document.querySelector('[data-action="prev-page"]').disabled, true);
    assert.equal(document.querySelector('[data-action="next-page"]').disabled, false);

    click('[data-action="next-page"]');
    assert.equal(document.querySelector('.ed-page-info').textContent, '2 / 2');
    assert.equal(document.querySelector('[data-action="prev-page"]').disabled, false);
    assert.equal(document.querySelector('[data-action="next-page"]').disabled, true);
    assert.equal(document.querySelectorAll('.ed-row-item').length, 2);

    click('[data-action="prev-page"]');
    assert.equal(document.querySelector('.ed-page-info').textContent, '1 / 2');
  });
});