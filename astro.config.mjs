import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

const BUILD_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const buildVersionIntegration = {
  name: 'build-version',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      await writeFile(
        new URL('version.json', dir),
        JSON.stringify({ version: BUILD_ID, builtAt: new Date().toISOString() }) + '\n',
        'utf8',
      );
    },
  },
};

// 빌드된 HTML의 인라인 <script> 내용 해시를 CSP script-src에 주입한다.
// _headers의 __INLINE_SCRIPT_HASHES__ 플레이스홀더를 실제 sha256 해시 목록으로 교체.
async function collectHtmlFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const child = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) files.push(...(await collectHtmlFiles(child)));
    else if (entry.name.endsWith('.html')) files.push(child);
  }
  return files;
}

const cspHashIntegration = {
  name: 'csp-inline-script-hashes',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const htmlFiles = await collectHtmlFiles(dir);
      const hashes = new Set();
      for (const file of htmlFiles) {
        const html = await readFile(file, 'utf8');
        for (const match of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
          const digest = createHash('sha256').update(match[1], 'utf8').digest('base64');
          hashes.add(`'sha256-${digest}'`);
        }
      }
      const headersPath = new URL('_headers', dir);
      const headers = await readFile(headersPath, 'utf8');
      const joined = hashes.size > 0 ? [...hashes].sort().join(' ') : `'unsafe-inline'`;
      await writeFile(headersPath, headers.replaceAll('__INLINE_SCRIPT_HASHES__', joined), 'utf8');
    },
  },
};

export default defineConfig({
  site: 'https://yunyun.page',
  output: 'static',
  build: {
    sourcemap: false,
  },
  integrations: [sitemap(), buildVersionIntegration, cspHashIntegration],
  vite: {
    plugins: [tailwindcss()],
    define: {
      'import.meta.env.PUBLIC_BUILD_ID': JSON.stringify(BUILD_ID),
    },
  },
});
