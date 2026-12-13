import { formatClock, getInterpolatedSky, getStaticBodyProgress } from './hub-sky.js';
import { resolveServiceStatus } from './service-status.js';
import { collectPrimaryCategoryTokens, ensureNeuralFields, resolveLocalizedPair, visibleServices } from './neural-hub/adapter.js';
import { buildSynapses } from './neural-hub/buildSynapses.js';
import { NeuralLayoutEngine, DEFAULT_PHYSICS } from './neural-hub/layoutEngine.js';
import { PulseEngine } from './neural-hub/pulseEngine.js';
import { NeuralCanvasRenderer } from './neural-hub/neuralCanvas.js';
import { renderInspectorHTML } from './neural-hub/inspector.js';
import { renderServiceGridHTML } from './neural-hub/serviceGrid.js';

const STORAGE_KEY = 'yunyun_hub_prefs_v1';

let SERVICES = [];
try {
  SERVICES = JSON.parse(document.getElementById('services-data')?.textContent || '[]');
} catch (e) {
  SERVICES = [];
}

let BIZ = {};
try {
  BIZ = JSON.parse(document.getElementById('biz-data')?.textContent || '{}');
} catch (e) {
  BIZ = {};
}

// 접속한 브라우저의 시간대 표기를 KST처럼 짧게 보여줍니다.
const TIME_ZONE_ABBR = new Map([
  ['Asia/Seoul', 'KST'],
  ['Asia/Pyongyang', 'KST'],
  ['Asia/Tokyo', 'JST'],
  ['UTC', 'UTC'],
  ['Etc/UTC', 'UTC']
]);

const TIMEZONE_LABEL = (function () {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (TIME_ZONE_ABBR.has(zone)) return TIME_ZONE_ABBR.get(zone) || '';
    const part = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' })
      .formatToParts(new Date())
      .find((entry) => entry.type === 'timeZoneName');
    return part ? part.value : '';
  } catch (e) {
    return '';
  }
})();

function formatSyncShort(label) {
  const m = /(\d{4})\. (\d{1,2})\. (\d{1,2})\. (\d{1,2}):(\d{2})/.exec(String(label || ''));
  if (!m) return '';
  return `${m[2].padStart(2, '0')}.${m[3].padStart(2, '0')} ${m[4].padStart(2, '0')}:${m[5]}`;
}

const FALLBACK_ICON =
  '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path stroke-linecap="round" stroke-linejoin="round" d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/></svg>';

const I18N = {
  ko: {
    docTitle: '윤윤 · 서비스 허브',
    brandTitle: '윤윤',
    langBtnLabel: 'EN',
    langBtnTitle: '영어로 전환',
    searchBtnLabel: '검색',
    searchBtnTitle: '빠른 검색',
    obsLabel: '관측',
    obsTitle: '관측 제어 열기/접기',
    obsTimeLabel: '시간대',
    obsEffectLabel: '효과',
    realtime: '실시간',
    manualTag: '수동',
    dawn: '여명',
    sunrise: '일출',
    noon: '정오',
    sunset: '일몰',
    midnight: '심야',
    bodies: '천체 이동',
    atmo: '별 · 유성',
    mouse: '커서 트래킹',
    orbit: '행성 공전',
    eyebrow: 'SERVICE HUB',
    heroTitle: '윤윤의 웹 서비스와 앱',
    heroDescPrefix: '윤윤이 직접 만들고 운영하는 서비스를 ',
    heroDescSuffix: '에서 한눈에 확인하고 실행하세요.',
    observedCount: (n) => `${n}개 서비스`,
    orbitAria: '서비스 행성 공전 궤도',
    orbitHint: '드래그 또는 ← → 키로 궤도 탐색',
    viewNeural: '뉴럴 시냅스',
    viewGalaxy: '은하수 나선',
    viewGrid: '전체 그리드',
    categoryAll: '전체',
    hubSearchPlaceholder: '이름·도메인·태그로 검색...',
    hubAria: '서비스 뉴럴 맵',
    hubHint: '노드 드래그 · 클릭 또는 ← → 키로 탐색 · 중앙 로고 = 최신 데이터 조회',
    canvasAria: '서비스 뉴럴 맵. 방향키로 서비스를 선택하고 Enter로 열 수 있습니다. 중앙 로고는 최신 데이터를 다시 불러옵니다.',
    emptyHint: '노드를 선택하면 서비스 정보가 여기에 표시됩니다.',
    openBtn: '열기',
    detailBtn: '자세히',
    closeDetailBtn: '닫기',
    footerHeading: '사업자 정보',
    bizNameLabel: '상호:',
    bizNameVal: BIZ.companyName || '윤윤',
    bizDateLabel: '개업연월일:',
    bizDateVal: BIZ.openingDate || '',
    bizRegLabel: '사업자등록번호:',
    bizContactLabel: '문의:',
    bizTypeLabel: '업태 / 종목:',
    bizTypeVal: [BIZ.businessCategory, BIZ.businessItem].filter(Boolean).join(' · '),
    copyright: `© ${BIZ.year || 2026} ${BIZ.companyName || '윤윤'}. All rights reserved.`,
    syncInfo: () => {
      const s = formatSyncShort(BIZ.updatedLabel);
      return s ? `동기화 ${s} · 매일 00:00` : '동기화 · 매일 00:00';
    },
    searchPlaceholder: '서비스 이름, 도메인으로 검색...',
    searchEmpty: '일치하는 서비스가 없습니다.',
    searchHint: '클릭하여 서비스 바로 열기',
    toastOpen: (name, domain) => `${name} (${domain}) 새 탭에서 열기`,
    toastRealtime: '실시간 하늘로 돌아갔습니다',
    toastCopied: (email) => `${email} 주소를 복사했습니다`,
    toastLangSwitched: '한국어로 전환되었습니다',
    coreSyncing: '최신 서비스 목록 조회 중...',
    coreSyncDone: (label, count) => `최신 동기화 완료 · ${label} KST · 서비스 ${count}개 관측`,
    coreSyncFailed: '최신 목록 조회에 실패했습니다'
  },
  en: {
    docTitle: 'YunYun · Service Hub',
    brandTitle: 'YunYun',
    langBtnLabel: '한글',
    langBtnTitle: 'Switch to Korean',
    searchBtnLabel: 'FIND',
    searchBtnTitle: 'Quick Search',
    obsLabel: 'SKY',
    obsTitle: 'Toggle sky & motion controls',
    obsTimeLabel: 'Time',
    obsEffectLabel: 'Effects',
    realtime: 'Live',
    manualTag: 'Manual',
    dawn: 'Dawn',
    sunrise: 'Rise',
    noon: 'Noon',
    sunset: 'Set',
    midnight: 'Night',
    bodies: 'Celestials',
    atmo: 'Stars',
    mouse: 'Cursor Glow',
    orbit: 'Auto Orbit',
    eyebrow: 'SERVICE HUB',
    heroTitle: 'Web Services & Apps by YunYun',
    heroDescPrefix: 'Explore and launch services built and operated by YunYun on ',
    heroDescSuffix: '.',
    observedCount: (n) => `${n} services`,
    orbitAria: 'Service planet orbit stage',
    orbitHint: 'Drag or press ← → keys to explore orbit',
    viewNeural: 'Neural Synapse',
    viewGalaxy: 'Milky Way Spiral',
    viewGrid: 'All Services',
    categoryAll: 'All',
    hubSearchPlaceholder: 'Search by name, domain, or tag...',
    hubAria: 'Service neural map',
    hubHint: 'Drag nodes · click or ← → to explore · center logo = refresh',
    canvasAria: 'Service neural map. Use arrow keys to select a service and Enter to open it. The center logo refreshes the latest services.',
    emptyHint: 'Select a node to see service details here.',
    openBtn: 'Open',
    detailBtn: 'Details',
    closeDetailBtn: 'Close',
    footerHeading: 'Business Information',
    bizNameLabel: 'Entity:',
    bizNameVal: BIZ.englishName || 'YunYun',
    bizDateLabel: 'Established:',
    bizDateVal: BIZ.openingDateEn || '',
    bizRegLabel: 'Business Reg. No.:',
    bizContactLabel: 'Contact:',
    bizTypeLabel: 'Industry:',
    bizTypeVal: BIZ.businessTypeEn || '',
    copyright: `© ${BIZ.year || 2026} ${BIZ.englishName || 'YunYun'}. All rights reserved.`,
    syncInfo: () => {
      const s = formatSyncShort(BIZ.updatedLabel);
      return s ? `Synced ${s} · Daily 00:00` : 'Synced · Daily 00:00';
    },
    searchPlaceholder: 'Search by service name or domain...',
    searchEmpty: 'No matching services found.',
    searchHint: 'Click to open service',
    toastOpen: (name, domain) => `Opening ${name} (${domain})`,
    toastRealtime: 'Returned to real-time sky',
    toastCopied: (email) => `Copied ${email}`,
    toastLangSwitched: 'Switched to English',
    coreSyncing: 'Fetching the latest services...',
    coreSyncDone: (label, count) => `Synced · ${label} KST · ${count} services observed`,
    coreSyncFailed: 'Failed to fetch the latest services'
  }
};

