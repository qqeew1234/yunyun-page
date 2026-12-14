import { resolveServiceStatus } from './service-status.js';
// Three.js 씬은 동적 import로 분리한다 (첫 페인트/상호작용을 블로킹하지 않음)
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
    neuralStatus: (n) => `${n} NODES ONLINE`,
    coreBadgeLabel: '최신 데이터 새로 불러오기',
    eyebrow: 'SERVICE HUB',
    heroTitle: '윤윤의 웹 서비스와 앱',
    heroDescPrefix: '윤윤이 직접 만들고 운영하는 서비스를 ',
    heroDescSuffix: '에서 한눈에 확인하고 실행하세요.',
    observedCount: (n) => `${n}개 서비스`,
    orbitAria: '서비스 행성 공전 궤도',
    orbitHint: '드래그 또는 ← → 키로 궤도 탐색',
    viewGalaxy: '뉴럴 은하',
    viewGrid: '관계 그리드',
    categoryAll: '전체',
    hubSearchPlaceholder: '이름·도메인·태그로 검색...',
    hubAria: '서비스 뉴럴 맵',
    hubHint: '빈 공간 드래그로 은하 회전 · 휠 줌 · 노드 클릭 또는 ← → 키로 탐색 · 중앙 로고 = 최신 데이터 조회',
    canvasAria: '서비스 뉴럴 은하. 빈 공간을 드래그해 은하를 회전하고 휠로 확대할 수 있습니다. 방향키로 서비스를 선택하고 Enter로 열 수 있습니다. 중앙 로고는 최신 데이터를 다시 불러옵니다.',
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
    toastCopied: (email) => `${email} 주소를 복사했습니다`,
    toastLangSwitched: '한국어로 전환되었습니다',
    coreSyncing: '최신 서비스 목록 조회 중...',
    coreSyncDone: (label, count) => `최신 동기화 완료 · ${label} · 서비스 ${count}개 온라인`,
    coreSyncFailed: '최신 목록 조회에 실패했습니다'
  },
  en: {
    docTitle: 'YunYun · Service Hub',
    brandTitle: 'YunYun',
    langBtnLabel: '한글',
    langBtnTitle: 'Switch to Korean',
    searchBtnLabel: 'FIND',
    searchBtnTitle: 'Quick Search',
    neuralStatus: (n) => `${n} NODES ONLINE`,
    coreBadgeLabel: 'Refresh latest data',
    eyebrow: 'SERVICE HUB',
    heroTitle: 'Web Services & Apps by YunYun',
    heroDescPrefix: 'Explore and launch services built and operated by YunYun on ',
    heroDescSuffix: '.',
    observedCount: (n) => `${n} services`,
    orbitAria: 'Service planet orbit stage',
    orbitHint: 'Drag or press ← → keys to explore orbit',
    viewGalaxy: 'Neural Galaxy',
    viewGrid: 'Relation Grid',
    categoryAll: 'All',
    hubSearchPlaceholder: 'Search by name, domain, or tag...',
    hubAria: 'Service neural map',
    hubHint: 'Drag empty space to orbit · scroll to zoom · click a node or ← → to explore · center logo = refresh',
    canvasAria: 'Service neural galaxy. Drag empty space to orbit the galaxy and scroll to zoom. Use arrow keys to select a service and Enter to open it. The center logo refreshes the latest services.',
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
    toastCopied: (email) => `Copied ${email}`,
    toastLangSwitched: 'Switched to English',
    coreSyncing: 'Fetching the latest services...',
    coreSyncDone: (label, count) => `Synced · ${label} · ${count} services online`,
    coreSyncFailed: 'Failed to fetch the latest services'
  }
};

const state = {
  lang: 'ko',
  searchOpen: false,
  viewMode: 'galaxy',
  categoryFilter: 'all',
  hubQuery: '',
  selectedId: null
};

const VIEW_MODES = ['galaxy', 'grid'];

const runtime = {
  lastTs: 0,
  cosmicScene: null,
  observedServiceCount: SERVICES.length,
  timeScale: 1,
  simTime: 0,
  cachedEls: null,
  neuralGraph: null,
  neuralSignature: '',
  neuralRenderer: null,
  galaxyTime: 0,
  reducedMotion: false,
  coreImage: null,
  hoveredServiceId: null,
  dwellServiceId: null,
  hoverDwellTimer: null,
  inspectorCloseTimer: null,
  inspectorRenderedId: null,
  inspectorPinned: false
};

