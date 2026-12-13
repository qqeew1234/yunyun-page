// ServiceGridFallback (B안): 카테고리 필터 + 검색을 적용한 반응형 카드 그리드.

import { visibleServices } from './adapter.js';
import { escapeHtml } from './inspector.js';

export function renderServiceGridHTML(services, { lang = 'ko', categoryKey = 'all', query = '', strings } = {}) {
  const matched = visibleServices(services, { categoryKey, query });
  if (matched.length === 0) {
    return `<p class="svc-grid-empty text-sm ui-ink-sub">${escapeHtml(strings?.empty ?? '')}</p>`;
  }
  return matched.map((svc) => {
    const name = svc.name?.[lang] || svc.name?.ko || svc.id;
    const category = svc.category?.[lang] || svc.category?.ko || '';
    const description = svc.description?.[lang] || svc.description?.ko || '';
    const statusLabel = svc.status?.[lang] || svc.status?.ko || '';
    return `
      <a href="${escapeHtml(svc.url || `https://${svc.domain}`)}" target="_blank" rel="noopener noreferrer"
         data-service-link data-svc-id="${escapeHtml(svc.id)}" data-status="${escapeHtml(svc.statusTone || 'active')}"
         class="svc-grid-card group">
        <div class="flex items-start justify-between gap-2.5">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-[6px] svc-icon ${escapeHtml(svc.iconClass || 'svc-icon--default')} flex items-center justify-center shrink-0">${svc.iconSvg || ''}</div>
            <div class="min-w-0">
              <div class="text-[11px] ui-ink-muted truncate">${escapeHtml(category)}</div>
              <h3 class="text-base font-bold ui-ink tracking-tight truncate">${escapeHtml(name)}</h3>
            </div>
          </div>
          <span class="status-lifecycle-chip shrink-0 mt-1" data-status="${escapeHtml(svc.statusTone || 'active')}">${escapeHtml(statusLabel)}</span>
        </div>
        <p class="mt-3 text-[13px] ui-ink-sub leading-relaxed line-clamp-2">${escapeHtml(description)}</p>
        <div class="mt-4 pt-3.5 border-t ui-divider flex items-center justify-between gap-2">
          <span class="text-[11px] font-mono ui-ink-muted truncate">${escapeHtml(svc.domain)}</span>
          <span class="text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ui-ink-sub">${escapeHtml(strings?.open ?? '')} ↗</span>
        </div>
      </a>`;
  }).join('');
}