const nowInit = new Date();
const state = {
  lang: 'ko',
  useRealtime: true,
  hour: nowInit.getHours(),
  minute: nowInit.getMinutes(),
  moveBodies: true,
  atmosphere: true,
  mouseLight: true,
  autoOrbit: true,
  panelOpen: false,
  searchOpen: false,
  viewMode: null,
  categoryFilter: 'all',
  hubQuery: '',
  selectedId: null
};

const VIEW_MODES = ['neural', 'galaxy', 'grid'];

const runtime = {
  lastTs: 0,
  bodyProgress: 0.35,
  displayHourFloat: nowInit.getHours() + nowInit.getMinutes() / 60,
  targetHourFloat: nowInit.getHours() + nowInit.getMinutes() / 60,
  stars: [],
  meteors: [],
  meteorTimer: 0,
  mouseX: window.innerWidth * 0.5,
  mouseY: window.innerHeight * 0.35,
  targetMouseX: window.innerWidth * 0.5,
  targetMouseY: window.innerHeight * 0.35,
  orbitAngle: 0,
  orbitVelocity: 0,
  targetSnapAngle: null,
  isDragging: false,
  dragMoved: false,
  dragStartX: 0,
  lastDragX: 0,
  hoveringCard: false,
  frontIndex: 0,
  expandedIndex: null,
  pendingExpandIndex: null,
  lastExpandedIndex: null,
  expandProgress: 0,
  observedServiceCount: SERVICES.length,
  timeScale: 1,
  lastSonarScale: 1,
  simTime: 0,
    cards: [],
    sonarRings: [],
    cachedEls: null,
    neuralGraph: null,
    neuralSignature: '',
    neuralRenderer: null,
    galaxyTime: 0,
    reducedMotion: false,
  coreImage: null,
  hoveredServiceId: null,
  inspectorPinned: false
};

let toastTimer = null;

function t() {
  return I18N[state.lang] || I18N.ko;
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

// 사용자 설정 로드 및 저장
function loadPreferences() {
  let saved = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) saved = JSON.parse(raw);
  } catch (e) {
    saved = null;
  }

  if (saved && typeof saved === 'object') {
    if (saved.lang === 'ko' || saved.lang === 'en') state.lang = saved.lang;
    if (typeof saved.moveBodies === 'boolean') state.moveBodies = saved.moveBodies;
    if (typeof saved.atmosphere === 'boolean') state.atmosphere = saved.atmosphere;
    if (typeof saved.mouseLight === 'boolean') state.mouseLight = saved.mouseLight;
    if (typeof saved.autoOrbit === 'boolean') state.autoOrbit = saved.autoOrbit;
    if (VIEW_MODES.includes(saved.viewMode)) state.viewMode = saved.viewMode;
  } else {
    try {
      const browserLang = (navigator.language || '').toLowerCase();
      if (browserLang && !browserLang.startsWith('ko')) {
        state.lang = 'en';
      }
    } catch (e) {}
  }
  // reduced-motion 설정은 저장된 모션 설정보다 우선해 이번 세션 기본값을 끈다 (천체 패널에서 재개 가능)
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      runtime.reducedMotion = true;
      state.moveBodies = false;
      state.atmosphere = false;
      state.mouseLight = false;
      state.autoOrbit = false;
    }
  } catch (e) {}
}

function savePreferences() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      lang: state.lang,
      moveBodies: state.moveBodies,
      atmosphere: state.atmosphere,
      mouseLight: state.mouseLight,
      autoOrbit: state.autoOrbit,
      viewMode: state.viewMode
    }));
  } catch (e) {}
}

function showToast(msg) {
  const el = document.getElementById('toast');
  const text = document.getElementById('toast-message');
  if (!el || !text) return;
  text.textContent = msg;
  el.classList.remove('opacity-0', 'translate-y-2');
  el.classList.add('opacity-100', 'translate-y-0');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('opacity-0', 'translate-y-2');
    el.classList.remove('opacity-100', 'translate-y-0');
  }, 2200);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function copyEmail(email) {
  try {
    await navigator.clipboard.writeText(email);
    showToast(t().toastCopied(email));
  } catch (e) {
    showToast(email);
  }
}

function updateSkyStatusBadge() {
  const pack = t();
  const statusText = document.getElementById('sky-status-text');
  const statusPulse = document.getElementById('sky-status-pulse');
  const manualDot = document.getElementById('manual-sky-dot');
  const clock = formatClock(state.hour, state.minute);
  const tzSuffix = TIMEZONE_LABEL ? ` ${TIMEZONE_LABEL}` : '';

  if (statusText) {
    statusText.textContent = `${state.useRealtime ? pack.realtime : pack.manualTag} ${clock}${tzSuffix}`;
  }
  if (statusPulse) {
    statusPulse.dataset.tone = state.useRealtime ? 'live' : 'manual';
  }
  if (manualDot) {
    manualDot.classList.toggle('hidden', state.useRealtime);
  }
}