const INSPECTOR_ZOOM_SCALE = 1.12;
const INSPECTOR_CLOSE_MS = 320;

function clearHoverZoom({ restoreZoom = true } = {}) {
  runtime.dwellServiceId = null;
  if (restoreZoom && runtime.cosmicScene) {
    runtime.cosmicScene.clearHoverZoom();
  }
}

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
    // 기본 뷰는 뉴럴 은하로 고정 (저장된 viewMode는 읽지 않는다)
  } else {
    try {
      const browserLang = (navigator.language || '').toLowerCase();
      if (browserLang && !browserLang.startsWith('ko')) {
        state.lang = 'en';
      }
    } catch (e) {}
  }
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      runtime.reducedMotion = true;
    }
  } catch (e) {}
}

function savePreferences() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      lang: state.lang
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

function updateNeuralStatusBadge() {
  const pack = t();
  const badgeEl = document.getElementById('neural-status-badge');
  const statusText = document.getElementById('neural-status-text');
  const statusSync = document.getElementById('neural-status-sync');
  const statusPulse = document.getElementById('neural-status-pulse');
  const count = typeof runtime.observedServiceCount === 'number'
    ? runtime.observedServiceCount
    : SERVICES.length;
  if (statusText) {
    statusText.textContent = pack.neuralStatus(count);
  }
  const syncShort = formatSyncShort(BIZ.updatedLabel);
  if (statusSync) {
    statusSync.textContent = syncShort ? ` · SYNC ${syncShort}` : ' · NEURAL SYNC';
  }
  if (badgeEl) {
    badgeEl.title = typeof pack.syncInfo === 'function' ? pack.syncInfo() : String(pack.syncInfo || '');
  }
  if (statusPulse) {
    statusPulse.dataset.tone = 'live';
  }
}

