(() => {
  'use strict';

  const currentScript = document.currentScript;
  const ds = (currentScript && currentScript.dataset) || {};
  const isLocalHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  const CONFIG = {
    hubUrl: 'https://yunyun.page',
    apiUrl: ds.api || (isLocalHost ? '/projects.json' : 'https://yunyun.page/projects.json'),
    syncUrl: ds.syncUrl || (isLocalHost ? '/api/cron/sync' : 'https://yunyun.page/api/cron/sync'),
    enableSync: ds.enableSync !== 'false',
    position: ds.position === 'bottom-right' ? 'bottom-right' : 'top-right',
    offsetTop: ds.offsetTop || '12px',
    offsetRight: ds.offsetRight || '12px',
    offsetBottom: ds.offsetBottom || '16px',
    mountSelector: ds.mount || '',
    draggable: !ds.mount && ds.draggable !== 'false',
    hideInWebView: ds.hideInWebview !== 'false',
    cacheKey: 'yunyun_nav_projects_v1',
    posCacheKey: 'yunyun_nav_pos_v1',
  };

  const FALLBACK_PROJECTS = [
    {
      id: 'derm',
      name: '진짜 피부과 찾기',
      description: '건강보험심사평가원 공공데이터 기반 피부과 전문의 의원 위치·지도 검색 서비스',
      url: 'https://derm.yunyun.page',
      hostname: 'derm.yunyun.page',
      platforms: ['Web', 'PWA'],
      status: 'live',
      icon: 'https://derm.yunyun.page/app-icon.png',
    },
    {
      id: 'feedlog',
      name: 'FeedLog',
      description: '전문 분야의 심층 기술 노트(Note)와 업계 동향(News)을 타임라인으로 축적하는 퍼블릭 지식 아카이브',
      url: 'https://feedlog.yunyun.page',
      hostname: 'feedlog.yunyun.page',
      platforms: ['Web', 'RSS'],
      status: 'live',
      icon: 'https://feedlog.yunyun.page/favicon.svg',
    },
    {
      id: 'sundaynotification',
      name: '일요일 요정',
      description: '이번 주 썬데이 메이플 이벤트 소식과 푸시 알림을 한눈에 확인하는 주간 알리미',
      url: 'https://sundaynotification.yunyun.page',
      hostname: 'sundaynotification.yunyun.page',
      platforms: ['Web', 'PWA'],
      status: 'live',
      icon: 'https://sundaynotification.yunyun.page/favicon.png',
    },
    {
      id: 'intel',
      name: 'AI Intel',
      description: 'Signal-first tracker for official AI releases, SDK updates, and Gemini-evaluated industry signals.',
      url: 'https://intel.yunyun.page',
      hostname: 'intel.yunyun.page',
      platforms: ['Web'],
      status: 'live',
      icon: 'https://intel.yunyun.page/favicon.ico?v=4',
    },
  ];

  function shouldHideForInApp() {
    if (!CONFIG.hideInWebView) return false;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('hideNav') === '1' || params.get('embed') === '1' || params.get('miniapp') === '1') {
        return true;
      }
    } catch {
      // ignore URL parsing error
    }
    if (window.__APPS_IN_TOSS__ || window.ReactNativeWebView) return true;
    const ua = navigator.userAgent || '';
    return /TossApp|AppsInToss|KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|;\s*wv\)/i.test(ua);
  }

  if (shouldHideForInApp()) return;
  if (document.querySelector('yunyun-app-switcher')) return;

  function detectDarkMode() {
    const html = document.documentElement;
    const body = document.body;
    const attrTheme = (html.getAttribute('data-theme') || (body && body.getAttribute('data-theme')) || '').toLowerCase();
    if (attrTheme === 'dark') return true;
    if (attrTheme === 'light') return false;
    if (html.classList.contains('dark') || (body && body.classList.contains('dark'))) return true;
    if (html.classList.contains('light') || (body && body.classList.contains('light'))) return false;
    const skyTone = (body && body.getAttribute('data-sky-tone') || '').toLowerCase();
    if (skyTone === 'night') return true;
    if (skyTone === 'day') return false;
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function safeHost(urlStr) {
    try {
      return new URL(urlStr).hostname.toLowerCase();
    } catch {
      return '';
    }
  }

  function escapeText(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderActiveBadge() {
    return `
      <span class="yy-active-status" title="현재 이용 중">
        <span class="yy-sonar" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" overflow="visible">
            <circle class="yy-sonar-halo" cx="12" cy="12" r="5" />
            <circle class="yy-sonar-ring" cx="12" cy="12" r="3.2" fill="none" stroke-width="1.4" />
            <circle class="yy-sonar-core" cx="12" cy="12" r="2.75" />
          </svg>
        </span>
        <span class="yy-active-text">현재 이용 중</span>
      </span>
    `;
  }

  class YunyunAppSwitcher extends HTMLElement {
    constructor() {
      super();
      this._shadow = this.attachShadow({ mode: 'open' });
      this._isOpen = false;
      this._projects = this._loadCachedProjects();
      this._onDocClick = this._handleDocClick.bind(this);
      this._onKeyDown = this._handleKeyDown.bind(this);
      this._onThemeChange = this._applyTheme.bind(this);
      this._onResize = this._handleResize.bind(this);
      this._onPointerMove = this._handlePointerMove.bind(this);
      this._onPointerUp = this._handlePointerUp.bind(this);
      this._drag = { active: false, moved: false, startX: 0, startY: 0, originLeft: 0, originTop: 0 };
      this._pos = { side: 'right', left: 0, top: 12 };
      this._suppressClick = false;
      this._syncOpen = false;
      this._syncBusy = false;
      this._hovering = false;
      this._focusWithin = false;
      this._touchRevealed = false;
      this._peekTimer = null;
      this._canHover = !!(window.matchMedia && window.matchMedia('(hover: hover)').matches);
    }

    _loadCachedProjects() {
      try {
        const raw = localStorage.getItem(CONFIG.cacheKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.projects) && parsed.projects.length > 0) {
            return parsed.projects;
          }
        }
      } catch {
        // ignore storage errors
      }
      return FALLBACK_PROJECTS;
    }

    connectedCallback() {
      this._render();
      this._applyTheme();
      this._fetchProjects();

      document.addEventListener('click', this._onDocClick, true);
      document.addEventListener('keydown', this._onKeyDown);
      if (CONFIG.draggable) {
        this._initFloatingPos();
        window.addEventListener('resize', this._onResize, { passive: true });
        window.addEventListener('pointermove', this._onPointerMove, { passive: true });
        window.addEventListener('pointerup', this._onPointerUp);
        window.addEventListener('pointercancel', this._onPointerUp);
      }

      if (window.matchMedia) {
        this._mq = window.matchMedia('(prefers-color-scheme: dark)');
        if (this._mq.addEventListener) {
          this._mq.addEventListener('change', this._onThemeChange);
        }
      }

      this._observer = new MutationObserver(this._onThemeChange);
      this._observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
      if (document.body) {
        this._observer.observe(document.body, {
          attributes: true,
          attributeFilter: ['data-theme', 'class', 'data-sky-tone'],
        });
      }
    }

    disconnectedCallback() {
      document.removeEventListener('click', this._onDocClick, true);
      document.removeEventListener('keydown', this._onKeyDown);
      if (CONFIG.draggable) {
        window.removeEventListener('resize', this._onResize);
        window.removeEventListener('pointermove', this._onPointerMove);
        window.removeEventListener('pointerup', this._onPointerUp);
        window.removeEventListener('pointercancel', this._onPointerUp);
      }
      if (this._mq && this._mq.removeEventListener) {
        this._mq.removeEventListener('change', this._onThemeChange);
      }
      if (this._observer) this._observer.disconnect();
    }

    _applyTheme() {
      const dark = detectDarkMode();
      const wrap = this._shadow.querySelector('.yy-wrap');
      if (wrap) {
        wrap.classList.toggle('yy-dark', dark);
      }
    }

    _handleDocClick(e) {
      const path = e.composedPath ? e.composedPath() : [];
      if (path.includes(this)) return;
      if (this._isOpen) this._setOpen(false);
      if (this._touchRevealed || this._hovering) {
        this._touchRevealed = false;
        this._hovering = false;
        this._applyPeekState();
      }
    }

    _handleKeyDown(e) {
      if (e.key === 'Escape' && this._isOpen) {
        this._setOpen(false);
        const btn = this._shadow.querySelector('.yy-trigger');
        if (btn) btn.focus();
      }
    }

    _setOpen(next) {
      this._isOpen = next;
      const btn = this._shadow.querySelector('.yy-trigger');
      const panel = this._shadow.querySelector('.yy-panel');
      if (next && CONFIG.draggable) this._updatePanelDirection();
      if (btn) btn.setAttribute('aria-expanded', String(next));
      if (panel) panel.classList.toggle('yy-open', next);
      if (!next && !this._syncBusy) {
        const input = this._shadow.querySelector('.yy-sync-input');
        if (input) input.value = '';
      }
      this._applyPeekState();
    }

    _shouldPeek() {
      if (CONFIG.mountSelector) return false;
      if (this._isOpen) return false;
      if (this._drag.active || this._drag.moved) return false;
      if (this._hovering) return false;
      if (this._focusWithin) return false;
      if (this._touchRevealed) return false;
      return true;
    }

    _applyPeekState() {
      const wrap = this._shadow.querySelector('.yy-wrap');
      if (!wrap) return;
      const peekX = this._pos.side === 'left' ? '-24px' : '24px';
      wrap.style.setProperty('--yy-peek-x', peekX);
      wrap.classList.toggle('yy-peek', this._shouldPeek());
    }

    _schedulePeek(delay = 2600) {
      if (this._peekTimer) clearTimeout(this._peekTimer);
      this._peekTimer = setTimeout(() => {
        this._peekTimer = null;
        this._touchRevealed = false;
        this._applyPeekState();
      }, delay);
    }

    _getBounds() {
      const margin = 12;
      const btnSize = 44;
      const vw = Math.max(btnSize + margin * 2, window.innerWidth || 360);
      const vh = Math.max(btnSize + margin * 2, window.innerHeight || 640);
      return {
        margin,
        btnSize,
        vw,
        vh,
        minLeft: margin,
        maxLeft: vw - btnSize - margin,
        minTop: margin,
        maxTop: vh - btnSize - margin,
      };
    }

    _clamp(val, min, max) {
      return Math.min(max, Math.max(min, val));
    }

    _getDefaultPos() {
      const b = this._getBounds();
      const offsetTop = parseFloat(CONFIG.offsetTop) || b.margin;
      const offsetRight = parseFloat(CONFIG.offsetRight) || b.margin;
      const offsetBottom = parseFloat(CONFIG.offsetBottom) || 16;
      const isBottom = CONFIG.position === 'bottom-right';
      const left = this._clamp(b.vw - b.btnSize - offsetRight, b.minLeft, b.maxLeft);
      const top = this._clamp(isBottom ? b.vh - b.btnSize - offsetBottom : offsetTop, b.minTop, b.maxTop);
      return { side: 'right', left, top };
    }

    _initFloatingPos() {
      const b = this._getBounds();
      let pos = this._getDefaultPos();
      try {
        const raw = localStorage.getItem(CONFIG.posCacheKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.side === 'left' || parsed.side === 'right') && typeof parsed.yRatio === 'number') {
            const side = parsed.side;
            const left = side === 'left' ? b.minLeft : b.maxLeft;
            const top = this._clamp(b.minTop + (b.maxTop - b.minTop) * parsed.yRatio, b.minTop, b.maxTop);
            pos = { side, left, top };
          }
        }
      } catch {
        // ignore storage errors
      }
      this._pos = pos;
      this._applyPos(pos.left, pos.top);
    }

    _savePos(side, top) {
      const b = this._getBounds();
      const range = Math.max(1, b.maxTop - b.minTop);
      const yRatio = this._clamp((top - b.minTop) / range, 0, 1);
      try {
        localStorage.setItem(CONFIG.posCacheKey, JSON.stringify({ side, yRatio }));
      } catch {
        // ignore storage errors
      }
    }

    _applyPos(left, top) {
      const wrap = this._shadow.querySelector('.yy-wrap');
      if (!wrap) return;
      wrap.style.left = `${Math.round(left)}px`;
      wrap.style.top = `${Math.round(top)}px`;
      wrap.style.right = 'auto';
      wrap.style.bottom = 'auto';
      this._updatePanelDirection();
      this._applyPeekState();
    }

    _updatePanelDirection() {
      const panel = this._shadow.querySelector('.yy-panel');
      if (!panel) return;
      const b = this._getBounds();
      const centerX = this._pos.left + b.btnSize / 2;
      const centerY = this._pos.top + b.btnSize / 2;
      const openRight = centerX < b.vw / 2;
      const openUp = centerY > b.vh * 0.55;

      panel.style.left = openRight ? '0' : 'auto';
      panel.style.right = openRight ? 'auto' : '0';
      panel.style.top = openUp ? 'auto' : '54px';
      panel.style.bottom = openUp ? '54px' : 'auto';
      panel.style.transformOrigin = `${openUp ? 'bottom' : 'top'} ${openRight ? 'left' : 'right'}`;
    }

    _handleResize() {
      if (!CONFIG.draggable) return;
      const b = this._getBounds();
      const left = this._pos.side === 'left' ? b.minLeft : b.maxLeft;
      const top = this._clamp(this._pos.top, b.minTop, b.maxTop);
      this._pos.left = left;
      this._pos.top = top;
      const wrap = this._shadow.querySelector('.yy-wrap');
      if (wrap) wrap.classList.remove('yy-snapping');
      this._applyPos(left, top);
    }

    _handlePointerMove(e) {
      if (!this._drag.active) return;
      const dx = e.clientX - this._drag.startX;
      const dy = e.clientY - this._drag.startY;
      if (!this._drag.moved && Math.hypot(dx, dy) > 6) {
        this._drag.moved = true;
        if (this._isOpen) this._setOpen(false);
        const wrap = this._shadow.querySelector('.yy-wrap');
        if (wrap) {
          wrap.classList.remove('yy-snapping');
          wrap.classList.add('yy-dragging');
        }
      }
      if (!this._drag.moved) return;
      const b = this._getBounds();
      const nextLeft = this._clamp(this._drag.originLeft + dx, b.minLeft, b.maxLeft);
      const nextTop = this._clamp(this._drag.originTop + dy, b.minTop, b.maxTop);
      this._pos.left = nextLeft;
      this._pos.top = nextTop;
      this._applyPos(nextLeft, nextTop);
    }

    _handlePointerUp() {
      if (!this._drag.active) return;
      const wasMoved = this._drag.moved;
      this._drag.active = false;
      this._drag.moved = false;
      const wrap = this._shadow.querySelector('.yy-wrap');
      if (wrap) wrap.classList.remove('yy-dragging');

      if (wasMoved) {
        this._suppressClick = true;
        setTimeout(() => {
          this._suppressClick = false;
        }, 80);

        const b = this._getBounds();
        const side = this._pos.left + b.btnSize / 2 < b.vw / 2 ? 'left' : 'right';
        const snappedLeft = side === 'left' ? b.minLeft : b.maxLeft;
        const clampedTop = this._clamp(this._pos.top, b.minTop, b.maxTop);
        this._pos = { side, left: snappedLeft, top: clampedTop };
        if (wrap) wrap.classList.add('yy-snapping');
        this._applyPos(snappedLeft, clampedTop);
        this._savePos(side, clampedTop);
        if (!this._canHover) this._schedulePeek(1200);
      }
    }

    async _fetchProjects(force = false) {
      try {
        let url = CONFIG.apiUrl;
        if (force) {
          url += (url.includes('?') ? '&' : '?') + `t=${Date.now()}`;
        }
        const res = await fetch(url, {
          mode: 'cors',
          credentials: 'omit',
          cache: force ? 'no-store' : 'default',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data && Array.isArray(data.projects) && data.projects.length > 0) {
          this._projects = data.projects;
          try {
            localStorage.setItem(
              CONFIG.cacheKey,
              JSON.stringify({ projects: data.projects, ts: Date.now() })
            );
          } catch {
            // ignore storage quota errors
          }
          this._renderList();
        }
      } catch {
        // retain cached/fallback list
      }
    }

    _renderList() {
      const listEl = this._shadow.querySelector('.yy-list');
      if (!listEl) return;
      const currentHost = window.location.hostname.toLowerCase();

      listEl.innerHTML = this._projects
        .map((p) => {
          const itemHost = (p.hostname || safeHost(p.url)).toLowerCase();
          const isCurrent = itemHost && itemHost === currentHost;
          const initial = escapeText((p.name || 'Y').slice(0, 1));
          return `
            <a class="yy-item ${isCurrent ? 'yy-current' : ''}" href="${escapeText(p.url)}" ${
            isCurrent ? 'aria-current="page"' : ''
          }>
              <span class="yy-item-icon">
                <img src="${escapeText(p.icon)}" alt="" width="24" height="24" loading="lazy" />
                <span class="yy-item-fallback">${initial}</span>
              </span>
              <span class="yy-item-body">
                <span class="yy-item-top">
                  <span class="yy-item-name">${escapeText(p.name)}</span>
                  ${isCurrent ? renderActiveBadge() : ''}
                </span>
                <span class="yy-item-desc">${escapeText(p.description)}</span>
              </span>
            </a>
          `;
        })
        .join('');

      listEl.querySelectorAll('img').forEach((img) => {
        img.addEventListener('error', () => {
          img.style.display = 'none';
          const fallback = img.nextElementSibling;
          if (fallback) fallback.style.display = 'flex';
        });
      });
    }

    _render() {
      const isInline = Boolean(CONFIG.mountSelector);
      const isBottom = CONFIG.position === 'bottom-right';
      const currentHost = window.location.hostname.toLowerCase();
      const isHubCurrent = currentHost === 'yunyun.page' || currentHost === 'www.yunyun.page';

      const posCss = isInline
        ? 'position: relative; display: inline-block;'
        : isBottom
        ? `position: fixed; right: calc(${CONFIG.offsetRight} + env(safe-area-inset-right, 0px)); bottom: calc(${CONFIG.offsetBottom} + env(safe-area-inset-bottom, 0px)); z-index: 2147483000;`
        : `position: fixed; top: calc(${CONFIG.offsetTop} + env(safe-area-inset-top, 0px)); right: calc(${CONFIG.offsetRight} + env(safe-area-inset-right, 0px)); z-index: 2147483000;`;

      const panelPosCss = isBottom
        ? 'bottom: 54px; right: 0; transform-origin: bottom right;'
        : 'top: 54px; right: 0; transform-origin: top right;';

      this._shadow.innerHTML = `
        <style>
          :host {
            all: initial;
            font-family: "Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
          }
          .yy-wrap {
            ${posCss}
            --yy-panel-bg: rgba(250, 252, 255, 0.86);
            --yy-text: #0f172a;
            --yy-muted: #64748b;
            --yy-hover: rgba(14, 165, 233, 0.06);
            --yy-accent: #0284c7;
            --yy-accent-glow: rgba(14, 165, 233, 0.42);
            --yy-divider: rgba(15, 23, 42, 0.08);
            --yy-trigger-color: rgba(15, 23, 42, 0.72);
            --yy-trigger-shadow: drop-shadow(0 1px 3px rgba(255, 255, 255, 0.75));
            --yy-shadow: 0 20px 48px rgba(15, 23, 42, 0.14), 0 2px 10px rgba(15, 23, 42, 0.05);
            color: var(--yy-text);
            word-break: keep-all;
            overflow-wrap: break-word;
            transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);
            will-change: transform;
          }
          .yy-wrap.yy-peek {
            transform: translateX(var(--yy-peek-x, 0px));
          }
          .yy-wrap.yy-dragging {
            transition: none;
          }
          .yy-wrap.yy-dark {
            --yy-panel-bg: rgba(10, 18, 32, 0.74);
            --yy-text: rgba(232, 240, 248, 0.96);
            --yy-muted: rgba(186, 202, 220, 0.72);
            --yy-hover: rgba(125, 211, 252, 0.06);
            --yy-accent: #7dd3fc;
            --yy-accent-glow: rgba(125, 211, 252, 0.55);
            --yy-divider: rgba(164, 192, 218, 0.14);
            --yy-trigger-color: rgba(226, 232, 240, 0.78);
            --yy-trigger-shadow: drop-shadow(0 1px 6px rgba(3, 8, 20, 0.65));
            --yy-shadow: 0 0 36px rgba(125, 211, 252, 0.1), 0 24px 56px rgba(3, 8, 20, 0.58);
          }
          .yy-wrap.yy-snapping {
            transition: left 0.26s cubic-bezier(0.22, 1, 0.36, 1), top 0.26s cubic-bezier(0.22, 1, 0.36, 1), transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);
          }
          .yy-trigger {
            width: 44px;
            height: 44px;
            border: none;
            background: transparent;
            box-shadow: none;
            color: var(--yy-trigger-color);
            opacity: 0.58;
            display: inline-flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 4px;
            cursor: ${CONFIG.draggable ? 'grab' : 'pointer'};
            touch-action: ${CONFIG.draggable ? 'none' : 'manipulation'};
            user-select: none;
            transition: opacity 0.2s ease, transform 0.15s ease, color 0.18s ease;
            padding: 0;
          }
          .yy-trigger-icon {
            width: 28px;
            height: 28px;
            object-fit: contain;
            display: block;
            pointer-events: none;
            filter: var(--yy-trigger-shadow);
            transition: filter 0.2s ease, transform 0.15s ease;
          }
          .yy-trigger-indicator {
            width: 16px;
            height: 1.5px;
            border-radius: 999px;
            background: var(--yy-accent);
            box-shadow: 0 0 8px var(--yy-accent-glow);
            opacity: 0;
            transform: scaleX(0.35);
            transition: opacity 0.2s ease, transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
          }
          .yy-trigger:hover,
          .yy-trigger:focus-visible,
          .yy-trigger[aria-expanded="true"],
          .yy-wrap.yy-dragging .yy-trigger {
            opacity: 1;
            color: var(--yy-text);
          }
          .yy-trigger:hover .yy-trigger-icon,
          .yy-trigger:focus-visible .yy-trigger-icon,
          .yy-trigger[aria-expanded="true"] .yy-trigger-icon,
          .yy-wrap.yy-dragging .yy-trigger .yy-trigger-icon {
            filter: drop-shadow(0 0 10px var(--yy-accent-glow));
          }
          .yy-trigger:hover .yy-trigger-indicator,
          .yy-trigger:focus-visible .yy-trigger-indicator,
          .yy-trigger[aria-expanded="true"] .yy-trigger-indicator,
          .yy-wrap.yy-dragging .yy-trigger .yy-trigger-indicator {
            opacity: 1;
            transform: scaleX(1);
          }
          .yy-wrap.yy-dragging .yy-trigger {
            cursor: grabbing;
            transform: scale(1.06);
          }
          .yy-trigger:focus-visible {
            outline: none;
          }
          .yy-panel {
            position: absolute;
            ${panelPosCss}
            width: min(336px, calc(100vw - 24px));
            background: var(--yy-panel-bg);
            border: none;
            border-radius: 20px;
            overflow: hidden;
            backdrop-filter: blur(24px);
            -webkit-backdrop-filter: blur(24px);
            box-shadow: var(--yy-shadow);
            padding: 0;
            opacity: 0;
            visibility: hidden;
            transform: scale(0.96);
            transition: opacity 0.18s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), visibility 0.18s ease;
            box-sizing: border-box;
          }
          .yy-panel.yy-open {
            opacity: 1;
            visibility: visible;
            transform: scale(1);
          }
          .yy-hub-link {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            width: 100%;
            box-sizing: border-box;
            padding: 14px 16px;
            border-radius: 0;
            background: transparent;
            color: var(--yy-text);
            text-decoration: none;
            border: none;
            border-bottom: 1px solid var(--yy-divider);
            transition: background-color 0.16s ease;
          }
          .yy-hub-link:hover,
          .yy-hub-link:focus-visible {
            background: var(--yy-hover);
            outline: none;
          }
          .yy-hub-link:hover .yy-hub-title,
          .yy-hub-link:focus-visible .yy-hub-title {
            text-shadow: 0 0 12px var(--yy-accent-glow);
          }
          .yy-hub-left {
            display: flex;
            align-items: center;
            gap: 10px;
            min-width: 0;
          }
          .yy-hub-mark {
            width: 32px;
            height: 32px;
            flex-shrink: 0;
            object-fit: contain;
            display: block;
            filter: drop-shadow(0 0 10px rgba(125, 211, 252, 0.36));
          }
          .yy-hub-title {
            font-size: 13.5px;
            font-weight: 700;
            display: block;
            line-height: 1.3;
            transition: text-shadow 0.2s ease;
          }
          .yy-hub-sub {
            font-size: 12px;
            color: var(--yy-muted);
            display: block;
            line-height: 1.3;
          }
          .yy-section-label {
            font-size: 11px;
            font-weight: 600;
            letter-spacing: 0.02em;
            color: var(--yy-muted);
            padding: 10px 16px 6px;
          }
          .yy-list {
            display: flex;
            flex-direction: column;
            gap: 0;
            max-height: 55vh;
            overflow-y: auto;
            padding-bottom: 4px;
          }
          .yy-item {
            position: relative;
            display: flex;
            align-items: flex-start;
            gap: 11px;
            width: 100%;
            padding: 11px 16px;
            border-radius: 0;
            border: none;
            text-decoration: none;
            color: var(--yy-text);
            min-height: 44px;
            box-sizing: border-box;
            transition: background-color 0.16s ease;
          }
          .yy-item:hover,
          .yy-item:focus-visible {
            background: var(--yy-hover);
            outline: none;
          }
          .yy-item:hover .yy-item-name,
          .yy-item:focus-visible .yy-item-name {
            color: var(--yy-text);
            text-shadow: 0 0 12px var(--yy-accent-glow);
          }
          .yy-item.yy-current {
            background: var(--yy-hover);
          }
          .yy-item.yy-current::before {
            content: '';
            position: absolute;
            left: 0;
            top: 0;
            bottom: 0;
            width: 2.5px;
            border-radius: 0;
            background: var(--yy-accent);
            box-shadow: 0 0 8px var(--yy-accent-glow);
          }
          .yy-item-icon {
            width: 30px;
            height: 30px;
            border-radius: 8px;
            border: none;
            background: transparent;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            overflow: hidden;
            margin-top: 2px;
          }
          .yy-item-icon img {
            width: 22px;
            height: 22px;
            object-fit: contain;
            border-radius: 5px;
          }
          .yy-item-fallback {
            display: none;
            width: 100%;
            height: 100%;
            align-items: center;
            justify-content: center;
            font-size: 13px;
            font-weight: 700;
            color: var(--yy-accent);
          }
          .yy-item-body {
            display: flex;
            flex-direction: column;
            min-width: 0;
            flex: 1;
          }
          .yy-item-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
          }
          .yy-item-name {
            font-size: 13px;
            font-weight: 700;
            line-height: 1.35;
          }
          .yy-item-desc {
            font-size: 12px;
            color: var(--yy-muted);
            line-height: 1.45;
            margin-top: 2px;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
          }
          .yy-active-status {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            flex-shrink: 0;
          }
          .yy-sonar {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 16px;
            height: 16px;
            flex-shrink: 0;
          }
          .yy-sonar-halo {
            fill: rgba(125, 211, 252, 0.18);
          }
          .yy-sonar-ring {
            stroke: var(--yy-accent);
            transform-box: view-box;
            transform-origin: 12px 12px;
            animation: yy-sonar-wave 2.8s cubic-bezier(0.16, 1, 0.3, 1) infinite;
          }
          .yy-sonar-core {
            fill: var(--yy-accent);
            filter: drop-shadow(0 0 4px var(--yy-accent-glow));
          }
          .yy-active-text {
            font-size: 11px;
            font-weight: 600;
            color: var(--yy-accent);
            letter-spacing: -0.01em;
            white-space: nowrap;
            line-height: 1;
          }
          @keyframes yy-sonar-wave {
            0% {
              transform: scale(0.85);
              opacity: 0.72;
            }
            72% {
              transform: scale(2.75);
              opacity: 0;
            }
            100% {
              transform: scale(2.75);
              opacity: 0;
            }
          }
          @media (prefers-reduced-motion: reduce) {
            .yy-wrap {
              transition: none;
            }
            .yy-sonar-ring {
              animation: none;
              transform: scale(2);
              opacity: 0.28;
            }
          }
          .yy-sync-section {
            border-top: 1px solid var(--yy-divider);
          }
          .yy-sync-toggle {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            width: 100%;
            padding: 11px 16px;
            border: none;
            background: transparent;
            color: var(--yy-muted);
            font-family: inherit;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            box-sizing: border-box;
            transition: background-color 0.16s ease, color 0.16s ease;
          }
          .yy-sync-toggle:hover,
          .yy-sync-toggle:focus-visible {
            background: var(--yy-hover);
            color: var(--yy-text);
            outline: none;
          }
          .yy-sync-toggle-left {
            display: inline-flex;
            align-items: center;
            gap: 7px;
          }
          .yy-sync-chevron {
            transition: transform 0.18s ease;
            opacity: 0.72;
          }
          .yy-sync-section.yy-sync-open .yy-sync-chevron {
            transform: rotate(180deg);
          }
          .yy-sync-body {
            display: none;
            padding: 0 16px 14px;
            box-sizing: border-box;
          }
          .yy-sync-section.yy-sync-open .yy-sync-body {
            display: block;
          }
          .yy-sync-form {
            display: flex;
            align-items: center;
            gap: 6px;
          }
          .yy-sync-input {
            flex: 1;
            min-width: 0;
            height: 34px;
            padding: 0 10px;
            border-radius: 10px;
            border: 1px solid var(--yy-divider);
            background: rgba(148, 163, 184, 0.08);
            color: var(--yy-text);
            font-family: inherit;
            font-size: 12.5px;
            box-sizing: border-box;
            outline: none;
            transition: border-color 0.16s ease, box-shadow 0.16s ease;
          }
          .yy-sync-input::placeholder {
            color: var(--yy-muted);
            opacity: 0.8;
          }
          .yy-sync-input:focus {
            border-color: var(--yy-accent);
            box-shadow: 0 0 0 2px var(--yy-accent-glow);
          }
          .yy-sync-submit {
            height: 34px;
            padding: 0 12px;
            border-radius: 10px;
            border: 1px solid var(--yy-divider);
            background: var(--yy-hover);
            color: var(--yy-accent);
            font-family: inherit;
            font-size: 12px;
            font-weight: 700;
            white-space: nowrap;
            cursor: pointer;
            transition: background-color 0.16s ease, opacity 0.16s ease;
          }
          .yy-sync-submit:hover:not(:disabled),
          .yy-sync-submit:focus-visible:not(:disabled) {
            background: rgba(14, 165, 233, 0.16);
            outline: none;
          }
          .yy-sync-submit:disabled,
          .yy-sync-input:disabled {
            opacity: 0.55;
            cursor: not-allowed;
          }
          .yy-sync-status {
            margin-top: 7px;
            font-size: 11.5px;
            line-height: 1.4;
            color: var(--yy-muted);
            min-height: 0;
          }
          .yy-sync-status:empty {
            display: none;
          }
          .yy-sync-status[data-tone="ok"] {
            color: #10b981;
          }
          .yy-sync-status[data-tone="err"] {
            color: #ef4444;
          }
        </style>

        <div class="yy-wrap">
          <button
            type="button"
            class="yy-trigger"
            aria-label="윤윤 서비스 전체 메뉴"
            aria-haspopup="menu"
            aria-expanded="false"
            title="윤윤 서비스 허브"
          >
            <img class="yy-trigger-icon" src="${CONFIG.hubUrl}/icon-192.png" alt="" width="28" height="28" decoding="async" aria-hidden="true" />
            <span class="yy-trigger-indicator" aria-hidden="true"></span>
          </button>

          <div class="yy-panel" role="menu" aria-label="윤윤 서비스 목록">
            <a class="yy-hub-link" href="${CONFIG.hubUrl}">
              <span class="yy-hub-left">
                <img class="yy-hub-mark" src="${CONFIG.hubUrl}/icon-192.png" alt="" width="32" height="32" decoding="async" aria-hidden="true" />
                <span>
                  <span class="yy-hub-title">윤윤 메인 허브</span>
                  <span class="yy-hub-sub">yunyun.page</span>
                </span>
              </span>
              ${isHubCurrent ? renderActiveBadge() : ''}
            </a>

            <div class="yy-section-label">운영 중인 서비스</div>
            <div class="yy-list"></div>

            ${
              CONFIG.enableSync
                ? `
            <div class="yy-sync-section">
              <button type="button" class="yy-sync-toggle" aria-expanded="false">
                <span class="yy-sync-toggle-left">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                    <polyline points="21 3 21 9 15 9" />
                  </svg>
                  <span>수동 동기화</span>
                </span>
                <svg class="yy-sync-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
              <div class="yy-sync-body">
                <form class="yy-sync-form">
                  <input
                    type="password"
                    class="yy-sync-input"
                    placeholder="비밀번호 입력"
                    autocomplete="off"
                    aria-label="수동 동기화 비밀번호"
                  />
                  <button type="submit" class="yy-sync-submit">실행</button>
                </form>
                <div class="yy-sync-status" aria-live="polite"></div>
              </div>
            </div>
                `
                : ''
            }
          </div>
        </div>
      `;

      const wrap = this._shadow.querySelector('.yy-wrap');
      const trigger = this._shadow.querySelector('.yy-trigger');
      if (wrap) {
        wrap.addEventListener('pointerenter', (e) => {
          if (e.pointerType === 'touch') return;
          this._hovering = true;
          this._applyPeekState();
        });
        wrap.addEventListener('pointerleave', (e) => {
          if (e.pointerType === 'touch') return;
          this._hovering = false;
          this._applyPeekState();
        });
        wrap.addEventListener('focusin', (e) => {
          this._focusWithin = !!(e.target && e.target.matches && e.target.matches(':focus-visible'));
          this._applyPeekState();
        });
        wrap.addEventListener('focusout', () => {
          setTimeout(() => {
            const active = document.activeElement;
            this._focusWithin = !!(wrap.contains(active) && active && active.matches && active.matches(':focus-visible'));
            this._applyPeekState();
          }, 0);
        });
      }
      if (trigger) {
        if (CONFIG.draggable) {
          trigger.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            this._drag.active = true;
            this._drag.moved = false;
            this._drag.startX = e.clientX;
            this._drag.startY = e.clientY;
            this._drag.originLeft = this._pos.left;
            this._drag.originTop = this._pos.top;
          });
        }
        trigger.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this._suppressClick) {
            e.preventDefault();
            return;
          }
          if (this._peekTimer) {
            clearTimeout(this._peekTimer);
            this._peekTimer = null;
          }
          this._setOpen(!this._isOpen);
          if (this._isOpen) {
            this._touchRevealed = true;
          } else {
            this._touchRevealed = false;
            if (!this._canHover) this._schedulePeek(0);
          }
          this._applyPeekState();
        });
      }

      if (CONFIG.enableSync) {
        this._bindSyncEvents();
      }

      this._renderList();
      this._applyPeekState();
    }

    _bindSyncEvents() {
      const section = this._shadow.querySelector('.yy-sync-section');
      const toggleBtn = this._shadow.querySelector('.yy-sync-toggle');
      const form = this._shadow.querySelector('.yy-sync-form');
      const input = this._shadow.querySelector('.yy-sync-input');
      const submitBtn = this._shadow.querySelector('.yy-sync-submit');
      const statusEl = this._shadow.querySelector('.yy-sync-status');

      if (!section || !toggleBtn || !form || !input || !submitBtn || !statusEl) return;

      const setStatus = (msg, tone = '') => {
        statusEl.textContent = msg;
        if (tone) statusEl.setAttribute('data-tone', tone);
        else statusEl.removeAttribute('data-tone');
      };

      toggleBtn.addEventListener('click', () => {
        this._syncOpen = !this._syncOpen;
        section.classList.toggle('yy-sync-open', this._syncOpen);
        toggleBtn.setAttribute('aria-expanded', String(this._syncOpen));
        if (this._syncOpen) {
          input.focus();
        }
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (this._syncBusy) return;

        const password = input.value.trim();
        if (!password) {
          setStatus('비밀번호를 입력하세요.', 'err');
          input.focus();
          return;
        }

        this._syncBusy = true;
        input.disabled = true;
        submitBtn.disabled = true;
        setStatus('동기화 중...');

        try {
          const res = await fetch(CONFIG.syncUrl, {
            method: 'POST',
            mode: 'cors',
            credentials: 'omit',
            headers: {
              Authorization: `Bearer ${password}`,
            },
          });

          let data = null;
          try {
            data = await res.json();
          } catch {
            data = null;
          }

          if (res.status === 401) {
            setStatus('비밀번호가 올바르지 않습니다.', 'err');
            input.select();
            return;
          }

          if (!res.ok || !data || !data.ok) {
            const errMsg = (data && data.error) || `동기화 실패 (HTTP ${res.status})`;
            setStatus(errMsg, 'err');
            return;
          }

          try {
            localStorage.removeItem(CONFIG.cacheKey);
          } catch {
            // ignore storage errors
          }

          input.value = '';
          await this._fetchProjects(true);
          window.dispatchEvent(new CustomEvent('yunyun:projects-synced', { detail: data }));

          const count = typeof data.count === 'number' ? data.count : this._projects.length;
          setStatus(`완료 · ${count}개 서비스 갱신`, 'ok');
        } catch {
          setStatus('네트워크 오류가 발생했습니다.', 'err');
        } finally {
          this._syncBusy = false;
          input.disabled = false;
          submitBtn.disabled = false;
        }
      });
    }
  }

  if (!customElements.get('yunyun-app-switcher')) {
    customElements.define('yunyun-app-switcher', YunyunAppSwitcher);
  }

  function mountSwitcher() {
    if (document.querySelector('yunyun-app-switcher')) return;
    const el = document.createElement('yunyun-app-switcher');
    if (CONFIG.mountSelector) {
      const target = document.querySelector(CONFIG.mountSelector);
      if (target) {
        target.appendChild(el);
        return;
      }
    }
    (document.body || document.documentElement).appendChild(el);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountSwitcher, { once: true });
  } else {
    mountSwitcher();
  }
})();
