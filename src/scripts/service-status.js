// 서비스 상태 문자열 → 표시 톤/라벨 매핑 (SSR 프론트매터와 클라이언트 refresh가 공유).

export function resolveServiceStatus(status) {
  if (status === 'beta') {
    return { tone: 'active', label: { ko: '관측 중 · 베타', en: 'Observing · Beta' } };
  }
  if (status === 'degraded' || status === 'maintenance' || status === 'coming_soon' || status === 'standby') {
    return { tone: 'standby', label: { ko: '지연 · 점검 중', en: 'Degraded · Maintenance' } };
  }
  if (status === 'offline' || status === 'error' || status === 'down') {
    return { tone: 'error', label: { ko: '장애 · 오프라인', en: 'Offline · Outage' } };
  }
  if (status === 'inactive') {
    return { tone: 'inactive', label: { ko: '비관측', en: 'Inactive' } };
  }
  return { tone: 'active', label: { ko: '관측 중', en: 'Observing' } };
}