function applyLanguageUI() {
  const pack = t();
  document.documentElement.lang = state.lang;
  document.title = pack.docTitle;

  setText('brand-title', pack.brandTitle);
  const coreBadgeEl = document.getElementById('core-badge');
  if (coreBadgeEl) coreBadgeEl.setAttribute('aria-label', pack.coreBadgeLabel);
  setText('cmd-trigger-label', pack.searchBtnLabel);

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

  const viewLabels = { galaxy: pack.viewGalaxy, grid: pack.viewGrid };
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
  updateNeuralStatusBadge();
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
    onHover: (id) => {
      if (id === runtime.hoveredServiceId) return;
      runtime.hoveredServiceId = id;
      runtime.dwellServiceId = id;
      if (id && state.viewMode === 'galaxy') {
        // 카드 확대와 3D 은하 뷰 확대를 지연 없이 완전히 같은 프레임에서 동시 시작
        if (runtime.cosmicScene) runtime.cosmicScene.setHoverZoom(id);
      } else {
        clearHoverZoom({ restoreZoom: true });
      }
      syncCanvasView();
      renderInspector();
    },
    onCycle: (dir) => cycleSelection(dir),
    onDismiss: () => {
      clearHoverZoom({ restoreZoom: true });
      runtime.inspectorPinned = false;
      runtime.hoveredServiceId = null;
      syncCanvasView();
      renderInspector();
      if (runtime.neuralRenderer) runtime.neuralRenderer.draw(runtime.simTime);
    },
    onJumpEdge: (edge) => jumpSelection(edge),
    onActivateSelected: () => activateSelectedService(),
    onCoreActivate: () => { handleCoreActivate(); },
    onOrbitStart: () => {
      clearHoverZoom({ restoreZoom: false });
      runtime.hoveredServiceId = null;
      renderInspector();
      if (runtime.cosmicScene) runtime.cosmicScene.orbitStart();
    },
    onOrbit: (dx, dy) => { if (runtime.cosmicScene) runtime.cosmicScene.orbitBy(dx, dy); },
    onOrbitEnd: (vx, vy) => { if (runtime.cosmicScene) runtime.cosmicScene.orbitEnd(vx, vy); },
    onZoom: (deltaY) => { if (runtime.cosmicScene) runtime.cosmicScene.zoomBy(deltaY); },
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
  const visibleIds = new Set(filteredHubServices().map((s) => s.id));
  const previewId = runtime.hoveredServiceId || (runtime.inspectorPinned ? state.selectedId : null);
  renderer.setView({
    services: graph.services,
    edges: graph.edges,
    layout: graph.layout,
    pulses: graph.pulses.pulses,
    selectedId: state.selectedId,
    previewId,
    visibleIds,
    lang: state.lang,
    reducedMotion: runtime.reducedMotion,
    coreImage: runtime.coreImage,
    legacyEdges: !runtime.cosmicScene,
    projectedNodes: (runtime.cosmicScene && state.viewMode === 'galaxy') ? runtime.cosmicScene.projectedNodes : null,
    coreScreen: (runtime.cosmicScene && state.viewMode === 'galaxy') ? runtime.cosmicScene.coreScreen : null,
  });
  if (runtime.cosmicScene) {
    runtime.cosmicScene.setFocus({
      activeId: previewId,
      // 기본 선택만으로는 강조하지 않고, 핀된(키보드/터치) 선택만 고휘도 강조한다
      selectedId: runtime.inspectorPinned ? state.selectedId : null,
      visibleIds,
    });
  }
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
  const projectedMode = !!runtime.cosmicScene && state.viewMode === 'galaxy';
  if (!projectedMode && (changed || forceSeparation)) {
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

function getUsableViewportRect() {
  const winW = window.innerWidth || 1;
  const winH = window.innerHeight || 1;
  const header = document.getElementById('top-nav-header');
  const toolbar = document.querySelector('.hub-toolbar');
  const footer = document.querySelector('footer.ui-dock-bottom');
  const top = Math.max(
    header ? header.getBoundingClientRect().bottom : 0,
    toolbar ? toolbar.getBoundingClientRect().bottom : 0,
  );
  const bottom = footer ? footer.getBoundingClientRect().top : winH;
  const height = Math.max(180, bottom - top);
  return { left: 0, top, width: winW, height };
}

function positionInspector(id, anchor = null) {
  const el = cacheElements().serviceInspector;
  const stage = cacheElements().neuralStageWrap;
  const graph = runtime.neuralGraph;
  if (!el || el.hidden || !stage || !graph || !id) return;
  const projected = runtime.cosmicScene?.getProjected?.(id) ?? null;
  const node = graph.layout.nodeById(id);
  const stageW = stage.clientWidth || window.innerWidth;
  const stageH = stage.clientHeight || window.innerHeight;
  const usable = getUsableViewportRect();
  const x = anchor?.x ?? projected?.x ?? (node ? node.x * stageW : stageW / 2);
  const y = anchor?.y ?? projected?.y ?? (node ? node.y * stageH : stageH / 2);
  const pad = 16;
  const topBound = Math.max(pad, usable.top + 10);
  const bottomBound = Math.min(stageH - pad, usable.top + usable.height - 10);
  const gap = 26;
  // 처음부터 최대 확대 크기 기준으로 좌/우·상/하 방향을 고정해 확대 도중 카드가 반대편으로 점프하지 않게 한다
  const baseW = el.offsetWidth;
  const baseH = el.offsetHeight;
  const maxW = baseW * INSPECTOR_ZOOM_SCALE;
  const maxH = baseH * INSPECTOR_ZOOM_SCALE;
  const placeRight = x + gap + maxW <= stageW - pad;
  const placeBelow = y + gap + maxH <= bottomBound;
  const originX = placeRight ? 'left' : 'right';
  const originY = placeBelow ? 'top' : 'bottom';
  el.style.transformOrigin = `${originX} ${originY}`;
  // transform-origin 기준으로 확대해도 헤더·푸터 및 경계 밖으로 나가지 않게 좌상단 좌표를 계산
  const extraW = maxW - baseW;
  const extraH = maxH - baseH;
  const rawLeft = placeRight ? x + gap : x - gap - baseW;
  const rawTop = placeBelow ? y + gap : y - gap - baseH;
  const minLeft = placeRight ? pad : pad + extraW;
  const maxLeft = placeRight ? Math.max(pad, stageW - maxW - pad) : Math.max(pad, stageW - baseW - pad);
  const minTop = placeBelow ? topBound : topBound + extraH;
  const maxTop = placeBelow ? Math.max(topBound, bottomBound - maxH) : Math.max(topBound, bottomBound - baseH);
  el.style.left = `${Math.min(Math.max(rawLeft, minLeft), maxLeft)}px`;
  el.style.top = `${Math.min(Math.max(rawTop, minTop), maxTop)}px`;
}

function renderInspector(anchor = null) {
  const el = cacheElements().serviceInspector;
  const graph = runtime.neuralGraph;
  if (!el || !graph) return;
  const id = runtime.hoveredServiceId || (runtime.inspectorPinned ? state.selectedId : null);

  if (!id) {
    if (el.hidden) return;
    el.dataset.open = 'false';
    if (runtime.reducedMotion) {
      el.hidden = true;
      runtime.inspectorRenderedId = null;
      return;
    }
    if (!runtime.inspectorCloseTimer) {
      runtime.inspectorCloseTimer = setTimeout(() => {
        runtime.inspectorCloseTimer = null;
        if (el.dataset.open !== 'true') {
          el.hidden = true;
          runtime.inspectorRenderedId = null;
        }
      }, INSPECTOR_CLOSE_MS);
    }
    return;
  }

  if (runtime.inspectorCloseTimer) {
    clearTimeout(runtime.inspectorCloseTimer);
    runtime.inspectorCloseTimer = null;
  }
  const pack = t();
  const svc = graph.services.find((s) => s.id === id) ?? null;
  if (!svc) {
    el.dataset.open = 'false';
    el.hidden = true;
    runtime.inspectorRenderedId = null;
    return;
  }

  const wasHidden = el.hidden;
  if (runtime.inspectorRenderedId !== id || wasHidden) {
    runtime.inspectorRenderedId = id;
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
  }

  if (wasHidden) {
    el.dataset.open = 'false';
    el.hidden = false;
    positionInspector(id, anchor);
    // 첫 프레임에 축소 상태(scale 0.62, opacity 0)를 확정한 뒤 다음 프레임에 한 번에 부드럽게 확대
    requestAnimationFrame(() => {
      if (runtime.inspectorRenderedId === id && (runtime.hoveredServiceId === id || (runtime.inspectorPinned && state.selectedId === id))) {
        el.dataset.open = 'true';
      }
    });
  } else {
    positionInspector(id, anchor);
    el.dataset.open = 'true';
  }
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
  const mode = state.viewMode || 'galaxy';
  const els = cacheElements();
  if (els.neuralLayout) els.neuralLayout.hidden = mode === 'grid';
  if (els.serviceGrid) els.serviceGrid.hidden = mode !== 'grid';
  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    const on = btn.dataset.viewMode === mode;
    btn.setAttribute('aria-pressed', String(on));
    btn.classList.toggle('hub-view-on', on);
  });
  if (mode === 'grid') {
    clearHoverZoom({ restoreZoom: true });
    runtime.hoveredServiceId = null;
    renderInspector();
  }
  if (runtime.cosmicScene) {
    runtime.cosmicScene.setFilamentsVisible(mode !== 'grid');
  }
  if (mode !== 'grid') {
    requestAnimationFrame(() => {
      resizeNeuralCanvas(true);
      syncCosmicSize();
      syncCanvasView();
      if (runtime.neuralRenderer) runtime.neuralRenderer.draw(runtime.simTime);
    });
  }
}

