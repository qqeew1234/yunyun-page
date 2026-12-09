import { formatClock, getInterpolatedSky, getStaticBodyProgress, lerp } from './hub-sky.js';
import { resolveServiceStatus } from './service-status.js';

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
    observedCount: (n) => `관측된 서비스 ${n}개`,
    orbitAria: '서비스 행성 공전 궤도',
    orbitHint: '드래그 또는 ← → 키로 궤도 탐색',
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
    syncInfo: () => `마지막 동기화: ${BIZ.updatedLabel || ''} KST · 매일 00:00 자동 갱신`,
    searchPlaceholder: '서비스 이름, 도메인으로 검색...',
    searchEmpty: '일치하는 서비스가 없습니다.',
    searchHint: '클릭하여 서비스 바로 열기',
    toastOpen: (name, domain) => `${name} (${domain}) 새 탭에서 열기`,
    toastRealtime: '실시간 하늘로 돌아갔습니다',
    toastCopied: (email) => `${email} 주소를 복사했습니다`,
    toastLangSwitched: '한국어로 전환되었습니다'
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
    observedCount: (n) => `${n} services observed`,
    orbitAria: 'Service planet orbit stage',
    orbitHint: 'Drag or press ← → keys to explore orbit',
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
    syncInfo: () => `Last synced: ${BIZ.updatedLabel || ''} KST · Auto-refreshes daily at 00:00`,
    searchPlaceholder: 'Search by service name or domain...',
    searchEmpty: 'No matching services found.',
    searchHint: 'Click to open service',
    toastOpen: (name, domain) => `Opening ${name} (${domain})`,
    toastRealtime: 'Returned to real-time sky',
    toastCopied: (email) => `Copied ${email}`,
    toastLangSwitched: 'Switched to English'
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
  syncOpen: false
};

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
    cachedEls: null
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
      autoOrbit: state.autoOrbit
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
    statusText.textContent = `${state.useRealtime ? pack.realtime : pack.manualTag} · ${clock}${tzSuffix}`;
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

  const orbitSec = document.getElementById('orbit-section');
  if (orbitSec) orbitSec.setAttribute('aria-label', pack.orbitAria);

  setText('orbit-hint', pack.orbitHint);
  setText('footer-heading', pack.footerHeading);

  const footerGrid = document.getElementById('footer-grid');
  if (footerGrid) {
    footerGrid.innerHTML = `
      <span id="footer-heading" class="block w-full text-[11px] font-semibold uppercase tracking-wider ui-ink-muted">${pack.footerHeading}</span>
      <span><span class="ui-ink-muted">${pack.bizNameLabel}</span> <strong class="font-semibold ui-ink">${escapeHtml(pack.bizNameVal)}</strong></span>
      <span aria-hidden="true" class="ui-ink-muted">·</span>
      <span><span class="ui-ink-muted">${pack.bizRegLabel}</span> <span class="font-mono">${escapeHtml(BIZ.registrationNumber || '')}</span></span>
      <span aria-hidden="true" class="ui-ink-muted">·</span>
      <span class="inline-flex items-center gap-1">
        <span class="ui-ink-muted">${pack.bizContactLabel}</span>
        <button type="button" data-action="copy-email" data-email="${escapeHtml(BIZ.email || '')}" class="footer-ghost-btn font-medium cursor-pointer">${escapeHtml(BIZ.email || '')}</button>
      </span>
    `;
  }

  const footerBottom = document.getElementById('footer-bottom');
  if (footerBottom) {
    footerBottom.innerHTML = `
      <span>${escapeHtml(pack.copyright)}</span>
      <span>${escapeHtml(typeof pack.syncInfo === 'function' ? pack.syncInfo() : pack.syncInfo)}</span>
    `;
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

  updateSkyStatusBadge();
  syncControlsUI();
}

function renderOrbitIndicators() {
  const box = document.getElementById('orbit-indicators');
  if (!box) return;
  const lang = state.lang;
  box.innerHTML = SERVICES.map((svc, idx) => {
    const name = svc.name[lang] || svc.name.ko;
    const isFront = idx === runtime.frontIndex;
    return `
      <button type="button"
              data-dot-idx="${idx}"
              aria-current="${isFront ? 'true' : 'false'}"
              aria-label="${escapeHtml(name)}"
              title="${escapeHtml(name)}"
              class="orbit-dot"><span class="orbit-dot-pip" aria-hidden="true"></span></button>
    `;
  }).join('');
}