function applyLanguageUI() {
  const pack = t();
  document.documentElement.lang = state.lang;
  document.title = pack.docTitle;

  setText('brand-title', pack.brandTitle);
  setText('cmd-trigger-label', pack.searchBtnLabel);
  setText('toggle-panel-label', pack.obsLabel);
  setText('obs-group-time-label', pack.obsTimeLabel);
  setText('obs-group-effect-label', pack.obsEffectLabel);
  setText('btn-mode-realtime', pack.realtime);

  const cmdBtn = document.getElementById('cmd-trigger-btn');
  if (cmdBtn) {
    cmdBtn.title = pack.searchBtnTitle;
    cmdBtn.setAttribute('aria-label', pack.searchBtnTitle);
  }

  const langKoBtn = document.getElementById('lang-ko-btn');
  const langEnBtn = document.getElementById('lang-en-btn');
  if (langKoBtn) {
    const isKo = state.lang === 'ko';
    langKoBtn.dataset.active = isKo ? 'true' : 'false';
    langKoBtn.setAttribute('aria-pressed', String(isKo));
  }
  if (langEnBtn) {
    const isEn = state.lang === 'en';
    langEnBtn.dataset.active = isEn ? 'true' : 'false';
    langEnBtn.setAttribute('aria-pressed', String(isEn));
  }

  const toggleBtn = document.getElementById('toggle-panel-btn');
  if (toggleBtn) {
    toggleBtn.title = pack.obsTitle;
    toggleBtn.setAttribute('aria-label', pack.obsTitle);
  }

  const presetLabels = {
    4: pack.dawn,
    6: pack.sunrise,
    12: pack.noon,
    18: pack.sunset,
    23: pack.midnight
  };
  document.querySelectorAll('[data-preset-hour]').forEach((btn) => {
    const label = presetLabels[Number(btn.dataset.presetHour)];
    if (label) btn.textContent = label;
  });

  setText('hero-eyebrow', pack.eyebrow);
  setText('hero-title', pack.heroTitle);
  const heroDesc = document.getElementById('hero-desc');
  if (heroDesc) {
    heroDesc.innerHTML = `${pack.heroDescPrefix}<span class="font-mono ui-ink font-medium">yunyun.page</span>${pack.heroDescSuffix}`;
  }

  const heroCount = document.getElementById('hero-count');
  if (heroCount) {
    const count = typeof runtime.observedServiceCount === 'number'
      ? runtime.observedServiceCount
      : SERVICES.length;
    heroCount.innerHTML = `<span>${pack.observedCount(count)}</span>`;
  }

  const hubSec = document.getElementById('neural-hub-section');
  if (hubSec) hubSec.setAttribute('aria-label', pack.hubAria);

  setText('neural-hint', pack.hubHint);

  const viewLabels = { neural: pack.viewNeural, galaxy: pack.viewGalaxy, grid: pack.viewGrid };
  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.textContent = viewLabels[btn.dataset.viewMode] || btn.textContent;
  });
  const hubSearch = document.getElementById('hub-search-input');
  if (hubSearch) hubSearch.placeholder = pack.hubSearchPlaceholder;
  const neuralCanvasEl = document.getElementById('neural-canvas');
  if (neuralCanvasEl) {
    neuralCanvasEl.setAttribute('aria-label', pack.canvasAria);
  }
  const footerLine = document.getElementById('footer-line');
  if (footerLine) {
    footerLine.innerHTML = `
      <span class="truncate"><span class="ui-ink-muted">${pack.bizNameLabel}</span> <strong class="font-semibold ui-ink">${escapeHtml(pack.bizNameVal)}</strong></span>
      <span aria-hidden="true" class="ui-ink-muted shrink-0">·</span>
      <span class="truncate"><span class="ui-ink-muted">${pack.bizRegLabel}</span> <span class="font-mono">${escapeHtml(BIZ.registrationNumber || '')}</span></span>
      <span aria-hidden="true" class="ui-ink-muted shrink-0">·</span>
      <span class="inline-flex items-center gap-1 shrink-0">
        <span class="ui-ink-muted">${pack.bizContactLabel}</span>
        <button type="button" data-action="copy-email" data-email="${escapeHtml(BIZ.email || '')}" class="footer-ghost-btn font-medium cursor-pointer">${escapeHtml(BIZ.email || '')}</button>
      </span>
      <span aria-hidden="true" class="ui-ink-muted shrink-0">·</span>
      <span class="truncate">${escapeHtml(pack.copyright)}</span>
    `;
  }

  const heroSync = document.getElementById('hero-sync');
  if (heroSync) {
    heroSync.textContent = typeof pack.syncInfo === 'function' ? pack.syncInfo() : pack.syncInfo;
  }

  const cmdInput = document.getElementById('cmd-input');
  if (cmdInput) cmdInput.placeholder = pack.searchPlaceholder;
  if (state.searchOpen) {
    renderCommandResults(cmdInput ? cmdInput.value : '');
  }

  const cmdFooter = document.getElementById('cmd-footer');
  if (cmdFooter) {
    cmdFooter.innerHTML = `
      <span>${pack.searchHint}</span>
      <span class="font-mono">yunyun.page</span>
    `;
  }

  renderNeuralHub();
  updateSkyStatusBadge();
  syncControlsUI();
}

function getNeuralRenderer() {
  if (runtime.neuralRenderer) return runtime.neuralRenderer;
  const canvas = cacheElements().neuralCanvas;
  if (!canvas) return null;
  if (!runtime.coreImage) {
    const img = new Image();
    img.src = '/logo-mark.svg';
    runtime.coreImage = img;
  }
  const renderer = new NeuralCanvasRenderer(canvas, {
    onSelect: (id, pointerType) => handleNodeActivate(id, pointerType),
    onHover: (id, point) => {
      runtime.hoveredServiceId = id;
      syncCanvasView();
      renderInspector(point);
    },
    onCycle: (dir) => cycleSelection(dir),
    onDismiss: () => {
      if (state.panelOpen) {
        toggleControlPanel(false);
        return;
      }
      runtime.inspectorPinned = false;
      runtime.hoveredServiceId = null;
      syncCanvasView();
      renderInspector();
      if (runtime.neuralRenderer) runtime.neuralRenderer.draw(runtime.simTime);
    },
    onJumpEdge: (edge) => jumpSelection(edge),
    onActivateSelected: () => activateSelectedService(),
    onCoreActivate: () => { handleCoreActivate(); },
  });
  renderer.attach();
  runtime.neuralRenderer = renderer;
  return renderer;
}

function buildNeuralGraph() {
  const normalized = SERVICES.map((s) => ensureNeuralFields(s));
  const signature = normalized
    .map((s) => `${s.id}:${s.shortName?.ko ?? ''}:${s.shortName?.en ?? ''}:${(s.tags ?? []).join(',')}:${s.nodeColor ?? ''}`)
    .join('|');
  if (runtime.neuralGraph && runtime.neuralSignature === signature) {
    runtime.neuralGraph.services = normalized;
    return runtime.neuralGraph;
  }
  const edges = buildSynapses(normalized);
  const canvasElForAspect = cacheElements().neuralCanvas;
  const aspect = canvasElForAspect && canvasElForAspect.clientWidth > 0 && canvasElForAspect.clientHeight > 0
    ? canvasElForAspect.clientWidth / canvasElForAspect.clientHeight
    : 1.7;
  const layout = new NeuralLayoutEngine(normalized, edges, DEFAULT_PHYSICS, aspect);
  layout.preSettle(90);
  if (state.viewMode === 'galaxy') {
    for (let i = 0; i < 240; i++) layout.stepGalaxy(1 / 60, 0, -1);
  }
  const pulses = new PulseEngine({ maxActive: Math.min(10, Math.max(3, edges.length)) });
  runtime.neuralGraph = { services: normalized, edges, layout, pulses };
  runtime.neuralSignature = signature;
  runtime.observedServiceCount = normalized.length;
  if (!normalized.some((s) => s.id === state.selectedId)) {
    state.selectedId = normalized[0]?.id ?? null;
  }
  return runtime.neuralGraph;
}