function renderNeuralHub() {
  buildNeuralGraph();
  if (runtime.cosmicScene && runtime.neuralGraph) {
    runtime.cosmicScene.setGraph({
      services: runtime.neuralGraph.services,
      edges: runtime.neuralGraph.edges,
    });
  }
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
  if (runtime.cosmicScene) runtime.cosmicScene.focusNode(id);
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
  applyViewVisibility();
}

function updateNeural(dt) {
  const graph = runtime.neuralGraph;
  const renderer = runtime.neuralRenderer;
  if (!graph || !renderer || !renderer.view) return;
  if (state.viewMode === 'grid') return;
  const reduced = runtime.reducedMotion;
  renderer.view.reducedMotion = reduced;
  renderer.view.selectedId = state.selectedId;
  renderer.view.visibleIds = new Set(filteredHubServices().map((s) => s.id));

  if (runtime.cosmicScene && state.viewMode === 'galaxy') {
    // 3D 은하 앵커를 투영해 2D 노드 위치로 사용 (cosmic 루프가 매 프레임 갱신)
    renderer.view.projectedNodes = runtime.cosmicScene.projectedNodes;
    renderer.view.coreScreen = runtime.cosmicScene.coreScreen;
    renderer.view.legacyEdges = false;
    const badge = cacheElements().coreBadge;
    if (badge) {
      const cs = runtime.cosmicScene.coreScreen;
      if (cs.behind) {
        badge.style.display = 'none';
      } else {
        badge.style.display = '';
        badge.style.transform = `translate(${cs.x.toFixed(1)}px, ${cs.y.toFixed(1)}px) translate(-50%, -50%) scale(${cs.scale.toFixed(3)})`;
      }
    }
    renderer.draw(runtime.simTime);
    return;
  }

  // WebGL 폴백: 2D 나선 레이아웃으로 그린다
  const draggedIdx = renderer.getDraggedIndex();
  if (!reduced) runtime.galaxyTime += dt;
  graph.layout.stepGalaxy(dt, runtime.galaxyTime, draggedIdx);
  graph.pulses.update(dt, graph.edges, !reduced);
  renderer.view.pulses = graph.pulses.pulses;
  renderer.view.projectedNodes = null;
  renderer.view.coreScreen = null;
  renderer.view.legacyEdges = true;
  const legacyBadge = cacheElements().coreBadge;
  if (legacyBadge) legacyBadge.style.display = 'none';
  renderer.draw(runtime.simTime);
}