function renderStatusIndicator(statusTone, label) {
  const tone = statusTone === 'inactive' || statusTone === 'standby' || statusTone === 'error'
    ? statusTone
    : 'active';
  const safeLabel = escapeHtml(String(label || (tone === 'active' ? '관측 중' : '비관측')));
  const inner = tone === 'active'
    ? `
      <circle class="sonar-halo" cx="12" cy="12" r="5"></circle>
      <circle class="sonar-ring" cx="12" cy="12" r="3.2" fill="none" stroke-width="1.35"></circle>
      <circle class="sonar-core" cx="12" cy="12" r="2.75"></circle>
    `
    : `
      <circle class="sonar-ring-static" cx="12" cy="12" r="6.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="3.2 2.8" stroke-linecap="round"></circle>
      <circle class="sonar-core-static" cx="12" cy="12" r="2.1" fill="currentColor"></circle>
    `;
  const indicator = `
    <span class="status-sonar" data-status="${tone}" role="img" aria-label="${safeLabel}" title="${safeLabel}">
      <svg viewBox="0 0 24 24" width="100%" height="100%" overflow="visible" aria-hidden="true">${inner}</svg>
    </span>
  `;
  if (tone === 'active') {
    return `<span class="mt-0.5 inline-flex items-center shrink-0">${indicator}</span>`;
  }
  return `
    <span class="mt-0.5 inline-flex items-center gap-1.5 shrink-0" title="${safeLabel}">
      <span class="status-lifecycle-chip" data-status="${tone}">${safeLabel}</span>
      ${indicator}
    </span>
  `;
}

function renderOrbitNodes() {
  const wrap = document.getElementById('orbit-nodes');
  if (!wrap) return;
  const pack = t();
  const lang = state.lang;

  if (runtime.frontIndex >= SERVICES.length) runtime.frontIndex = 0;

  wrap.innerHTML = SERVICES.map((svc, idx) => {
    const name = svc.name[lang] || svc.name.ko;
    const category = svc.category[lang] || svc.category.ko;
    const status = svc.status[lang] || svc.status.ko;
    const description = svc.description[lang] || svc.description.ko;
    const isFront = idx === runtime.frontIndex;

    return `
      <article
        data-idx="${idx}"
        data-svc-id="${escapeHtml(svc.id)}"
        data-status="${escapeHtml(svc.statusTone || 'active')}"
        data-front="${isFront ? 'true' : 'false'}"
        data-expanded="${runtime.expandedIndex === idx ? 'true' : 'false'}"
        ${svc.statusTone && svc.statusTone !== 'active' ? `title="${escapeHtml(status)}"` : ''}
        class="planet-node planet-card absolute left-1/2 top-1/2 w-[min(280px,calc(100vw-2rem))] sm:w-[324px] p-5 rounded-[22px] cursor-pointer">
        <div class="flex items-start justify-between gap-2.5">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-xl svc-icon ${escapeHtml(svc.iconClass)} flex items-center justify-center shrink-0">
              ${svc.iconSvg}
            </div>
            <div class="min-w-0">
              <div class="text-[11px] ui-ink-muted truncate">${escapeHtml(category)}</div>
              <h2 class="text-base font-bold ui-ink tracking-tight truncate">${escapeHtml(name)}</h2>
            </div>
          </div>
          ${renderStatusIndicator(svc.statusTone || 'active', status)}
        </div>

        <p class="planet-desc mt-3.5 text-[13px] ui-ink-sub leading-relaxed line-clamp-2 min-h-[42px]">
          ${escapeHtml(description)}
        </p>

        <div class="mt-4 pt-3.5 border-t ui-divider flex items-center justify-between gap-2">
          <div class="text-[11px] font-mono ui-ink-muted truncate">${escapeHtml(svc.domain)}</div>
          <div class="inline-flex items-center gap-2 shrink-0">
            <button type="button"
                    data-expand-idx="${idx}"
                    aria-expanded="${runtime.expandedIndex === idx ? 'true' : 'false'}"
                    aria-label="${escapeHtml(name)}"
                    class="card-expand-btn whitespace-nowrap shrink-0">${runtime.expandedIndex === idx ? pack.closeDetailBtn : pack.detailBtn}</button>
            <a href="https://${escapeHtml(svc.domain)}"
               target="_blank"
               rel="noopener noreferrer"
               data-service-link
               data-svc-id="${escapeHtml(svc.id)}"
               class="card-open-btn text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer">
              <span>${pack.openBtn}</span>
              <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" d="M7 17L17 7M7 7h10v10" />
              </svg>
            </a>
          </div>
        </div>
      </article>
    `;
  }).join('');

  runtime.cards = [...wrap.querySelectorAll('.planet-node')];
  runtime.sonarRings = [...wrap.querySelectorAll('.status-sonar .sonar-ring')];
  runtime.observedServiceCount = runtime.cards.length;
  const heroCount = document.getElementById('hero-count');
  if (heroCount) {
    heroCount.innerHTML = `<span>${pack.observedCount(runtime.observedServiceCount)}</span>`;
  }
  renderOrbitIndicators();
  updateOrbit(0, 0);
}

