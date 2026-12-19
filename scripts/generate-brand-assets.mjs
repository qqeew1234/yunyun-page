import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = resolve(ROOT_DIR, 'public');

const KOREAN_FONT = "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', 'Pretendard', sans-serif";
const MONO_FONT = "'JetBrains Mono', 'Consolas', 'DejaVu Sans Mono', monospace";

async function renderPng(svg, size, outFile) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(resolve(PUBLIC_DIR, outFile));
}

function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  let offset = 6 + images.length * 16;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });

  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

function buildOpaqueSvg(svg, scale = 1.18) {
  const marker = '<g transform="translate(64 64) scale(1.18)">';
  if (!svg.includes(marker)) {
    throw new Error('favicon.svg의 브랜드 그룹 마커를 찾을 수 없습니다.');
  }
  return svg.replace(
    marker,
    `<rect width="128" height="128" fill="#08090C"/>\n  <g transform="translate(64 64) scale(${scale})">`
  );
}

function buildMaskableSvg(faviconSvg) {
  return buildOpaqueSvg(faviconSvg, 0.86);
}

function buildOgSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="accent-bar" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#47C6FF"/>
      <stop offset="100%" stop-color="#1F3FFF"/>
    </linearGradient>
    <radialGradient id="halftone-glow" cx="78%" cy="26%" r="58%">
      <stop offset="0%" stop-color="#1F3FFF" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#1F3FFF" stop-opacity="0"/>
    </radialGradient>
    <pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.25" fill="#47C6FF"/>
    </pattern>
    <radialGradient id="dots-mask-gradient" cx="78%" cy="26%" r="50%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="1"/>
      <stop offset="55%" stop-color="#FFFFFF" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <mask id="dots-mask">
      <rect width="1200" height="630" fill="url(#dots-mask-gradient)"/>
    </mask>
  </defs>

  <rect width="1200" height="630" fill="#08090C"/>
  <rect width="1200" height="630" fill="url(#halftone-glow)"/>
  <rect width="1200" height="630" fill="url(#dots)" mask="url(#dots-mask)" opacity="0.38"/>
  <rect x="0" y="0" width="10" height="630" fill="url(#accent-bar)"/>

  <text x="180" y="108" font-family=${JSON.stringify(MONO_FONT)} font-size="20" letter-spacing="3" fill="#47C6FF">YUNYUN / SERVICE HUB</text>
  <line x1="96" y1="152" x2="1104" y2="152" stroke="#D9FBFF" stroke-opacity="0.14" stroke-width="1"/>
  <rect x="96" y="184" width="56" height="5" fill="#1F3FFF"/>

  <text x="96" y="316" font-family=${JSON.stringify(KOREAN_FONT)} font-size="78" font-weight="700" fill="#D9FBFF">윤윤 · 서비스 허브</text>
  <text x="96" y="386" font-family=${JSON.stringify(KOREAN_FONT)} font-size="31" font-weight="400" fill="#9EB7BB">직접 만들고 운영하는 웹 서비스와 앱을 한곳에</text>

  <line x1="96" y1="496" x2="1104" y2="496" stroke="#D9FBFF" stroke-opacity="0.14" stroke-width="1"/>
  <text x="96" y="568" font-family=${JSON.stringify(KOREAN_FONT)} font-size="34" font-weight="700" fill="#D9FBFF">yunyun.page</text>
  <text x="1104" y="568" font-family=${JSON.stringify(MONO_FONT)} font-size="20" text-anchor="end" fill="#74878A">Web services &amp; apps</text>
</svg>`;
}

async function main() {
  const faviconSvg = await readFile(resolve(PUBLIC_DIR, 'favicon.svg'), 'utf8');
  const logoMaskSvg = await readFile(resolve(PUBLIC_DIR, 'logo-mark.svg'), 'utf8');

  const transparentSizes = [
    [16, 'favicon-16.png'],
    [32, 'favicon-32.png'],
    [48, 'favicon-48.png'],
    [192, 'icon-192.png'],
    [512, 'icon-512.png'],
  ];

  for (const [size, outFile] of transparentSizes) {
    await renderPng(faviconSvg, size, outFile);
  }

  // Apple 터치 아이콘과 maskable 아이콘은 플랫폼 요구사항상 불투명 배경을 유지합니다.
  await renderPng(buildOpaqueSvg(faviconSvg), 180, 'apple-touch-icon.png');
  await renderPng(buildMaskableSvg(faviconSvg), 512, 'icon-512-maskable.png');

  const icoSizes = [16, 32, 48];
  const icoImages = [];
  for (const size of icoSizes) {
    const data = await sharp(Buffer.from(faviconSvg)).resize(size, size).png().toBuffer();
    icoImages.push({ size, data });
  }
  await writeFile(resolve(PUBLIC_DIR, 'favicon.ico'), buildIco(icoImages));

  const logoBuffer = await sharp(Buffer.from(logoMaskSvg)).resize(64, 64).png().toBuffer();
  await sharp(Buffer.from(buildOgSvg()))
    .composite([{ input: logoBuffer, left: 96, top: 62 }])
    .png()
    .toFile(resolve(PUBLIC_DIR, 'og-image.png'));

  console.log('[brand-assets] generated favicon PNG/ICO, PWA icons (incl. maskable), and og-image.png');
}

await main();
