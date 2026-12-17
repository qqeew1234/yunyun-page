import { resolveServiceStatus } from './service-status.js';
import {
  collectPrimaryCategoryTokens,
  ensureNeuralFields,
  resolveLocalizedPair,
  visibleServices,
} from './neural-hub/adapter.js';

const PREFS_KEY = 'yunyun_hub_prefs_v1';
const SCHEME_KEY = 'color-scheme';

let SERVICES = [];
try {
  SERVICES = JSON.parse(document.getElementById('services-data')?.textContent || '[]').map((s) =>
    ensureNeuralFields(s)
  );
} catch {
  SERVICES = [];
}

let BIZ = {};
try {
  BIZ = JSON.parse(document.getElementById('biz-data')?.textContent || '{}');
} catch {
  BIZ = {};
}

// 번들 데이터의 기준 시각. KV 페이로드가 이보다 오래됐으면 자동 동기화에서 역행 적용하지 않는다.
let appliedUpdatedAt = typeof BIZ.updatedAt === 'string' ? BIZ.updatedAt : '';

const I18N = {
  ko: {
    docTitle: '윤윤 · 서비스 허브',
    brandTitle: '윤윤',
    heroTitle: '윤윤의 웹 서비스',
    heroDesc: () => '직접 만들고 운영하는 서비스를 한곳에 모았습니다.',
    allCategory: '전체',
    searchPlaceholder: '서비스 이름, 도메인, 태그 검색...',
    searchAriaLabel: '서비스 검색',
    langGroupLabel: '언어 선택',
    directoryLabel: '서비스 목록',
    categoryFilterLabel: '카테고리 필터',
    paginationLabel: '페이지 탐색',
    skipLink: '본문 바로가기',
    openLabel: '열기',
    emptyTitle: '일치하는 서비스가 없습니다.',
    emptyReset: '필터 초기화',
    syncLabel: (n) => `${n}개 운영 중`,
    syncTimeLabel: (short) => `· 동기화 ${short}`,
    syncTitle: (label) => `클릭하여 최신 서비스 목록 새로고침 (마지막 동기화: ${label})`,
    syncing: '최신 서비스 목록을 확인하는 중...',
    syncDone: (n) => `최신 동기화 완료 (${n}개 서비스)`,
    syncFail: '목록을 불러오지 못했습니다. 잠시 후 다시 시도하세요.',
    copied: (email) => `${email} 주소를 복사했습니다.`,
    copyFail: '주소 복사에 실패했습니다. 직접 입력해 주세요.',
    bizNameLabel: '상호',
    bizRegLabel: '사업자등록번호',
    bizContactLabel: '문의',
    themeLabel: '테마 전환',
    prevPage: '이전',
    nextPage: '다음',
    privacyLabel: '개인정보처리방침',
    termsLabel: '이용약관',
  },
  en: {
    docTitle: 'YunYun · Service Hub',
    brandTitle: 'YunYun',
    heroTitle: 'Services by YunYun',
    heroDesc: () => 'Web services built and operated by YunYun.',
    allCategory: 'All',
    searchPlaceholder: 'Search name, domain, tag...',
    searchAriaLabel: 'Search services',
    langGroupLabel: 'Language selection',
    directoryLabel: 'Service directory',
    categoryFilterLabel: 'Category filter',
    paginationLabel: 'Pagination',
    skipLink: 'Skip to content',
    openLabel: 'Open',
    emptyTitle: 'No matching services found.',
    emptyReset: 'Reset filters',
    syncLabel: (n) => `${n} live`,
    syncTimeLabel: (short) => `· Synced ${short}`,
    syncTitle: (label) => `Click to refresh service directory (last synced: ${label})`,
    syncing: 'Checking for latest services...',
    syncDone: (n) => `Synced (${n} services)`,
    syncFail: 'Could not refresh the directory. Try again shortly.',
    copied: (email) => `Copied ${email} to clipboard.`,
    copyFail: 'Copy failed. Please type the address manually.',
    bizNameLabel: 'Entity',
    bizRegLabel: 'Reg. No.',
    bizContactLabel: 'Contact',
    themeLabel: 'Toggle color theme',
    prevPage: 'Prev',
    nextPage: 'Next',
    privacyLabel: 'Privacy Policy',
    termsLabel: 'Terms of Service',
  },
};