function cacheElements() {
  if (!runtime.cachedEls) {
    const canvas = document.getElementById('sky-canvas');
    runtime.cachedEls = {
      canvas,
      ctx: canvas ? canvas.getContext('2d') : null,
      gradEl: document.getElementById('sky-gradient'),
      lightEl: document.getElementById('mouse-light'),
      stage: document.getElementById('orbit-stage')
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

function updateOrbit(dt, rawDt = dt) {
  const stage = cacheElements().stage;
  if (!stage) return;
  if (runtime.cards.length !== SERVICES.length) {
    runtime.cards = [...stage.querySelectorAll('.planet-node')];
  }
  const cards = runtime.cards;
  const total = cards.length;
  if (total === 0) return;

  const step = (Math.PI * 2) / total;

  if (!runtime.isDragging) {
    if (runtime.targetSnapAngle !== null) {
      const diff = runtime.targetSnapAngle - runtime.orbitAngle;
      if (Math.abs(diff) < 0.015) {
        runtime.orbitAngle = runtime.targetSnapAngle;
        runtime.targetSnapAngle = null;
        runtime.orbitVelocity = 0;
        if (runtime.pendingExpandIndex !== null) {
          const arrivedIdx = runtime.pendingExpandIndex;
          runtime.pendingExpandIndex = null;
          setExpandedCard(arrivedIdx);
        }
      } else {
        runtime.orbitAngle += diff * Math.min(1, rawDt * 8.5);
      }
    } else if (Math.abs(runtime.orbitVelocity) > 0.0006) {
      runtime.orbitAngle += runtime.orbitVelocity * dt;
      runtime.orbitVelocity *= Math.pow(0.05, dt);
    } else {
      runtime.orbitVelocity = 0;
      if (state.autoOrbit && runtime.expandedIndex === null && runtime.pendingExpandIndex === null) {
        runtime.orbitAngle -= dt * 0.22;
      }
    }
  }

  const targetExpand = runtime.expandedIndex !== null ? 1 : 0;
  runtime.expandProgress += (targetExpand - runtime.expandProgress) * Math.min(1, rawDt * 7.5);
  if (Math.abs(targetExpand - runtime.expandProgress) < 0.004) {
    runtime.expandProgress = targetExpand;
  }

  const stageW = stage.clientWidth;
  const stageH = stage.clientHeight;
  const rx = Math.max(96, Math.min(stageW * 0.35, 320));
  const ry = Math.max(44, Math.min(stageH * 0.22, 78));
  const baseCardW = stageW < 640 ? Math.min(280, Math.max(200, stageW - 32)) : 324;
  const expandScale = Math.max(1, Math.min(1.68, (stageW - 16) / baseCardW));
  const activeExpandIdx = runtime.expandedIndex !== null ? runtime.expandedIndex : runtime.lastExpandedIndex;
  const p = runtime.expandProgress;

  let maxDepth = -999;
  let frontIdx = 0;

  cards.forEach((card, idx) => {
    const theta = total === 1 ? 0 : runtime.orbitAngle + idx * step;
    const x = Math.sin(theta) * rx;
    const depth = Math.cos(theta);
    const y = depth * ry;

    const norm = (depth + 1) / 2;
    const scale = total === 1 ? 1 : (0.76 + norm * 0.24);
    const opacity = total === 1 ? 1 : (0.46 + norm * 0.54);
    const zIndex = Math.round(10 + norm * 30);
    const sat = (0.78 + norm * 0.22).toFixed(2);

    const isOffline = card.dataset.status === 'error' || card.dataset.status === 'inactive';
    const baseOpacity = isOffline ? Math.max(0.76, opacity) : opacity;

    let finalX = x;
    let finalY = y;
    let finalScale = scale;
    let finalOpacity = baseOpacity;
    let finalZ = zIndex;

    if (p > 0.005 && activeExpandIdx !== null) {
      if (idx === activeExpandIdx) {
        finalX = lerp(x, 0, p);
        finalY = lerp(y, 0, p);
        finalScale = lerp(scale, expandScale, p);
        finalOpacity = lerp(baseOpacity, 1, p);
        finalZ = 60;
      } else {
        finalOpacity = lerp(baseOpacity, baseOpacity * 0.24, p);
      }
    }

    card.style.transform = `translate3d(calc(-50% + ${finalX.toFixed(1)}px), calc(-50% + ${finalY.toFixed(1)}px), 0) scale(${finalScale.toFixed(3)})`;
    card.style.opacity = finalOpacity.toFixed(3);
    card.style.zIndex = finalZ;
    card.style.filter = isOffline ? 'grayscale(0.92)' : (total === 1 ? 'none' : `saturate(${sat})`);

    if (depth > maxDepth) {
      maxDepth = depth;
      frontIdx = idx;
    }
  });

  if (frontIdx !== runtime.frontIndex) {
    runtime.frontIndex = frontIdx;
    cards.forEach((card, idx) => {
      card.dataset.front = idx === frontIdx ? 'true' : 'false';
    });
    document.querySelectorAll('[data-dot-idx]').forEach((dot) => {
      const active = Number(dot.dataset.dotIdx) === frontIdx ? 'true' : 'false';
      dot.setAttribute('aria-current', active);
    });
  }
}

function setLanguage(nextLang) {
  if ((nextLang !== 'ko' && nextLang !== 'en') || state.lang === nextLang) return;
  state.lang = nextLang;
  savePreferences();
  applyLanguageUI();
  renderOrbitNodes();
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

function setExpandedCard(idx) {
  if (typeof idx === 'number') {
    runtime.expandedIndex = idx;
    runtime.lastExpandedIndex = idx;
    runtime.pendingExpandIndex = null;
    runtime.orbitVelocity = 0;
  } else {
    runtime.expandedIndex = null;
    runtime.pendingExpandIndex = null;
  }
  document.querySelectorAll('.planet-node').forEach((card, i) => {
    card.dataset.expanded = runtime.expandedIndex === i ? 'true' : 'false';
  });
  const pack = t();
  document.querySelectorAll('[data-expand-idx]').forEach((btn) => {
    const isOpen = runtime.expandedIndex === Number(btn.dataset.expandIdx);
    btn.setAttribute('aria-expanded', String(isOpen));
    btn.textContent = isOpen ? pack.closeDetailBtn : pack.detailBtn;
  });
}

function stepOrbit(dir) {
  const step = (Math.PI * 2) / SERVICES.length;
  const base = runtime.targetSnapAngle !== null ? runtime.targetSnapAngle : runtime.orbitAngle;
  runtime.targetSnapAngle = Math.round(base / step) * step - dir * step;
  runtime.orbitVelocity = 0;
  if (runtime.expandedIndex !== null || runtime.pendingExpandIndex !== null) {
    const curIdx = runtime.expandedIndex !== null ? runtime.expandedIndex : runtime.pendingExpandIndex;
    const nextIdx = (curIdx + dir + SERVICES.length) % SERVICES.length;
    setExpandedCard(null);
    runtime.pendingExpandIndex = nextIdx;
  }
}

function rotateToPlanet(idx, expandOnArrival = false) {
  const step = (Math.PI * 2) / SERVICES.length;
  const currentItemAngle = runtime.orbitAngle + idx * step;
  const diff = -Math.atan2(Math.sin(currentItemAngle), Math.cos(currentItemAngle));
  const shouldExpand = expandOnArrival || runtime.expandedIndex !== null || runtime.pendingExpandIndex !== null;
  if (runtime.expandedIndex !== null) {
    setExpandedCard(null);
  }
  if (shouldExpand && Math.abs(diff) < 0.04) {
    runtime.orbitAngle += diff;
    runtime.targetSnapAngle = null;
    runtime.orbitVelocity = 0;
    setExpandedCard(idx);
    return;
  }
  runtime.pendingExpandIndex = shouldExpand ? idx : null;
  runtime.targetSnapAngle = runtime.orbitAngle + diff;
  runtime.orbitVelocity = 0;
}

function focusPlanet(idx, _svcId) {
  if (runtime.dragMoved) return;
  if (runtime.expandedIndex === idx) {
    setExpandedCard(null);
    return;
  }
  rotateToPlanet(idx, true);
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
  if (next && (runtime.expandedIndex !== null || runtime.pendingExpandIndex !== null)) {
    setExpandedCard(null);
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

  return {
    id,
    name: { ko: project.name, en: prev?.name.en || project.name },
    category: { ko: project.category, en: prev?.category.en || project.category },
    status,
    statusTone,
    description: { ko: project.description, en: prev?.description.en || project.description },
    domain,
    url: project.url,
    iconClass: prev?.iconClass || 'svc-icon--default',
    iconSvg: prev?.iconSvg || FALLBACK_ICON
  };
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
    if (!res.ok) return;
    const data = await res.json();
    if (!data || !Array.isArray(data.projects) || data.projects.length === 0) return;

    let updatedChanged = false;
    const nextUpdatedLabel = formatKstTimestamp(data.updatedAt);
    if (nextUpdatedLabel && nextUpdatedLabel !== BIZ.updatedLabel) {
      BIZ.updatedLabel = nextUpdatedLabel;
      updatedChanged = true;
    }

    const next = data.projects.map(serviceFromProject);
    const signature = (list) => list.map((s) => `${s.domain}:${s.name.ko}`).join('|');
    const projectsChanged = signature(next) !== signature(SERVICES);
    if (!projectsChanged && !updatedChanged) return;

    if (projectsChanged) {
      SERVICES = next;
      if (runtime.frontIndex >= SERVICES.length) runtime.frontIndex = 0;
      renderOrbitNodes();
    }
    applyLanguageUI();
  } catch (e) {
    // 빌드 시 생성된 데이터 유지
  }
}

const SYNC_API_URL = '/api/cron/sync';
const NAV_CACHE_KEY = 'yunyun_nav_projects_v1';
let syncBusy = false;

function setSyncStatus(msg, tone) {
  const el = document.getElementById('sync-status');
  if (!el) return;
  el.textContent = msg || '';
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
}

function openSyncDialog() {
  const modal = document.getElementById('sync-modal');
  if (!modal) return;
  if (state.searchOpen) closeCommandPalette();
  const stageContent = document.getElementById('main-stage-content');
  if (stageContent) {
    try { stageContent.inert = true; } catch (e) {}
  }
  state.syncOpen = true;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  const input = document.getElementById('sync-input');
  setSyncStatus('');
  if (input) {
    input.value = '';
    input.disabled = false;
    setTimeout(() => input.focus(), 40);
  }
  const submit = document.getElementById('sync-submit');
  if (submit) submit.disabled = false;
}

function closeSyncDialog() {
  const modal = document.getElementById('sync-modal');
  if (!modal) return;
  state.syncOpen = false;
  const stageContent = document.getElementById('main-stage-content');
  if (stageContent) {
    try { stageContent.inert = false; } catch (e) {}
  }
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

async function handleSyncSubmit(e) {
  e.preventDefault();
  if (syncBusy) return;
  const input = document.getElementById('sync-input');
  const submit = document.getElementById('sync-submit');
  const password = input ? input.value.trim() : '';
  if (!password) {
    setSyncStatus('비밀번호를 입력하세요.', 'err');
    if (input) input.focus();
    return;
  }

  syncBusy = true;
  if (input) input.disabled = true;
  if (submit) submit.disabled = true;
  setSyncStatus('동기화 중...');

  try {
    const res = await fetch(SYNC_API_URL, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: { Authorization: `Bearer ${password}` }
    });

    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }

    if (res.status === 401) {
      setSyncStatus('비밀번호가 올바르지 않습니다.', 'err');
      if (input) input.select();
      return;
    }
    if (!res.ok || !data || !data.ok) {
      const errMsg = (data && data.error) || `동기화 실패 (HTTP ${res.status})`;
      setSyncStatus(errMsg, 'err');
      return;
    }

    // nav.js 캐시 갱신
    try {
      const fresh = await fetch(`/projects.json?t=${Date.now()}`, { cache: 'no-store' });
      if (fresh.ok) {
        const pj = await fresh.json();
        if (pj && Array.isArray(pj.projects) && pj.projects.length > 0) {
          localStorage.setItem(NAV_CACHE_KEY, JSON.stringify({ projects: pj.projects, ts: Date.now() }));
        }
      }
    } catch {
      // ignore cache update errors
    }

    if (input) input.value = '';
    const count = typeof data.count === 'number' ? data.count : SERVICES.length;
    setSyncStatus(`완료 · ${count}개 서비스 갱신`, 'ok');
    window.dispatchEvent(new CustomEvent('yunyun:projects-synced', { detail: data }));
  } catch {
    setSyncStatus('네트워크 오류가 발생했습니다.', 'err');
  } finally {
    syncBusy = false;
    if (input) input.disabled = false;
    if (submit) submit.disabled = false;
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
      if (action === 'realtime') setRealtimeMode(true);
      else if (action === 'toggle-option') toggleOption(actionEl.dataset.option);
      else if (action === 'toggle-panel') toggleControlPanel();
      else if (action === 'toggle-search') toggleSearchDrawer();
      else if (action === 'close-search') closeCommandPalette();
      else if (action === 'close-sync') closeSyncDialog();
      else if (action === 'set-lang') setLanguage(actionEl.dataset.lang);
      else if (action === 'copy-email') copyEmail(actionEl.dataset.email || '');
      return;
    }
    const presetBtn = e.target.closest ? e.target.closest('[data-preset-hour]') : null;
    if (presetBtn) {
      setManualHour(Number(presetBtn.dataset.presetHour));
      return;
    }
    const dotBtn = e.target.closest ? e.target.closest('[data-dot-idx]') : null;
    if (dotBtn) {
      rotateToPlanet(Number(dotBtn.dataset.dotIdx));
      return;
    }
    const serviceLink = e.target.closest ? e.target.closest('a[data-service-link]') : null;
    if (serviceLink) {
      if (serviceLink.closest('#cmd-results')) closeCommandPalette();
      notifyServiceOpen(serviceLink.dataset.svcId);
      return;
    }
    const expandBtn = e.target.closest ? e.target.closest('[data-expand-idx]') : null;
    if (expandBtn) {
      focusPlanet(Number(expandBtn.dataset.expandIdx));
      return;
    }
    const card = e.target.closest ? e.target.closest('.planet-node') : null;
    if (card) {
      focusPlanet(Number(card.dataset.idx), card.dataset.svcId);
    }
  });

  const cmdModal = document.getElementById('cmd-modal');
  if (cmdModal) {
    cmdModal.addEventListener('click', (e) => {
      if (e.target === cmdModal) closeCommandPalette();
    });
  }
  const syncModal = document.getElementById('sync-modal');
  if (syncModal) {
    syncModal.addEventListener('click', (e) => {
      if (e.target === syncModal) closeSyncDialog();
    });
  }
  const cmdInput = document.getElementById('cmd-input');
  if (cmdInput) {
    cmdInput.addEventListener('input', () => renderCommandResults(cmdInput.value));
  }
  const syncForm = document.getElementById('sync-form');
  if (syncForm) {
    syncForm.addEventListener('submit', handleSyncSubmit);
  }
  const orbitNodes = document.getElementById('orbit-nodes');
  if (orbitNodes) {
    orbitNodes.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'mouse' && e.target.closest && e.target.closest('.planet-node')) {
        runtime.hoveringCard = true;
      }
    });
    orbitNodes.addEventListener('pointerout', (e) => {
      if (e.pointerType !== 'mouse') return;
      const related = e.relatedTarget;
      if (!related || !related.closest || !related.closest('.planet-node')) {
        runtime.hoveringCard = false;
      }
    });
  }

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    runtime.targetMouseX = e.clientX;
    runtime.targetMouseY = e.clientY;
  }, { passive: true });

  const coreBtn = document.getElementById('orbit-core-btn');
  if (coreBtn) {
    coreBtn.addEventListener('click', () => {
      if (runtime.dragMoved) return;
      openSyncDialog();
    });
    coreBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openSyncDialog();
      }
    });
  }

  const stage = document.getElementById('orbit-stage');
  if (stage) {
    stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, a')) return;
      runtime.isDragging = true;
      runtime.dragMoved = false;
      runtime.dragStartX = e.clientX;
      runtime.lastDragX = e.clientX;
    });

    window.addEventListener('pointermove', (e) => {
      if (!runtime.isDragging) return;
      if (!runtime.dragMoved && Math.abs(e.clientX - runtime.dragStartX) > 6) {
        runtime.dragMoved = true;
        runtime.targetSnapAngle = null;
        if (runtime.expandedIndex !== null || runtime.pendingExpandIndex !== null) setExpandedCard(null);
        runtime.lastDragX = e.clientX;
      }
      if (!runtime.dragMoved) return;
      const dx = e.clientX - runtime.lastDragX;
      runtime.orbitAngle += dx * 0.0068;
      runtime.orbitVelocity = dx * 0.34;
      runtime.lastDragX = e.clientX;
    });

    const endDrag = () => {
      if (!runtime.isDragging) return;
      runtime.isDragging = false;
      if (runtime.dragMoved) {
        setTimeout(() => { runtime.dragMoved = false; }, 60);
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  document.addEventListener('pointerdown', (e) => {
    if (
      (runtime.expandedIndex !== null || runtime.pendingExpandIndex !== null) &&
      !(e.target && e.target.closest && (e.target.closest('.planet-card') || e.target.closest('#orbit-indicators')))
    ) {
      setExpandedCard(null);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && state.searchOpen) {
      const modal = document.getElementById('cmd-modal');
      if (modal) trapTabFocus(modal, e);
      return;
    }
    if (e.key === 'Tab' && state.syncOpen) {
      const modal = document.getElementById('sync-modal');
      if (modal) trapTabFocus(modal, e);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      toggleSearchDrawer();
      return;
    }
    if (e.key === 'Escape') {
      if (state.syncOpen) {
        closeSyncDialog();
      } else if (state.searchOpen) {
        closeCommandPalette();
      } else if (runtime.expandedIndex !== null) {
        setExpandedCard(null);
      } else if (state.panelOpen) {
        toggleControlPanel(false);
      }
      return;
    }
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    if (e.key === 'ArrowLeft') stepOrbit(-1);
    if (e.key === 'ArrowRight') stepOrbit(1);
  });

  try {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMqChange = (e) => {
      if (!e.matches) return;
      state.moveBodies = false;
      state.atmosphere = false;
      state.mouseLight = false;
      state.autoOrbit = false;
      applySkyUI();
      syncControlsUI();
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMqChange);
  } catch (e) {}

  window.addEventListener('yunyun:projects-synced', () => {
    refreshServices(true);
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

    const targetScale = (runtime.hoveringCard || runtime.expandedIndex !== null) ? 0.1 : 1.0;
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
    updateOrbit(scaledDt, rawDt);

    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function init() {
  cacheElements();
  loadPreferences();
  applyLanguageUI();
  renderOrbitNodes();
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
