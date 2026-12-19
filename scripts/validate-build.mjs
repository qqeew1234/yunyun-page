import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = resolve(ROOT_DIR, 'dist');
const errors = [];

async function collectFiles(dir, suffix) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await collectFiles(full, suffix)));
    else if (entry.name.endsWith(suffix)) out.push(full);
  }
  return out;
}

const htmlFiles = await collectFiles(DIST, '.html');
const htmlByName = new Map();
for (const file of htmlFiles) {
  htmlByName.set(file.slice(DIST.length + 1).replaceAll('\\', '/'), await readFile(file, 'utf8'));
}
const indexHtml = htmlByName.get('index.html');
const notFoundHtml = htmlByName.get('404.html');
if (!indexHtml) errors.push('dist/index.html이 없습니다. 먼저 빌드하세요.');
if (!notFoundHtml) errors.push('dist/404.html이 없습니다. 먼저 빌드하세요.');

// 소스맵 노출 금지
for (const map of await collectFiles(DIST, '.map')) {
  errors.push(`소스맵 산출물이 포함되어 있습니다: ${map.slice(DIST.length + 1)}`);
}

// CSP 해시가 인라인 스크립트와 정확히 일치하는지 (양방향)
const headers = await readFile(resolve(DIST, '_headers'), 'utf8');
const cspHashes = new Set([...headers.matchAll(/'sha256-([^']+)'/g)].map((m) => m[1]));
const inlineHashes = new Set();
for (const [name, html] of htmlByName) {
  for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    inlineHashes.add(createHash('sha256').update(match[1], 'utf8').digest('base64'));
  }
  // CSP 해시 없이 실행되는 인라인 이벤트 핸들러 금지
  if (/\son(click|input|submit|pointerenter|pointerleave|keydown|keyup|change|focus|blur)\s*=/i.test(html)) {
    errors.push(`${name}: 인라인 이벤트 핸들러(on*)가 남아 있습니다.`);
  }
  for (const img of html.match(/<img\b[^>]*>/gi) ?? []) {
    if (!/\bwidth="/.test(img) || !/\bheight="/.test(img)) {
      errors.push(`${name}: width/height 없는 <img> 태그가 있습니다 (CLS 위험): ${img.slice(0, 120)}`);
    }
  }
}
for (const hash of inlineHashes) {
  if (!cspHashes.has(hash)) errors.push(`CSP에 인라인 스크립트 해시가 없습니다: sha256-${hash}`);
}
for (const hash of cspHashes) {
  if (!inlineHashes.has(hash)) errors.push(`CSP 해시에 대응하는 인라인 스크립트가 없습니다: sha256-${hash}`);
}
if (!headers.includes('Content-Security-Policy:')) errors.push('_headers에 CSP가 없습니다.');
if (!headers.includes('X-Content-Type-Options: nosniff')) errors.push('_headers에 nosniff가 없습니다.');

if (indexHtml) {
  if (!indexHtml.includes('<link rel="canonical" href="https://yunyun.page/">')) {
    errors.push('index.html canonical이 https://yunyun.page/가 아닙니다.');
  }
  if (!indexHtml.includes('property="og:image"')) errors.push('index.html에 og:image가 없습니다.');
  if (!indexHtml.includes('content="https://yunyun.page/og-image.png?v=night"')) {
    errors.push('index.html og:image가 /og-image.png?v=night가 아닙니다.');
  }
  if (!indexHtml.includes('property="og:image:width" content="1200"')) {
    errors.push('index.html og:image:width가 1200이 아닙니다.');
  }
  if (!/<noscript>/.test(indexHtml)) errors.push('index.html에 noscript 폴백이 없습니다.');
  if (!indexHtml.includes('href="/privacy"') || !indexHtml.includes('href="/terms"')) {
    errors.push('index.html 푸터에 개인정보처리방침/이용약관 링크가 없습니다.');
  }

  const projects = JSON.parse(await readFile(resolve(ROOT_DIR, 'src/data/projects.generated.json'), 'utf8'));
  const noscript = indexHtml.match(/<noscript>([\s\S]*?)<\/noscript>/)?.[1] ?? '';
  for (const project of projects.projects ?? []) {
    if (!noscript.includes(`href="${project.url}"`)) {
      errors.push(`noscript 폴백에 서비스 링크가 없습니다: ${project.url}`);
    }
  }
}

if (notFoundHtml && !notFoundHtml.includes('content="noindex, nofollow"')) {
  errors.push('404.html에 noindex 메타태그가 없습니다.');
}
if (notFoundHtml && /rel="canonical"/.test(notFoundHtml)) {
  errors.push('404.html에 self-canonical 링크가 남아 있습니다.');
}
const ogImage = await readFile(resolve(DIST, 'og-image.png')).catch(() => null);
if (!ogImage) errors.push('dist/og-image.png이 없습니다.');

const sitemapIndex = await readFile(resolve(DIST, 'sitemap-index.xml'), 'utf8').catch(() => null);
if (!sitemapIndex) errors.push('dist/sitemap-index.xml이 없습니다.');
const sitemap = await readFile(resolve(DIST, 'sitemap-0.xml'), 'utf8').catch(() => null);
if (sitemap) {
  if (!sitemap.includes('<loc>https://yunyun.page/</loc>')) errors.push('sitemap에 루트 URL이 없습니다.');
  if (sitemap.includes('404')) errors.push('sitemap에 404 페이지가 포함되어 있습니다.');
} else {
  errors.push('dist/sitemap-0.xml이 없습니다.');
}

if (errors.length > 0) {
  console.error('[validate-build] 빌드 검증 실패:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(`[validate-build] OK: HTML ${htmlFiles.length}개, CSP 해시 ${inlineHashes.size}개 일치, 소스맵 0개, 인라인 핸들러 0개`);