const CARD_MIN_HEIGHT = 156;
const GRID_GAP = 12;
const PAGINATION_RESERVE = 64;

const state = {
  lang: document.documentElement.lang === 'en' ? 'en' : 'ko',
  category: null,
  query: '',
  page: 1,
  pageSize: 8,
  syncing: false,
};

function computeAdaptivePageSize() {
  if (window.innerWidth < 768) {
    return Infinity;
  }
  const section = document.querySelector('.ed-directory-section');
  const controls = document.querySelector('.ed-controls');
  if (!section || !controls) return 8;

  const paginationEl = document.getElementById('ed-pagination');
  const paginationHeight =
    paginationEl && !paginationEl.hidden && paginationEl.offsetHeight > 0
      ? paginationEl.offsetHeight
      : PAGINATION_RESERVE;

  let cardHeight = CARD_MIN_HEIGHT;
  const items = document.querySelectorAll('#ed-service-list .ed-row-item');
  for (const item of items) {
    const h = item.getBoundingClientRect().height;
    if (h > cardHeight) cardHeight = Math.ceil(h);
  }

  const availHeight = section.clientHeight - controls.offsetHeight - paginationHeight - 16;
  const cols = 2;
  const rows = Math.max(1, Math.floor((availHeight + GRID_GAP) / (cardHeight + GRID_GAP)));
  return cols * rows;
}

let toastTimer = null;

function showToast(message) {
  const el = document.getElementById('ed-toast');
  if (!el) return;
  el.textContent = message;
  el.dataset.open = 'true';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.dataset.open = 'false';
  }, 2400);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatSyncShort(label) {
  const m = /(\d{4})\. (\d{1,2})\. (\d{1,2})\. (\d{1,2}):(\d{2})/.exec(String(label || ''));
  if (!m) return '';
  return `${m[2].padStart(2, '0')}.${m[3].padStart(2, '0')} ${m[4].padStart(2, '0')}:${m[5]}`;
}

function saveLangPref(lang) {
  try {
    const prev = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {};
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prev, lang }));
  } catch {
    // ignore storage errors
  }
}

/* --- 2-State Color Scheme Toggle (Modern Web Guidance) --- */
function getSystemScheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredScheme() {
  try {
    const v = localStorage.getItem(SCHEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function applySchemeMeta(scheme) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', scheme ?? 'light dark');
  }
  const effective = scheme ?? getSystemScheme();
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', effective === 'dark' ? '#0a0b0e' : '#f9fafb');
  }
}

function toggleColorScheme() {
  const sys = getSystemScheme();
  const current = getStoredScheme() ?? sys;
  const target = current === 'dark' ? 'light' : 'dark';
  const nextStored = target === sys ? null : target;
  try {
    if (nextStored) {
      localStorage.setItem(SCHEME_KEY, nextStored);
    } else {
      localStorage.removeItem(SCHEME_KEY);
    }
  } catch {
    // still apply to current page
  }
  applySchemeMeta(nextStored);
}

window.addEventListener('storage', (event) => {
  if (event.key === SCHEME_KEY) {
    applySchemeMeta(getStoredScheme());
  }
});

