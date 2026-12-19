# yunyun.page — 윤윤(YunYun) 공식 서비스 허브

**윤윤(YunYun)**이 개발·운영하는 모든 웹 서비스와 앱을 한곳에 연결하는 중앙 허브(`https://yunyun.page`)입니다.
Cloudflare Workers + Static Assets + KV + GitHub Actions 기반으로 운영되며, 하위 도메인(`*.yunyun.page`)에서는 헤더 브랜드 링크(로고 `logo-mark.svg` + `favicon.svg` 직결)로 허브에 연결하고, 자동 갱신 프로젝트 목록(`projects.json`)을 제공합니다.

## 주요 구성

- **메인 허브 런처 (`/`)**: `projects.json` 기반 에디토리얼 서비스 디렉토리(데스크톱 적응형 2열 페이지네이션 그리드·모바일 리스트), 카테고리·검색 필터, 한/영(KO/EN) 전환, Night Halftone 다크 테마, 실시간 동기화 버튼, 공식 사업자 요약
- **레거시 임베드 스텁 (`/nav.js`)**: 플로팅 허브 위젯은 헤더 브랜드 링크로 전환됨. 기존 `<script src="https://yunyun.page/nav.js">` 태그가 남은 하위 사이트에서 404가 나지 않도록 빈 no-op 스크립트를 유지 (아무 DOM도 그리지 않음)
- **중앙 데이터 (`/projects.json`)**: 동기화는 GitHub Actions가 단독 담당 — 매시간 17분(`17 * * * *`) 스케줄(`.github/workflows/sync-projects.yml`)로 Cloudflare DNS 레코드를 조회해 KV(`PROJECTS_KV`)를 자동 갱신한다. Worker는 KV의 `projects.json` 읽기/서빙과 번들 폴백만 담당하고 동기화 쓰기는 하지 않음 (KV가 비어 있으면 빌드 시 번들본으로 폴백). 페이지는 로드 시 최신 `projects.json`을 조용히 재조회해 반영한다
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

## 운영 기능 및 엔드포인트

- **업데이트 감지**: `astro.config.mjs`가 빌드마다 `/version.json`에 buildId를 기록하고, `src/components/UpdatePrompt.astro`가 3분 간격으로 폴링해 새 배포를 감지하면 자동 새로고침합니다. Worker가 `/version.json`을 `no-store`로 직접 서빙하므로 엣지 캐시에 묶이지 않습니다.
- **Google AdSense**: [src/config/site.ts](src/config/site.ts)의 `PUBLIC_ADSENSE_ID` 또는 기본값 + [public/ads.txt](public/ads.txt)를 사용합니다. 현재는 광고 스크립트를 기본 로드하며, 광고 슬롯을 추가하기 전까지는 실제 광고가 표시되지 않을 수 있습니다.
- **헬스체크**: `GET /health`는 Worker 상태와 `PROJECTS_KV` 읽기 상태(`kv.state`, `kv.fallback`)를 JSON으로 반환합니다.
- **정책 페이지**: `/privacy`(개인정보처리방침, AdSense 쿠키·Cloudflare 로그 안내), `/terms`(이용약관) 정적 페이지를 제공합니다.
- **DNS 읽기 토큰 폴백**: `scripts/sync-projects.mjs`는 `CF_DNS_READ_TOKEN`이 있으면 우선 사용하고, 없으면 `CLOUDFLARE_API_TOKEN`으로 Cloudflare DNS를 조회합니다.

## 데이터 최신성 및 스케줄 주의

- GitHub Actions의 `schedule`은 best-effort이며 지연될 수 있습니다. `sync-projects.yml`은 매시간 17분 cron으로 설정되어 있지만 실제 실행 간격은 길어질 수 있습니다. 생성된 `src/data/projects.generated.json`은 실제 변경이 있을 때만 자동 커밋되어 번들 폴백과 KV의 드리프트를 줄입니다.

## 배포 장애 시 롤백

1. Cloudflare Workers 이전 버전을 즉시 롤백합니다:
   ```bash
   npx wrangler rollback
   ```
2. 직전 정상 커밋을 확인하고 필요 시 되돌린 뒤 `master`에 푸시합니다.
3. `https://yunyun.page/version.json`, `/health`, `/`, `/projects.json` 순으로 상태를 확인합니다.
4. KV 데이터 이상 시 이전 `projects.json` 백업 값으로 복원합니다(`wrangler kv key put`).
