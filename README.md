# yunyun.page — 윤윤(YunYun) 공식 서비스 허브

**윤윤(YunYun)**이 개발·운영하는 모든 웹 서비스와 앱을 한곳에 연결하는 중앙 허브(`https://yunyun.page`)입니다.
Cloudflare Workers + Static Assets + KV + Cron Trigger 기반으로 운영되며, 하위 도메인(`*.yunyun.page`)용 공통 앱 스위처(`nav.js`)와 자동 갱신 프로젝트 목록(`projects.json`)을 제공합니다.

## 주요 구성

- **메인 허브 런처 (`/`)**: `projects.json` 기반 서비스 카드 그리드, 플랫폼 필터, 공식 사업자 요약
- **소개 (`/about`)**: 스튜디오 안내 및 사업자 등록 정보
- **고객지원 (`/support`)**: 스토어 심사 대응 고객지원 안내 및 서비스 목록
- **문의 (`/contact`)**: 공식 이메일(`contact@yunyun.page`) 및 FAQ
- **정책 (`/privacy`, `/terms`)**: Google AdSense·쿠키 안내가 포함된 개인정보처리방침 및 이용약관
- **공통 위젯 (`/nav.js`)**: Shadow DOM 기반 우측 상단 와플 앱 스위처 Web Component
- **중앙 데이터 (`/projects.json`)**: 매일 KST 00:00(`0 15 * * *`) Cron으로 Cloudflare DNS 레코드를 조회해 KV(`PROJECTS_KV`)를 자동 갱신

## 로컬 명령어

```bash
# 의존성 설치
npm install

# DNS 레코드 기반 projects.json 수동 동기화
npm run sync:projects

# 개발 서버 실행 (http://localhost:4321)
npm run dev

# 타입 및 Astro 검사
npm run check

# 프로덕션 빌드 (dist/ 생성)
npm run build

# 동기화 + 빌드 + Cloudflare Workers 배포
npm run deploy
```

## 서비스 메타데이터 관리

- 자동 제외 규칙·개별 서비스 메타데이터 덮어쓰기: [src/data/projects.registry.json](src/data/projects.registry.json)
- 사이트 및 사업자 설정: [src/config/site.ts](src/config/site.ts)
- Google AdSense 게시자 ID: `PUBLIC_ADSENSE_ID` 환경변수 또는 [src/config/site.ts](src/config/site.ts) 기본값 + [public/ads.txt](public/ads.txt)