function filteredHubServices() {
  if (!runtime.neuralGraph) return [];
  return visibleServices(runtime.neuralGraph.services, {
    categoryKey: state.categoryFilter,
    query: state.hubQuery,
  });
}

function syncCanvasView() {
  const graph = runtime.neuralGraph;
  const renderer = getNeuralRenderer();
  if (!graph || !renderer) return;
  renderer.setView({
    services: graph.services,
    edges: graph.edges,
    layout: graph.layout,
    pulses: graph.pulses.pulses,
    selectedId: state.selectedId,
    previewId: runtime.hoveredServiceId || (runtime.inspectorPinned ? state.selectedId : null),
    visibleIds: new Set(filteredHubServices().map((s) => s.id)),
    lang: state.lang,
    reducedMotion: runtime.reducedMotion,
    coreImage: runtime.coreImage,
  });
}

function resizeNeuralCanvas(forceSeparation = false) {
  const graph = runtime.neuralGraph;
  const renderer = runtime.neuralRenderer;
  const canvasEl = cacheElements().neuralCanvas;
  if (!graph || !renderer || !canvasEl) return false;
  const w = canvasEl.clientWidth;
  const h = canvasEl.clientHeight;
  if (w <= 0 || h <= 0) return false;
  const changed = renderer.resize(w, h);
  graph.layout.setAspect(w / h);
  if (changed || forceSeparation) {
    graph.layout.applyPixelSeparation(renderer.labelRects(), w, h, {
      obstacleRect: renderer.coreRect(),
    });
  }
  return changed;
}

function renderCategoryChips() {
  const box = cacheElements().hubCategoryChips;
  const graph = runtime.neuralGraph;
  if (!box || !graph) return;
  const pack = t();
  const tokens = collectPrimaryCategoryTokens(graph.services);
  if (state.categoryFilter !== 'all' && !tokens.some((tok) => tok.key === state.categoryFilter)) {
    state.categoryFilter = 'all';
  }
  const chip = (key, label) => {
    const on = state.categoryFilter === key;
    return `<button type="button" data-category-token="${escapeHtml(key)}" aria-pressed="${on}" class="hub-chip${on ? ' hub-chip-on' : ''}">${escapeHtml(label)}</button>`;
  };
  box.innerHTML = chip('all', pack.categoryAll)
    + tokens.map((tok) => chip(tok.key, state.lang === 'en' ? tok.en : tok.ko)).join('');
}

function renderInspector(anchor = null) {
  const el = cacheElements().serviceInspector;
  const graph = runtime.neuralGraph;
  if (!el || !graph) return;
  const id = runtime.hoveredServiceId || (runtime.inspectorPinned ? state.selectedId : null);
  el.hidden = !id;
  if (!id) return;
  const pack = t();
  const svc = graph.services.find((s) => s.id === id) ?? null;
  if (!svc) {
    el.hidden = true;
    return;
  }
  el.innerHTML = renderInspectorHTML(svc, state.lang, {
    emptyHint: pack.emptyHint,
  });
  const iconImg = el.querySelector('[data-svc-icon-img]');
  if (iconImg) {
    const fallback = el.querySelector('[data-svc-icon-fallback]');
    const onIconLoad = () => fallback?.classList.add('svc-icon-fallback-hidden');
    const onIconError = () => iconImg.remove();
    if (iconImg.complete) {
      if (iconImg.naturalWidth > 0) onIconLoad();
      else onIconError();
    } else {
      iconImg.addEventListener('load', onIconLoad, { once: true });
      iconImg.addEventListener('error', onIconError, { once: true });
    }
  }
  const stage = cacheElements().neuralStageWrap;
  const node = graph.layout.nodeById(id);
  const x = anchor?.x ?? (node ? node.x * stage.clientWidth : stage.clientWidth / 2);
  const y = anchor?.y ?? (node ? node.y * stage.clientHeight : stage.clientHeight / 2);
  const pad = 16;
  const gap = 22;
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  const left = x + gap + width <= stage.clientWidth - pad
    ? x + gap
    : Math.max(pad, x - gap - width);
  const top = y + gap + height <= stage.clientHeight - pad
    ? y + gap
    : Math.max(pad, y - gap - height);
  el.style.left = `${Math.min(left, Math.max(pad, stage.clientWidth - width - pad))}px`;
  el.style.top = `${Math.min(top, Math.max(pad, stage.clientHeight - height - pad))}px`;
}

function renderServiceGrid() {
  const el = cacheElements().serviceGrid;
  const graph = runtime.neuralGraph;
  if (!el || !graph) return;
  const pack = t();
  el.innerHTML = renderServiceGridHTML(graph.services, {
    lang: state.lang,
    categoryKey: state.categoryFilter,
    query: state.hubQuery,
    strings: { open: pack.openBtn, empty: pack.searchEmpty },
  });
}

function applyViewVisibility() {
  const mode = state.viewMode || 'neural';
  const els = cacheElements();
  if (els.neuralLayout) els.neuralLayout.hidden = mode === 'grid';
  if (els.serviceGrid) els.serviceGrid.hidden = mode !== 'grid';
  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    const on = btn.dataset.viewMode === mode;
    btn.setAttribute('aria-pressed', String(on));
    btn.classList.toggle('hub-view-on', on);
  });
  if (mode !== 'grid') {
    requestAnimationFrame(() => {
      resizeNeuralCanvas(true);
      syncCanvasView();
      if (runtime.neuralRenderer) runtime.neuralRenderer.draw(runtime.simTime);
    });
  }
}

function renderNeuralHub() {
  buildNeuralGraph();
  renderCategoryChips();
  renderInspector();
  renderServiceGrid();
  applyViewVisibility();
  syncCanvasView();
  resizeNeuralCanvas(false);
  if (state.viewMode !== 'grid' && runtime.neuralRenderer) {
    runtime.neuralRenderer.draw(runtime.simTime);
  }
}

function selectService(id) {
  const graph = runtime.neuralGraph;
  if (!graph || !graph.services.some((s) => s.id === id)) return;
  state.selectedId = id;
  runtime.hoveredServiceId = id;
  runtime.inspectorPinned = true;
  renderInspector();
  syncCanvasView();
  if (runtime.neuralRenderer) runtime.neuralRenderer.draw(runtime.simTime);
}

function openServiceById(id) {
  const graph = runtime.neuralGraph;
  const svc = graph?.services.find((s) => s.id === id);
  if (!svc) return;
  const url = svc.url || `https://${svc.domain}`;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  notifyServiceOpen(svc.id);
}

