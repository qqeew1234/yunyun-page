// ServiceInspector: 선택된 서비스 1개의 상세만 렌더링한다.

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ARROW_SVG = '<svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M7 17L17 7M7 7h10v10" /></svg>';

/**
 * @param svc 선택된 서비스 (없으면 빈 상태)
 * @param neighbors [{svc, weight, reason}] 연결된 서비스
 * @param strings {connected, open, emptyHint, reasonLabels:{embedding,tag,category}}
 */
export function renderInspectorHTML(svc, neighbors, lang, strings) {
  if (!svc) {
    return `<div class="svc-inspector-empty"><p class="text-sm ui-ink-sub">${escapeHtml(strings.emptyHint)}</p></div>`;
  }
  const name = svc.name?.[lang] || svc.name?.ko || svc.id;
  const category = svc.category?.[lang] || svc.category?.ko || '';
  const description = svc.description?.[lang] || svc.description?.ko || '';
  const statusLabel = svc.status?.[lang] || svc.status?.ko || '';
  const tone = svc.statusTone || 'active';
  const platforms = (svc.platforms ?? []).join(' · ');
  const metaParts = [svc.domain, platforms, statusLabel].filter(Boolean);

  const tagsHtml = (svc.tags ?? []).length > 0
    ? `<p class="mt-3">${svc.tags.map((t) => `<span class="svc-tag-text">#${escapeHtml(t)}</span>`).join('')}</p>`
    : '';

  const neighborList = neighbors ?? [];
  const neighborsInner = neighborList.length > 0
    ? `<div class="flex flex-wrap gap-1.5 mt-2">
         ${neighborList.map(({ svc: n, weight, reason }) => {
           const nName = n?.shortName?.[lang] || n?.shortName?.ko || n?.id || '';
           const reasonLabel = strings.reasonLabels?.[reason] ?? reason ?? '';
           const pct = Math.round((weight ?? 0) * 100);
           return `<button type="button" data-neighbor-select="${escapeHtml(n?.id ?? '')}" class="synapse-jump-btn" title="${escapeHtml(reasonLabel)} ${pct}%"><span class="synapse-jump-dot" style="background:${escapeHtml(n?.nodeColor || '#60a5fa')}"></span>${escapeHtml(nName)}</button>`;
         }).join('')}
       </div>`
    : `<p class="text-[11px] ui-ink-muted mt-1.5">${escapeHtml(strings.independent ?? '')}</p>`;
  const neighborsHtml = `<div class="mt-4 pt-3.5 border-t ui-divider">
         <p class="text-[11px] font-semibold uppercase tracking-wider ui-ink-muted">${escapeHtml(strings.connected)}</p>
         ${neighborsInner}
       </div>`;

  return `
    <div class="flex items-start justify-between gap-2.5">
      <div class="flex items-center gap-3 min-w-0">
        <div class="w-10 h-10 rounded-xl svc-icon ${escapeHtml(svc.iconClass || 'svc-icon--default')} flex items-center justify-center shrink-0">${svc.iconSvg || ''}</div>
        <div class="min-w-0">
          <div class="text-[11px] ui-ink-muted truncate">${escapeHtml(category)}</div>
          <h2 class="text-base font-bold ui-ink tracking-tight truncate">${escapeHtml(name)}</h2>
        </div>
      </div>
      <span class="status-lifecycle-chip shrink-0 mt-1" data-status="${escapeHtml(tone)}">${escapeHtml(statusLabel)}</span>
    </div>
    <p class="mt-3.5 text-[13px] ui-ink-sub leading-relaxed">${escapeHtml(description)}</p>
    ${tagsHtml}
    <p class="mt-3 text-[11px] font-mono ui-ink-muted">${escapeHtml(metaParts.join(' · '))}</p>
    ${neighborsHtml}
    <div class="mt-4 pt-3.5 border-t ui-divider">
      <a href="${escapeHtml(svc.url || `https://${svc.domain}`)}" target="_blank" rel="noopener noreferrer" data-service-link data-svc-id="${escapeHtml(svc.id)}" class="svc-open-btn cursor-pointer">
        <span>${escapeHtml(strings.open)}</span>${ARROW_SVG}
      </a>
    </div>`;
}