/* --- Rendering --- */
function renderHeaderAndHero() {
  const t = I18N[state.lang];
  document.documentElement.lang = state.lang;
  document.title = t.docTitle;

  const brandTitle = document.getElementById('ed-brand-title');
  if (brandTitle) brandTitle.textContent = t.brandTitle;

  const heroTitle = document.getElementById('ed-hero-title');
  if (heroTitle) {
    heroTitle.innerHTML = t.heroTitle.split('\n').map(escapeHtml).join('<br />');
  }

  const heroDesc = document.getElementById('ed-hero-desc');
  if (heroDesc) heroDesc.textContent = t.heroDesc(SERVICES.length);

  const searchInput = document.getElementById('ed-search-input');
  if (searchInput) {
    searchInput.setAttribute('placeholder', t.searchPlaceholder);
    searchInput.setAttribute('aria-label', t.searchAriaLabel);
  }

  const themeBtn = document.getElementById('ed-theme-btn');
  if (themeBtn) {
    themeBtn.setAttribute('aria-label', t.themeLabel);
    themeBtn.setAttribute('title', t.themeLabel);
  }

  const langGroup = document.getElementById('ed-lang-group');
  if (langGroup) langGroup.setAttribute('aria-label', t.langGroupLabel);

  const dirSection = document.getElementById('ed-directory-section');
  if (dirSection) dirSection.setAttribute('aria-label', t.directoryLabel);

  const chipsEl = document.getElementById('ed-category-chips');
  if (chipsEl) chipsEl.setAttribute('aria-label', t.categoryFilterLabel);

  const paginationEl = document.getElementById('ed-pagination');
  if (paginationEl) paginationEl.setAttribute('aria-label', t.paginationLabel);

  const skipLink = document.querySelector('a[href="#main-content"]');
  if (skipLink) skipLink.textContent = t.skipLink;

  const syncCount = document.getElementById('ed-sync-count');
  if (syncCount) syncCount.textContent = t.syncLabel(SERVICES.length);

  const syncBtn = document.getElementById('ed-sync-btn');
  if (syncBtn) syncBtn.setAttribute('title', t.syncTitle(BIZ.updatedLabel || ''));

  const syncTime = document.getElementById('ed-sync-time');
  const shortSync = formatSyncShort(BIZ.updatedLabel);
  if (syncTime && shortSync) syncTime.textContent = t.syncTimeLabel(shortSync);

  document.querySelectorAll('[data-action="set-lang"]').forEach((btn) => {
    const isActive = btn.dataset.lang === state.lang;
    btn.dataset.active = String(isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });

  const company = state.lang === 'en' ? BIZ.englishName || 'YunYun' : BIZ.companyName || '윤윤';
  const footerBiz = document.getElementById('ed-footer-biz');
  if (footerBiz) {
    footerBiz.innerHTML = `
      <span>${escapeHtml(t.bizNameLabel)} <strong>${escapeHtml(company)}</strong></span>
      <span aria-hidden="true">·</span>
      <span>${escapeHtml(t.bizRegLabel)} <span class="ed-footer-mono">${escapeHtml(BIZ.registrationNumber || '')}</span></span>
      <span aria-hidden="true">·</span>
      <span>${escapeHtml(t.bizContactLabel)} <button type="button" data-action="copy-email" data-email="${escapeHtml(BIZ.email || '')}" class="ed-copy-btn">${escapeHtml(BIZ.email || '')}</button></span>
    `;
  }

  const footerCopy = document.getElementById('ed-footer-copy');
  if (footerCopy) {
    footerCopy.textContent = `© ${BIZ.year || new Date().getFullYear()} ${company}`;
  }

  const privacyLink = document.getElementById('ed-footer-privacy');
  if (privacyLink) privacyLink.textContent = t.privacyLabel;
  const termsLink = document.getElementById('ed-footer-terms');
  if (termsLink) termsLink.textContent = t.termsLabel;
}

function renderCategoryChips() {
  const container = document.getElementById('ed-category-chips');
  if (!container) return;
  const t = I18N[state.lang];
  const tokens = collectPrimaryCategoryTokens(SERVICES);

  const allPressed = state.category === null;
  const chips = [
    `<button type="button" class="ed-chip" data-category="" aria-pressed="${allPressed}">
      <span>${escapeHtml(t.allCategory)}</span>
      <span class="ed-chip-count">${SERVICES.length}</span>
    </button>`,
  ];

  for (const tok of tokens) {
    const label = state.lang === 'en' ? tok.en : tok.ko;
    const count = visibleServices(SERVICES, { categoryKey: tok.key, query: '' }).length;
    const pressed = state.category === tok.key;
    chips.push(
      `<button type="button" class="ed-chip" data-category="${escapeHtml(tok.key)}" aria-pressed="${pressed}">
        <span>${escapeHtml(label)}</span>
        <span class="ed-chip-count">${count}</span>
      </button>`
    );
  }

  container.innerHTML = chips.join('');
}

function renderServiceList(allowShrink = true) {
  const listEl = document.getElementById('ed-service-list');
  const emptyEl = document.getElementById('ed-empty-state');
  const paginationEl = document.getElementById('ed-pagination');
  if (!listEl || !emptyEl) return;

  const t = I18N[state.lang];
  const filtered = visibleServices(SERVICES, {
    categoryKey: state.category,
    query: state.query,
  });

  if (filtered.length === 0) {
    listEl.innerHTML = '';
    emptyEl.hidden = false;
    if (paginationEl) paginationEl.hidden = true;
    const emptyMsg = document.getElementById('ed-empty-msg');
    const emptyBtn = document.getElementById('ed-empty-reset');
    if (emptyMsg) emptyMsg.textContent = t.emptyTitle;
    if (emptyBtn) emptyBtn.textContent = t.emptyReset;
    return;
  }

  emptyEl.hidden = true;
  const pageSize = Number.isFinite(state.pageSize) ? Math.max(1, state.pageSize) : filtered.length;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  if (state.page > totalPages) state.page = totalPages;
  if (state.page < 1) state.page = 1;

  const start = (state.page - 1) * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);

  listEl.innerHTML = pageItems
    .map((svc) => {
      const name = svc.name?.[state.lang] || svc.name?.ko || svc.id;
      const desc = svc.description?.[state.lang] || svc.description?.ko || '';
      const cat = svc.category?.[state.lang] || svc.category?.ko || '';
      const statusLabel = svc.status?.[state.lang] || svc.status?.ko || '';
      const iconHtml = svc.iconUrl
        ? `<img src="${escapeHtml(svc.iconUrl)}" alt="" width="24" height="24" loading="lazy" decoding="async" data-fallback-icon="${escapeHtml(svc.id)}" />`
        : svc.iconSvg || '';

      return `
        <li class="ed-row-item">
          <a href="${escapeHtml(svc.url)}" target="_blank" rel="noopener noreferrer" class="ed-row-link">
            <div class="ed-row-top">
              <div class="ed-row-identity">
                <div class="ed-row-icon" aria-hidden="true">${iconHtml}</div>
                <div class="ed-row-name-wrap">
                  <h2 class="ed-row-name">${escapeHtml(name)}</h2>
                  <span class="ed-row-domain">${escapeHtml(svc.domain)}</span>
                </div>
              </div>
              <span class="ed-row-action">
                <span class="ed-status-dot" data-status="${escapeHtml(svc.statusTone || 'active')}" title="${escapeHtml(statusLabel)}" role="img" aria-label="${escapeHtml(statusLabel)}"></span>
                <span>${escapeHtml(t.openLabel)} <span class="ed-row-arrow" aria-hidden="true">↗</span></span>
              </span>
            </div>
            <p class="ed-row-desc">${escapeHtml(desc)}</p>
            <div class="ed-row-meta">
              <span class="ed-row-cat">${escapeHtml(cat)}</span>
            </div>
          </a>
        </li>
      `;
    })
    .join('');

  if (paginationEl) {
    if (totalPages <= 1) {
      paginationEl.hidden = true;
      paginationEl.innerHTML = '';
    } else {
      paginationEl.hidden = false;
      paginationEl.innerHTML = `
        <button type="button" class="ed-page-btn" data-action="prev-page" ${state.page <= 1 ? 'disabled' : ''}>← ${escapeHtml(t.prevPage)}</button>
        <span class="ed-page-info">${state.page} / ${totalPages}</span>
        <button type="button" class="ed-page-btn" data-action="next-page" ${state.page >= totalPages ? 'disabled' : ''}>${escapeHtml(t.nextPage)} →</button>
      `;
    }
  }

  // Bind image error fallback without inline handlers
  listEl.querySelectorAll('img[data-fallback-icon]').forEach((img) => {
    img.addEventListener(
      'error',
      () => {
        const svc = SERVICES.find((s) => s.id === img.dataset.fallbackIcon);
        const parent = img.parentElement;
        if (parent && svc?.iconSvg) {
          parent.innerHTML = svc.iconSvg;
        }
      },
      { once: true }
    );
  });

  // Post-render overflow guard on desktop: shrink by 1 row (2 cards) if cards still overflow section
  if (allowShrink && window.innerWidth >= 768 && Number.isFinite(state.pageSize) && state.pageSize > 2) {
    const section = document.querySelector('.ed-directory-section');
    if (section && section.scrollHeight > section.clientHeight + 1) {
      state.pageSize = Math.max(2, state.pageSize - 2);
      renderServiceList(false);
    }
  }
}

