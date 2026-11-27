export interface NavItem {
  label: string;
  href: string;
}

export const SITE = {
  name: '윤윤',
  englishName: 'YunYun',
  domain: 'yunyun.page',
  url: 'https://yunyun.page',
  locale: 'ko_KR',
  tagline: '윤윤이 운영하는 웹 서비스와 앱을 한곳에서 연결하는 공식 허브',
  description:
    '윤윤(YunYun)이 개발·운영하는 모든 웹 서비스와 앱(진짜 피부과 찾기, FeedLog, 일요일 요정 등)을 모아 안내하는 공식 허브입니다.',
} as const;

export const BUSINESS = {
  companyName: '윤윤',
  englishName: 'YunYun',
  registrationNumber: '612-15-18331',
  openingDate: '2026년 11월 3일',
  openingDateIso: '2026-11-03',
  businessCategory: '정보통신업',
  businessItem: '응용 소프트웨어 개발 및 공급업',
  email: 'contact@yunyun.page',
  mailOrderSalesNumber: '',
} as const;

const rawAdsenseId = (import.meta.env.PUBLIC_ADSENSE_ID || 'ca-pub-9098111689486045').trim();

export const ADSENSE = {
  publisherId: rawAdsenseId,
  isEnabled: /^ca-pub-\d{10,20}$/.test(rawAdsenseId),
} as const;

export const NAV_ITEMS: NavItem[] = [
  { label: '홈', href: '/' },
  { label: '소개', href: '/about' },
  { label: '고객지원', href: '/support' },
  { label: '문의', href: '/contact' },
];