// 마우스/펜 클릭은 즉시 열고 고정하지 않으며, 터치는 첫 탭 미리보기 → 같은 노드 재탭에서 연다.
function handleNodeActivate(id, pointerType) {
  const graph = runtime.neuralGraph;
  if (!graph || !graph.services.some((s) => s.id === id)) return;
  const isTouch = pointerType === 'touch';
  const wasPreviewing = runtime.hoveredServiceId === id
    || (runtime.inspectorPinned && state.selectedId === id);
  state.selectedId = id;
  runtime.hoveredServiceId = id;
  runtime.inspectorPinned = isTouch;
  if (!isTouch || wasPreviewing) openServiceById(id);
  renderInspector();
  syncCanvasView();
  if (runtime.neuralRenderer) runtime.neuralRenderer.draw(runtime.simTime);
}

function refreshSelectionForFilters() {
  const visible = filteredHubServices();
  if (visible.length > 0 && !visible.some((s) => s.id === state.selectedId)) {
    state.selectedId = visible[0].id;
  }
  renderInspector();
  syncCanvasView();
}

function cycleSelection(dir) {
  const visible = filteredHubServices();
  if (visible.length === 0) return;
  const idx = visible.findIndex((s) => s.id === state.selectedId);
  const nextIdx = idx === -1
    ? (dir > 0 ? 0 : visible.length - 1)
    : (idx + dir + visible.length) % visible.length;
  selectService(visible[nextIdx].id);
}

function jumpSelection(edge) {
  const visible = filteredHubServices();
  if (visible.length === 0) return;
  selectService(edge === 'end' ? visible[visible.length - 1].id : visible[0].id);
}

function activateSelectedService() {
  openServiceById(state.selectedId);
}

function setViewMode(mode) {
  if (!VIEW_MODES.includes(mode)) return;
  state.viewMode = mode;
  savePreferences();
  if (mode === 'neural' && runtime.neuralGraph) runtime.neuralGraph.layout.reheat(0.5);
  applyViewVisibility();
}

function updateNeural(dt) {
  const graph = runtime.neuralGraph;
  const renderer = runtime.neuralRenderer;
  if (!graph || !renderer || !renderer.view) return;
  if (state.viewMode === 'grid') return;
  const reduced = runtime.reducedMotion;
  const draggedIdx = renderer.getDraggedIndex();
  if (state.viewMode === 'galaxy') {
    if (state.autoOrbit && !reduced) runtime.galaxyTime += dt;
    graph.layout.stepGalaxy(dt, runtime.galaxyTime, draggedIdx);
  } else {
    graph.layout.stepNeural(dt, draggedIdx);
  }
  graph.pulses.update(dt, graph.edges, !reduced);
  renderer.view.pulses = graph.pulses.pulses;
  renderer.view.reducedMotion = reduced;
  renderer.view.selectedId = state.selectedId;
  renderer.view.visibleIds = new Set(filteredHubServices().map((s) => s.id));
  renderer.draw(runtime.simTime);
}

function cacheElements() {
  if (!runtime.cachedEls) {
    const canvas = document.getElementById('sky-canvas');
    runtime.cachedEls = {
      canvas,
      ctx: canvas ? canvas.getContext('2d') : null,
      gradEl: document.getElementById('sky-gradient'),
      lightEl: document.getElementById('mouse-light'),
      stage: document.getElementById('orbit-stage'),
      neuralCanvas: document.getElementById('neural-canvas'),
      neuralStageWrap: document.getElementById('neural-stage-wrap'),
      neuralLayout: document.getElementById('neural-layout'),
      serviceInspector: document.getElementById('service-inspector'),
      serviceGrid: document.getElementById('service-grid'),
      hubCategoryChips: document.getElementById('hub-category-chips'),
      hubSearchInput: document.getElementById('hub-search-input')
    };
  }
  return runtime.cachedEls;
}

function applySkyUI(hourFloatOverride) {
  const hFloat = typeof hourFloatOverride === 'number'
    ? hourFloatOverride
    : runtime.displayHourFloat;
  const sky = getInterpolatedSky(hFloat);

  document.body.dataset.skyTone = sky.isDay ? 'day' : 'night';

  const gradEl = cacheElements().gradEl;
  if (gradEl) {
    gradEl.style.background = `linear-gradient(180deg, ${sky.topCss} 0%, ${sky.midCss} 52%, ${sky.botCss} 100%)`;
  }

  const lightEl = cacheElements().lightEl;
  if (lightEl) {
    lightEl.style.opacity = state.mouseLight ? '1' : '0';
    const inner = sky.isDay ? 'rgba(255, 246, 206, 0.22)' : `rgba(${sky.lightRgb}, 0.15)`;
    const mid = sky.isDay ? 'rgba(255, 212, 138, 0.08)' : 'rgba(147, 197, 253, 0.05)';
    lightEl.style.background = `radial-gradient(circle at center, ${inner} 0%, ${mid} 40%, transparent 72%)`;
  }
}

function updateTargetSkyHour() {
  runtime.targetHourFloat = state.hour + state.minute / 60;
  updateSkyStatusBadge();
}

function syncControlsUI() {
  const pack = t();
  const rtBtn = document.getElementById('btn-mode-realtime');
  if (rtBtn) {
    rtBtn.setAttribute('aria-pressed', String(state.useRealtime));
    rtBtn.classList.toggle('drawer-on', state.useRealtime);
    rtBtn.classList.toggle('drawer-off', !state.useRealtime);
  }

  document.querySelectorAll('[data-preset-hour]').forEach((btn) => {
    const isSelected = !state.useRealtime && Number(btn.dataset.presetHour) === state.hour;
    btn.classList.toggle('drawer-on', isSelected);
    btn.classList.toggle('drawer-off', !isSelected);
    btn.setAttribute('aria-pressed', String(isSelected));
  });

  const renderToggle = (id, isOn, label) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.dataset.state = isOn ? 'on' : 'off';
    el.setAttribute('aria-pressed', String(isOn));
    el.classList.toggle('drawer-on', isOn);
    el.classList.toggle('drawer-off', !isOn);
    el.innerHTML = `<span class="truncate text-center">${label}</span>`;
  };

  renderToggle('btn-bodies', state.moveBodies, pack.bodies);
  renderToggle('btn-atmo', state.atmosphere, pack.atmo);
  renderToggle('btn-mouse', state.mouseLight, pack.mouse);
  renderToggle('btn-orbit', state.autoOrbit, pack.orbit);

  updateSkyStatusBadge();
}

function initParticles(w, h) {
  runtime.stars = Array.from({ length: 120 }, () => ({
    x: Math.random() * w,
    y: Math.random() * h * 0.84,
    r: Math.random() * 1.4 + 0.4,
    phase: Math.random() * Math.PI * 2,
    speed: Math.random() * 1.6 + 0.5,
    alpha: Math.random() * 0.6 + 0.22
  }));
  runtime.meteors = [];
}

function spawnMeteor(w, h) {
  const fromRight = Math.random() > 0.35;
  const x = fromRight ? w * (0.35 + Math.random() * 0.62) : w * (Math.random() * 0.55);
  const y = h * (0.05 + Math.random() * 0.3);
  const speed = 560 + Math.random() * 360;
  const angle = fromRight ? (Math.PI * 0.74 + Math.random() * 0.12) : (Math.PI * 0.22 + Math.random() * 0.12);
  runtime.meteors.push({
    x, y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    len: 85 + Math.random() * 90,
    life: 0,
    maxLife: 0.72 + Math.random() * 0.48
  });
}