function cacheElements() {
  if (!runtime.cachedEls) {
    runtime.cachedEls = {
      cosmicCanvas: document.getElementById('cosmic-canvas'),
      coreBadge: document.getElementById('core-badge'),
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

function toggleSearchDrawer(forceState) {
  const next = typeof forceState === 'boolean' ? forceState : !state.searchOpen;
  if (next && !state.searchOpen) {
    runtime.prevFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  state.searchOpen = next;
  const modal = document.getElementById('cmd-modal');
  const stageContent = document.getElementById('main-stage-content');
  const input = document.getElementById('cmd-input');
  const cmdBtn = document.getElementById('cmd-trigger-btn');

  if (stageContent) {
    stageContent.dataset.blurred = next ? 'true' : 'false';
    // 오버레이 열림 동안 배경의 포커스 가능 요소가 탭 순서에 남지 않게 격리
    try { stageContent.inert = next; } catch (e) {}
  }
  const neuralLayoutEl = cacheElements().neuralLayout;
  if (neuralLayoutEl) {
    neuralLayoutEl.dataset.blurred = next ? 'true' : 'false';
    try { neuralLayoutEl.inert = next; } catch (e) {}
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
  } else if (!next) {
    if (input && document.activeElement === input) input.blur();
    const returnTarget = cmdBtn || runtime.prevFocusEl;
    runtime.prevFocusEl = null;
    if (returnTarget && document.contains(returnTarget)) {
      try { returnTarget.focus({ preventScroll: true }); } catch (e) { returnTarget.focus(); }
    }
  }
}

function closeCommandPalette() {
  if (state.searchOpen) toggleSearchDrawer(false);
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
         class="cmd-result-item w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-[6px] text-left cursor-pointer">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-8 h-8 rounded-[6px] svc-icon ${escapeHtml(svc.iconClass)} flex items-center justify-center shrink-0">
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
        if (state.viewMode === 'galaxy') graph.layout.reheat(0.3);
      }
      if (runtime.cosmicScene) runtime.cosmicScene.pulseCore();
      const badge = cacheElements().coreBadge;
      if (badge) {
        badge.classList.remove('core-badge-pulse');
        void badge.offsetWidth;
        badge.classList.add('core-badge-pulse');
        setTimeout(() => badge.classList.remove('core-badge-pulse'), 650);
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
    const actionEl = e.target.closest ? e.target.closest('[data-action]') : null;
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === 'scroll-top') {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        return;
      }
      if (action === 'toggle-search') toggleSearchDrawer();
      else if (action === 'close-search') closeCommandPalette();
      else if (action === 'core-refresh') handleCoreActivate();
      else if (action === 'set-lang') setLanguage(actionEl.dataset.lang);
      else if (action === 'copy-email') copyEmail(actionEl.dataset.email || '');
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
  const coreBadge = cacheElements().coreBadge;
  if (coreBadge) {
    coreBadge.addEventListener('wheel', (e) => {
      if (!runtime.cosmicScene || state.viewMode !== 'galaxy') return;
      e.preventDefault();
      runtime.cosmicScene.zoomBy(e.deltaY);
    }, { passive: false });
  }

  const stageWrap = cacheElements().neuralStageWrap;
  if (stageWrap && typeof ResizeObserver === 'function') {
    let resizeQueued = false;
    const ro = new ResizeObserver(() => {
      if (resizeQueued) return;
      resizeQueued = true;
      requestAnimationFrame(() => {
        resizeQueued = false;
        resizeNeuralCanvas(true);
        syncCosmicSize();
        syncCanvasView();
      });
    });
    ro.observe(stageWrap);
  }
  window.addEventListener('resize', () => {
    resizeNeuralCanvas(true);
    syncCosmicSize();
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
      } else if (state.selectedId !== null || runtime.hoveredServiceId !== null) {
        state.selectedId = null;
        runtime.hoveredServiceId = null;
        runtime.inspectorPinned = false;
        clearHoverZoom({ restoreZoom: true });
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
      if (runtime.cosmicScene) runtime.cosmicScene.setReducedMotion(e.matches);
      syncCanvasView();
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMqChange);
  } catch (e) {}

  document.addEventListener('visibilitychange', () => {
    runtime.lastTs = performance.now();
    if (runtime.cosmicScene) runtime.cosmicScene.setPaused(document.hidden);
  });
}

async function initCosmicScene() {
  const canvas = cacheElements().cosmicCanvas;
  if (!canvas || runtime.cosmicScene || runtime.cosmicLoading) return;
  runtime.cosmicLoading = true;
  try {
    const { CosmicNeuralScene } = await import('./cosmic/CosmicNeuralScene.js');
    const scene = new CosmicNeuralScene(canvas, { reducedMotion: runtime.reducedMotion });
    runtime.cosmicScene = scene;
    syncCosmicSize();
    if (runtime.neuralGraph) {
      scene.setGraph({
        services: runtime.neuralGraph.services,
        edges: runtime.neuralGraph.edges,
      });
      scene.setGalaxyVisible(state.viewMode !== 'grid');
    }
    syncCanvasView();
    scene.start();
  } catch (e) {
    // WebGL 실패 시 2D 레거시 시냅스로 폴백한다
    console.warn('[cosmic] Three.js 초기화에 실패해 레거시 렌더링으로 폴백합니다.', e);
    runtime.cosmicScene = null;
    syncCanvasView();
  } finally {
    runtime.cosmicLoading = false;
  }
}

function syncCosmicSize() {
  const scene = runtime.cosmicScene;
  if (!scene) return;
  // 풀스크린 100vw×100vh 통합 좌표계 + 상단 툴바~하단 푸터 가용 영역 기준 프레이밍
  scene.resize(window.innerWidth, window.innerHeight, getUsableViewportRect());
}

function startLoop() {
  runtime.lastTs = performance.now();

  const frame = (ts) => {
    const rawDt = Math.min(0.05, (ts - runtime.lastTs) / 1000);
    runtime.lastTs = ts;

    if (document.hidden) {
      requestAnimationFrame(frame);
      return;
    }

    const targetScale = (runtime.neuralRenderer && runtime.neuralRenderer.getDraggedIndex() >= 0) ? 0.4 : 1.0;
    runtime.timeScale += (targetScale - runtime.timeScale) * Math.min(1, rawDt * 10);
    const scaledDt = rawDt * runtime.timeScale;
    runtime.simTime += scaledDt;

    updateNeural(scaledDt);

    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function init() {
  cacheElements();
  loadPreferences();
  // 기본 뷰는 뉴럴 은하로 고정한다 (모바일 포함). 관계 그리드는 탭으로 전환 가능.
  state.viewMode = 'galaxy';
  try {
    runtime.reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) { /* noop */ }
  initCosmicScene();
  applyLanguageUI();
  renderNeuralHub();
  bindEvents();
  startLoop();
  refreshServices();
  window.addEventListener('beforeunload', () => {
    if (runtime.cosmicScene) runtime.cosmicScene.dispose();
    if (runtime.neuralRenderer?.detach) runtime.neuralRenderer.detach();
  }, { once: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

