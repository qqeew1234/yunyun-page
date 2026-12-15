# yunyun.page — 윤윤(YunYun) 공식 서비스 허브

**윤윤(YunYun)**이 개발·운영하는 모든 웹 서비스와 앱을 한곳에 연결하는 중앙 허브(`https://yunyun.page`)입니다.
Cloudflare Workers + Static Assets + KV + GitHub Actions 기반으로 운영되며, 하위 도메인(`*.yunyun.page`)에서는 헤더 브랜드 링크(로고 `logo-mark.svg` + `favicon.svg` 직결)로 허브에 연결하고, 자동 갱신 프로젝트 목록(`projects.json`)을 제공합니다.

## 주요 구성

- **메인 허브 런처 (`/`)**: `projects.json` 기반 뉴럴 은하/관계 그리드 2뷰, 카테고리·검색 필터, 선택 서비스 인스펙터, Three.js 뉴럴 은하(로그 나선 은하 입자·나선팔 위 서비스 노드 캡슐·드래그 궤도 카메라), 공식 사업자 요약
- **레거시 임베드 스텁 (`/nav.js`)**: 플로팅 허브 위젯은 헤더 브랜드 링크로 전환됨. 기존 `<script src="https://yunyun.page/nav.js">` 태그가 남은 하위 사이트에서 404가 나지 않도록 빈 no-op 스크립트를 유지 (아무 DOM도 그리지 않음)
- **중앙 데이터 (`/projects.json`)**: 동기화는 Cloudflare Cron Trigger(`wrangler.jsonc`의 `17 * * * *`, 매시 17분 UTC/KST)가 담당 — Worker가 Cloudflare DNS 레코드를 조회해 KV(`PROJECTS_KV`)를 직접 갱신한다. GitHub Actions의 `schedule`은 이 저장소에서 발화하지 않아 수동 실행/검증용으로만 유지한다. Worker는 KV의 `projects.json` 서빙과 번들 폴백도 담당한다(KV가 비어 있으면 빌드 시 번들본으로 폴백). 허브 중앙 코어 클릭 시 최신 `projects.json`을 즉시 재조회해 반영
- **자동 배포 (`.github/workflows/deploy.yml`)**: `master` 브랜치 푸시 시 Astro/Worker 타입 검사·단위 테스트·데이터/빌드 검증 후 Cloudflare Workers로 자동 배포

## 로컬 명령어

```bash
# 의존성 설치
npm install

# DNS 레코드 기반 projects.json 로컬 수동 동기화 (운영 동기화는 GitHub Actions 전담)
npm run sync:projects

# 개발 서버 실행 (http://localhost:4321)
npm run dev

# 타입 및 Astro / Worker 검사
npm run check
npm run check:worker

# 단위 테스트 (node:test, 외부 의존성 없음)
npm test

# 프로젝트 데이터 스키마 검증 / 빌드 산출물 검증 (CSP 해시·SEO·No-JS 폴백)
npm run validate:data
npm run validate:build

# 전체 검증: 타입 검사 + 테스트 + 데이터 검증 + 빌드 + 빌드 검증
npm run verify

# 프로덕션 빌드 (dist/ 생성)
npm run build

# 동기화 + 빌드 + Cloudflare Workers 배포
npm run deploy
```

## 서비스 메타데이터 관리

- 자동 제외 규칙·개별 서비스 메타데이터 덮어쓰기: [src/data/projects.registry.json](src/data/projects.registry.json)
- 사이트 및 사업자 설정: [src/config/site.ts](src/config/site.ts)
- Google AdSense 게시자 ID: `PUBLIC_ADSENSE_ID` 환경변수 또는 [src/config/site.ts](src/config/site.ts) 기본값 + [public/ads.txt](public/ads.txt)