function drawSkyCanvas(dt) {
  const { canvas, ctx } = cacheElements();
  if (!canvas || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;

  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    initParticles(w, h);
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const sky = getInterpolatedSky(runtime.displayHourFloat);
  const nowSec = runtime.simTime;

  if (state.moveBodies) {
    runtime.bodyProgress = (runtime.bodyProgress + dt * 0.032) % 1.0;
  }

  const p = runtime.bodyProgress;
  const bx = w * (-0.08 + p * 1.16);
  const by = h * (0.42 - Math.sin(p * Math.PI) * 0.28);

  if (state.atmosphere) {
    runtime.stars.forEach((st) => {
      const tw = 0.45 + 0.55 * Math.sin(nowSec * st.speed + st.phase);
      const baseAlpha = sky.isDay ? st.alpha * 0.32 : st.alpha;
      ctx.fillStyle = `rgba(226, 238, 255, ${(baseAlpha * tw).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    });

    runtime.meteorTimer += dt;
    if (runtime.meteorTimer > 2.4) {
      runtime.meteorTimer = 0;
      if (Math.random() < 0.7) spawnMeteor(w, h);
    }

    for (let i = runtime.meteors.length - 1; i >= 0; i--) {
      const m = runtime.meteors[i];
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.life += dt;
      const prog = m.life / m.maxLife;
      if (prog >= 1) {
        runtime.meteors.splice(i, 1);
        continue;
      }
      const alpha = Math.sin(prog * Math.PI) * (sky.isDay ? 0.52 : 0.92);
      const mag = Math.hypot(m.vx, m.vy) || 1;
      const tx = m.x - (m.vx / mag) * m.len;
      const ty = m.y - (m.vy / mag) * m.len;

      const mg = ctx.createLinearGradient(m.x, m.y, tx, ty);
      mg.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(3)})`);
      mg.addColorStop(0.35, `rgba(176, 214, 255, ${(alpha * 0.48).toFixed(3)})`);
      mg.addColorStop(1, 'rgba(176, 214, 255, 0)');
      ctx.strokeStyle = mg;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
  }

  if (sky.isDay) {
    const isGolden = runtime.displayHourFloat <= 7.5 || runtime.displayHourFloat >= 16.5;
    const sunR = isGolden ? 34 : 28;
    const outerR = sunR * 5.2;
    const glow = ctx.createRadialGradient(bx, by, 0, bx, by, outerR);
    glow.addColorStop(0, isGolden ? 'rgba(255, 232, 174, 0.90)' : 'rgba(255, 251, 226, 0.90)');
    glow.addColorStop(0.18, isGolden ? 'rgba(255, 212, 138, 0.62)' : 'rgba(255, 244, 196, 0.56)');
    glow.addColorStop(0.42, isGolden ? 'rgba(255, 174, 96, 0.24)' : 'rgba(255, 232, 168, 0.20)');
    glow.addColorStop(0.72, isGolden ? 'rgba(255, 154, 86, 0.07)' : 'rgba(255, 232, 180, 0.06)');
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(bx, by, outerR, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const moonR = 24;
    const outerR = moonR * 4.8;
    const mGlow = ctx.createRadialGradient(bx, by, 0, bx, by, outerR);
    mGlow.addColorStop(0, 'rgba(234, 242, 255, 0.78)');
    mGlow.addColorStop(0.18, 'rgba(210, 228, 255, 0.46)');
    mGlow.addColorStop(0.45, 'rgba(147, 197, 253, 0.18)');
    mGlow.addColorStop(0.75, 'rgba(147, 197, 253, 0.05)');
    mGlow.addColorStop(1, 'rgba(147, 197, 253, 0)');
    ctx.fillStyle = mGlow;
    ctx.beginPath();
    ctx.arc(bx, by, outerR, 0, Math.PI * 2);
    ctx.fill();
  }
}

function updateMouseLight(dt) {
  const el = cacheElements().lightEl;
  if (!el || !state.mouseLight) return;
  const s = Math.min(1, dt * 8.5);
  runtime.mouseX += (runtime.targetMouseX - runtime.mouseX) * s;
  runtime.mouseY += (runtime.targetMouseY - runtime.mouseY) * s;
  el.style.transform = `translate3d(${(runtime.mouseX - 130).toFixed(1)}px, ${(runtime.mouseY - 130).toFixed(1)}px, 0)`;
}

function setLanguage(nextLang) {
  if ((nextLang !== 'ko' && nextLang !== 'en') || state.lang === nextLang) return;
  state.lang = nextLang;
  savePreferences();
  applyLanguageUI();
  const cmdInput = document.getElementById('cmd-input');
  if (cmdInput) renderCommandResults(cmdInput.value);
  showToast(t().toastLangSwitched);
}

function notifyServiceOpen(svcId) {
  const svc = SERVICES.find((s) => s.id === svcId);
  if (!svc) return;
  const localizedName = svc.name[state.lang] || svc.name.ko;
  showToast(t().toastOpen(localizedName, svc.domain));
}

function toggleControlPanel(forceOpen) {
  state.panelOpen = typeof forceOpen === 'boolean' ? forceOpen : !state.panelOpen;
  if (state.panelOpen && state.searchOpen) {
    closeCommandPalette();
  }
  const drawer = document.getElementById('nav-motion-drawer');
  const btn = document.getElementById('toggle-panel-btn');
  if (drawer) {
    drawer.dataset.open = state.panelOpen ? 'true' : 'false';
  }
  if (btn) btn.setAttribute('aria-expanded', String(state.panelOpen));
  syncControlsUI();
}

function setManualHour(val) {
  const targetHour = Number(val);
  if (!state.useRealtime && state.hour === targetHour) {
    state.useRealtime = true;
    const now = new Date();
    state.hour = now.getHours();
    state.minute = now.getMinutes();
    runtime.bodyProgress = getStaticBodyProgress(state.hour, state.minute);
    updateTargetSkyHour();
    showToast(t().toastRealtime);
    syncControlsUI();
    return;
  }

  state.useRealtime = false;
  state.hour = targetHour;
  state.minute = 0;
  runtime.bodyProgress = getStaticBodyProgress(state.hour, 0);
  updateTargetSkyHour();
  syncControlsUI();
}

function setRealtimeMode(isRealtime = true) {
  const alreadyRealtime = state.useRealtime && isRealtime;
  state.useRealtime = isRealtime;
  if (state.useRealtime) {
    const now = new Date();
    state.hour = now.getHours();
    state.minute = now.getMinutes();
    runtime.bodyProgress = getStaticBodyProgress(state.hour, state.minute);
    updateTargetSkyHour();
    if (!alreadyRealtime) {
      showToast(t().toastRealtime);
    }
  }
  syncControlsUI();
}

function toggleOption(key) {
  state[key] = !state[key];
  savePreferences();
  applySkyUI();
  syncControlsUI();
}

function toggleSearchDrawer(forceState) {
  const next = typeof forceState === 'boolean' ? forceState : !state.searchOpen;
  state.searchOpen = next;
  const modal = document.getElementById('cmd-modal');
  const stageContent = document.getElementById('main-stage-content');
  const input = document.getElementById('cmd-input');
  const cmdBtn = document.getElementById('cmd-trigger-btn');

  if (next && state.panelOpen) {
    toggleControlPanel(false);
  }
  if (stageContent) {
    stageContent.dataset.blurred = next ? 'true' : 'false';
    // 오버레이 열림 동안 배경의 포커스 가능 요소가 탭 순서에 남지 않게 격리
    try { stageContent.inert = next; } catch (e) {}
  }
  if (modal) {
    modal.classList.toggle('hidden', !next);
    modal.classList.toggle('flex', next);
  }
  if (cmdBtn) {
    cmdBtn.dataset.active = next ? 'true' : 'false';
    cmdBtn.setAttribute('aria-expanded', String(next));
  }

  if (next && input) {
    input.value = '';
    renderCommandResults('');
    setTimeout(() => input.focus(), 40);
  } else if (!next && input && document.activeElement === input) {
    input.blur();
    if (cmdBtn) {
      try { cmdBtn.focus({ preventScroll: true }); } catch (e) { cmdBtn.focus(); }
    }
  }
}

function renderCommandResults(query) {
  const q = query.trim().toLowerCase();
  const lang = state.lang;
  const pack = t();

  const matched = SERVICES.filter((s) => {
    const nameKo = s.name.ko.toLowerCase();
    const nameEn = s.name.en.toLowerCase();
    const catKo = s.category.ko.toLowerCase();
    const catEn = s.category.en.toLowerCase();
    const descKo = s.description.ko.toLowerCase();
    const descEn = s.description.en.toLowerCase();
    const domain = s.domain.toLowerCase();
    return (
      nameKo.includes(q) ||
      nameEn.includes(q) ||
      catKo.includes(q) ||
      catEn.includes(q) ||
      descKo.includes(q) ||
      descEn.includes(q) ||
      domain.includes(q)
    );
  });

  const box = document.getElementById('cmd-results');
  if (!box) return;
  if (matched.length === 0) {
    box.innerHTML = `<div class="h-full flex items-center justify-center text-xs ui-ink-muted">${pack.searchEmpty}</div>`;
    return;
  }

  box.innerHTML = matched.map((svc) => {
    const name = svc.name[lang] || svc.name.ko;
    const category = svc.category[lang] || svc.category.ko;
    return `
      <a href="https://${escapeHtml(svc.domain)}"
         target="_blank"
         rel="noopener noreferrer"
         data-service-link
         data-svc-id="${escapeHtml(svc.id)}"
         class="cmd-result-item w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left cursor-pointer">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-8 h-8 rounded-xl svc-icon ${escapeHtml(svc.iconClass)} flex items-center justify-center shrink-0">
            ${svc.iconSvg}
          </div>
          <div class="min-w-0">
            <div class="text-sm font-semibold ui-ink truncate">${escapeHtml(name)}</div>
            <div class="text-xs font-mono ui-ink-muted truncate">${escapeHtml(svc.domain)}</div>
          </div>
        </div>
        <span class="text-[11px] ui-ink-muted whitespace-nowrap shrink-0">${escapeHtml(category)}</span>
      </a>
    `;
  }).join('');
}

function serviceFromProject(project) {
  const id = project.id === 'sundaynotification' ? 'sunday' : project.id;
  const domain = project.hostname || (() => {
    try {
      return new URL(project.url).hostname;
    } catch (e) {
      return String(project.url || '').replace(/^https?:\/\//, '');
    }
  })();
  const prev = SERVICES.find((s) => s.id === id || s.domain === domain);
  const resolved = resolveServiceStatus(project.status);
      const statusTone = resolved.tone;
      const status = resolved.label;

  const rawName = project.name;
  const candidateName = rawName && typeof rawName === 'object'
    ? { ko: rawName.ko, en: rawName.en || prev?.name?.en }
    : (typeof rawName === 'string' && rawName.trim()
      ? { ko: rawName, en: prev?.name?.en || rawName }
      : prev?.name);
  const base = {
    id,
    name: resolveLocalizedPair(candidateName, id),
    category: { ko: project.category, en: prev?.category.en || project.category },
    status,
    statusTone,
    description: { ko: project.description, en: prev?.description.en || project.description },
    domain,
    url: project.url,
    platforms: Array.isArray(project.platforms) ? project.platforms : prev?.platforms ?? ['Web'],
    tags: Array.isArray(project.tags) ? project.tags : undefined,
    shortName: project.shortName ?? undefined,
    iconClass: prev?.iconClass || 'svc-icon--default',
    iconSvg: prev?.iconSvg || FALLBACK_ICON,
    iconUrl: project.icon || prev?.iconUrl || ''
  };
  // 큐레이션 필드(shortName/tags/nodeColor)는 prev에서 보존하고, 신규 서비스는 폴백 도출
  return ensureNeuralFields(base, prev);
}

function formatKstTimestamp(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch (e) {
    return '';
  }
}

async function refreshServices(force = false) {
  try {
    const url = force ? `/projects.json?t=${Date.now()}` : '/projects.json';
    const res = await fetch(url, { cache: force ? 'no-store' : 'default' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || data.schemaVersion !== 1 || !Array.isArray(data.projects) || data.projects.length === 0) return null;
    const hasNewNameSchema = data.projects.every((p) => p?.name
      && typeof p.name === 'object'
      && typeof p.name.ko === 'string'
      && typeof p.name.en === 'string');
    if (!hasNewNameSchema) return null;

    let updatedChanged = false;
    const nextUpdatedLabel = formatKstTimestamp(data.updatedAt);
    if (nextUpdatedLabel && nextUpdatedLabel !== BIZ.updatedLabel) {
      BIZ.updatedLabel = nextUpdatedLabel;
      updatedChanged = true;
    }
    const info = {
      updatedAt: data.updatedAt ?? null,
      label: nextUpdatedLabel || BIZ.updatedLabel || '',
      count: data.projects.length,
    };

    const next = data.projects.map(serviceFromProject);
    const signature = (list) => list.map((s) => `${s.domain}:${s.name.ko}:${s.category.ko}:${s.description.ko}:${(s.tags ?? []).join(',')}`).join('|');
    const projectsChanged = signature(next) !== signature(SERVICES);
    if (!projectsChanged && !updatedChanged) return info;

    if (projectsChanged) {
      SERVICES = next;
      renderNeuralHub();
    }
    applyLanguageUI();
    return info;
  } catch (e) {
    // 빌드 시 생성된 데이터 유지
    return null;
  }
}

let coreSyncBusy = false;

// 중앙 코어 클릭: KV 최신 데이터를 즉시 재조회하고 전체 시냅스 펄스를 발화한다.
// (동기화 자체는 GitHub Actions가 전담하며, Worker에 쓰기 엔드포인트는 없다.)
async function handleCoreActivate() {
  if (coreSyncBusy) return;
  coreSyncBusy = true;
  const pack = t();
  showToast(pack.coreSyncing);
  try {
    const info = await refreshServices(true);
    if (info) {
      const graph = runtime.neuralGraph;
      if (graph) {
        graph.pulses.fireAll(graph.edges);
        if (state.viewMode === 'neural') graph.layout.reheat(0.3);
      }
      showToast(pack.coreSyncDone(info.label, info.count));
    } else {
      showToast(pack.coreSyncFailed);
    }
  } finally {
    coreSyncBusy = false;
  }
}

function trapTabFocus(container, e) {
  const focusables = [...container.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (focusables.length === 0) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

function bindEvents() {
  // 인라인 onclick/oninput/onsubmit을 제거하고 data-action 위임으로 대체 (CSP 정합성)
  document.addEventListener('click', (e) => {
    if (state.panelOpen) {
      const obsWrap = document.getElementById('obs-floating');
      const insideObs = obsWrap && e.target.closest && obsWrap.contains(e.target);
      if (!insideObs) toggleControlPanel(false);
    }
    const actionEl = e.target.closest ? e.target.closest('[data-action]') : null;
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === 'scroll-top') {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        return;
      }
      if (action === 'realtime') setRealtimeMode(true);
      else if (action === 'toggle-option') toggleOption(actionEl.dataset.option);
      else if (action === 'toggle-panel') toggleControlPanel();
      else if (action === 'toggle-search') toggleSearchDrawer();
      else if (action === 'close-search') closeCommandPalette();
      else if (action === 'set-lang') setLanguage(actionEl.dataset.lang);
      else if (action === 'copy-email') copyEmail(actionEl.dataset.email || '');
      return;
    }
    const presetBtn = e.target.closest ? e.target.closest('[data-preset-hour]') : null;
    if (presetBtn) {
      setManualHour(Number(presetBtn.dataset.presetHour));
      return;
    }
    const viewBtn = e.target.closest ? e.target.closest('[data-view-mode]') : null;
    if (viewBtn) {
      setViewMode(viewBtn.dataset.viewMode);
      return;
    }
    const chipBtn = e.target.closest ? e.target.closest('[data-category-token]') : null;
    if (chipBtn) {
      state.categoryFilter = chipBtn.dataset.categoryToken || 'all';
      renderCategoryChips();
      renderServiceGrid();
      refreshSelectionForFilters();
      return;
    }
    const serviceLink = e.target.closest ? e.target.closest('a[data-service-link]') : null;
    if (serviceLink) {
      if (serviceLink.closest('#cmd-results')) closeCommandPalette();
      notifyServiceOpen(serviceLink.dataset.svcId);
      return;
    }
  });

  const cmdModal = document.getElementById('cmd-modal');
  if (cmdModal) {
    cmdModal.addEventListener('click', (e) => {
      if (e.target === cmdModal) closeCommandPalette();
    });
  }
  const cmdInput = document.getElementById('cmd-input');
  if (cmdInput) {
    cmdInput.addEventListener('input', () => renderCommandResults(cmdInput.value));
  }
  const hubSearchInput = cacheElements().hubSearchInput;
  if (hubSearchInput) {
    hubSearchInput.addEventListener('input', () => {
      state.hubQuery = hubSearchInput.value;
      renderServiceGrid();
      refreshSelectionForFilters();
    });
  }

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    runtime.targetMouseX = e.clientX;
    runtime.targetMouseY = e.clientY;
  }, { passive: true });

  const stageWrap = cacheElements().neuralStageWrap;
  if (stageWrap && typeof ResizeObserver === 'function') {
    let resizeQueued = false;
    const ro = new ResizeObserver(() => {
      if (resizeQueued) return;
      resizeQueued = true;
      requestAnimationFrame(() => {
        resizeQueued = false;
        resizeNeuralCanvas(true);
        syncCanvasView();
      });
    });
    ro.observe(stageWrap);
  }
  window.addEventListener('resize', () => {
    resizeNeuralCanvas(true);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && state.searchOpen) {
      const modal = document.getElementById('cmd-modal');
      if (modal) trapTabFocus(modal, e);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      toggleSearchDrawer();
      return;
    }
    if (e.key === 'Escape') {
      if (state.searchOpen) {
        closeCommandPalette();
      } else if (state.panelOpen) {
        toggleControlPanel(false);
      } else if (state.selectedId !== null) {
        state.selectedId = null;
        renderInspector();
        syncCanvasView();
      }
      return;
    }
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'BUTTON' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return;
    if (ae && ae.id === 'neural-canvas') return; // 캔버스 자체 핸들러가 처리
    if (e.key === 'ArrowLeft') cycleSelection(-1);
    if (e.key === 'ArrowRight') cycleSelection(1);
  });

  try {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMqChange = (e) => {
      runtime.reducedMotion = e.matches;
      if (!e.matches) return;
      state.moveBodies = false;
      state.atmosphere = false;
      state.mouseLight = false;
      state.autoOrbit = false;
      applySkyUI();
      syncControlsUI();
      syncCanvasView();
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMqChange);
  } catch (e) {}

  document.addEventListener('visibilitychange', () => {
    runtime.lastTs = performance.now();
  });

  setInterval(() => {
    if (!state.useRealtime) return;
    const now = new Date();
    if (now.getHours() !== state.hour || now.getMinutes() !== state.minute) {
      state.hour = now.getHours();
      state.minute = now.getMinutes();
      updateTargetSkyHour();
      syncControlsUI();
    }
  }, 30000);
}

function startLoop() {
  runtime.lastTs = performance.now();
  runtime.bodyProgress = getStaticBodyProgress(state.hour, state.minute);
  runtime.displayHourFloat = state.hour + state.minute / 60;
  runtime.targetHourFloat = runtime.displayHourFloat;
  applySkyUI(runtime.displayHourFloat);

  const frame = (ts) => {
    const rawDt = Math.min(0.05, (ts - runtime.lastTs) / 1000);
    runtime.lastTs = ts;

    if (document.hidden) {
      requestAnimationFrame(frame);
      return;
    }

    let hourDiff = runtime.targetHourFloat - runtime.displayHourFloat;
    if (hourDiff > 12) hourDiff -= 24;
    if (hourDiff < -12) hourDiff += 24;
    if (Math.abs(hourDiff) > 0.002) {
      runtime.displayHourFloat = (runtime.displayHourFloat + hourDiff * Math.min(1, rawDt * 4.5) + 24) % 24;
      applySkyUI(runtime.displayHourFloat);
    } else if (runtime.displayHourFloat !== runtime.targetHourFloat) {
      runtime.displayHourFloat = runtime.targetHourFloat;
      applySkyUI(runtime.displayHourFloat);
    }

    const targetScale = (runtime.neuralRenderer && runtime.neuralRenderer.getDraggedIndex() >= 0) ? 0.4 : 1.0;
    runtime.timeScale += (targetScale - runtime.timeScale) * Math.min(1, rawDt * 10);
    if (Math.abs(runtime.timeScale - runtime.lastSonarScale) > 0.01) {
      runtime.lastSonarScale = runtime.timeScale;
      runtime.sonarRings.forEach((ring) => {
        if (typeof ring.getAnimations === 'function') {
          ring.getAnimations().forEach((anim) => {
            anim.playbackRate = runtime.timeScale;
          });
        }
      });
    }
    const scaledDt = rawDt * runtime.timeScale;
    runtime.simTime += scaledDt;

    drawSkyCanvas(scaledDt);
    updateMouseLight(scaledDt);
    updateNeural(scaledDt);

    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function init() {
  cacheElements();
  loadPreferences();
  if (!VIEW_MODES.includes(state.viewMode)) {
    state.viewMode = (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) ? 'grid' : 'neural';
  }
  try {
    runtime.reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) { /* noop */ }
  applyLanguageUI();
  renderNeuralHub();
  updateTargetSkyHour();
  bindEvents();
  startLoop();
  refreshServices();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