function renderAll() {
  renderHeaderAndHero();
  renderCategoryChips();
  renderServiceList();
}

function cacheBustIconUrl(url, bustToken) {
  if (!url || !bustToken) return url;
  try {
    const parsed = new URL(url, window.location.origin);
    parsed.searchParams.set('_v', String(bustToken));
    return parsed.href;
  } catch {
    return url;
  }
}

/* --- Live Sync --- */
let lastAutoSyncAt = 0;
async function refreshServices(options = {}) {
  if (state.syncing) return;
  const silent = Boolean(options.silent);
  const t = I18N[state.lang];
  const syncBtn = document.getElementById('ed-sync-btn');
  state.syncing = true;
  if (syncBtn) {
    syncBtn.dataset.syncing = 'true';
    syncBtn.disabled = true;
    syncBtn.setAttribute('aria-busy', 'true');
  }
  if (!silent) showToast(t.syncing);

  try {
    const bust = silent ? '' : Date.now();
    const res = await fetch(`/projects.json?_v=${bust}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.projects)) throw new Error('Invalid payload');
    if (silent && data.updatedAt && appliedUpdatedAt && data.updatedAt <= appliedUpdatedAt) return;

    const prevById = new Map(SERVICES.map((s) => [s.id, s]));
    SERVICES = data.projects.map((p) => {
      const id = p.id;
      const prev = prevById.get(id);
      const resolved = resolveServiceStatus(p.status);
      const name = resolveLocalizedPair(p.name, id);
      const category = { ko: p.category, en: p.categoryEn ?? prev?.category?.en ?? p.category };
      const rawIcon = typeof p.icon === 'string' ? p.icon : prev?.iconUrl || '';
      return ensureNeuralFields({
        id,
        name,
        shortName: p.shortName ?? prev?.shortName ?? name,
        category,
        tags: Array.isArray(p.tags) ? p.tags : prev?.tags,
        status: resolved.label,
        statusTone: resolved.tone,
        description: { ko: p.description, en: p.descriptionEn ?? prev?.description?.en ?? p.description },
        domain: p.hostname || new URL(p.url).hostname,
        url: p.url,
        platforms: Array.isArray(p.platforms) ? p.platforms : ['Web'],
        iconSvg: prev?.iconSvg || '',
        iconUrl: cacheBustIconUrl(rawIcon, bust),
      });
    });

    if (data.updatedAt) {
      appliedUpdatedAt = data.updatedAt;
      BIZ.updatedLabel = new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(data.updatedAt));
    }

    renderAll();
    if (!silent) showToast(I18N[state.lang].syncDone(SERVICES.length));
  } catch {
    if (!silent) showToast(I18N[state.lang].syncFail);
  } finally {
    if (silent) lastAutoSyncAt = Date.now();
    state.syncing = false;
    if (syncBtn) {
      syncBtn.dataset.syncing = 'false';
      syncBtn.disabled = false;
      syncBtn.removeAttribute('aria-busy');
    }
  }
}

/* --- Events --- */
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action], [data-category]');
  if (!target) return;

  if (target.dataset.category !== undefined) {
    state.category = target.dataset.category || null;
    state.page = 1;
    renderCategoryChips();
    renderServiceList();
    return;
  }

  const action = target.dataset.action;
  if (action === 'set-lang') {
    const nextLang = target.dataset.lang === 'en' ? 'en' : 'ko';
    if (nextLang !== state.lang) {
      state.lang = nextLang;
      saveLangPref(nextLang);
      renderAll();
    }
  } else if (action === 'toggle-theme') {
    toggleColorScheme();
  } else if (action === 'refresh-services') {
    if (state.syncing) {
      showToast(I18N[state.lang].syncing);
      return;
    }
    refreshServices();
  } else if (action === 'prev-page') {
    if (state.page > 1) {
      state.page -= 1;
      renderServiceList();
    }
  } else if (action === 'next-page') {
    state.page += 1;
    renderServiceList();
  } else if (action === 'reset-filters') {
    state.category = null;
    state.query = '';
    state.page = 1;
    const input = document.getElementById('ed-search-input');
    if (input) input.value = '';
    renderCategoryChips();
    renderServiceList();
  } else if (action === 'copy-email') {
    const email = target.dataset.email || BIZ.email;
    if (!email) return;
    if (!navigator.clipboard?.writeText) {
      showToast(I18N[state.lang].copyFail);
      return;
    }
    navigator.clipboard
      .writeText(email)
      .then(() => {
        showToast(I18N[state.lang].copied(email));
      })
      .catch(() => {
        showToast(I18N[state.lang].copyFail);
      });
  }
});

const searchInput = document.getElementById('ed-search-input');
if (searchInput) {
  searchInput.addEventListener('input', (event) => {
    state.query = event.target.value;
    state.page = 1;
    renderServiceList();
  });
}

document.addEventListener('keydown', (event) => {
  const input = document.getElementById('ed-search-input');
  if (!input) return;
  if (event.key === '/' && document.activeElement !== input && !event.metaKey && !event.ctrlKey) {
    event.preventDefault();
    input.focus();
  } else if (event.key === 'Escape' && document.activeElement === input) {
    if (state.query) {
      state.query = '';
      state.page = 1;
      input.value = '';
      renderServiceList();
    } else {
      input.blur();
    }
  } else if (document.activeElement !== input && !event.metaKey && !event.ctrlKey && !event.altKey) {
    // 입력/버튼/링크 등 인터랙티브 요소가 포커스된 상태에서는 화살표 키를 가로채지 않는다.
    const active = document.activeElement;
    const interactive =
      active instanceof HTMLElement &&
      (active.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(active.tagName));
    if (interactive) return;
    if (event.key === 'ArrowLeft' && state.page > 1) {
      state.page -= 1;
      renderServiceList();
    } else if (event.key === 'ArrowRight') {
      const pageSize = Number.isFinite(state.pageSize) ? Math.max(1, state.pageSize) : SERVICES.length;
      const total = Math.ceil(
        visibleServices(SERVICES, { categoryKey: state.category, query: state.query }).length / pageSize
      );
      if (state.page < total) {
        state.page += 1;
        renderServiceList();
      }
    }
  }
});

const serviceListEl = document.getElementById('ed-service-list');
if (serviceListEl) {
  serviceListEl.addEventListener('pointermove', (event) => {
    const link = event.target.closest('.ed-row-link');
    if (!link) return;
    const rect = link.getBoundingClientRect();
    link.style.setProperty('--mx', `${event.clientX - rect.left}px`);
    link.style.setProperty('--my', `${event.clientY - rect.top}px`);
  });
}

let resizeRaf = null;
function syncAdaptivePageSize() {
  const next = computeAdaptivePageSize();
  if (next !== state.pageSize) {
    state.pageSize = next;
    renderServiceList();
  }
}

window.addEventListener('resize', () => {
  if (resizeRaf) cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(syncAdaptivePageSize);
});

// Initial hydration
applySchemeMeta(getStoredScheme());
state.pageSize = computeAdaptivePageSize();
renderAll();
document.fonts?.ready?.then(syncAdaptivePageSize);

// 로드 시 KV 최신 목록으로 조용히 동기화하고 탭 복귀 시에도 재확인한다(번들 데이터가 낡은 경우 갱신).
refreshServices({ silent: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastAutoSyncAt > 60000) {
    refreshServices({ silent: true });
  }
});
