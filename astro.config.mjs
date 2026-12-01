import { writeFile } from 'node:fs/promises';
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

export default defineConfig({
  site: 'https://yunyun.page',
  output: 'static',
  integrations: [sitemap(), buildVersionIntegration],
  vite: {
    plugins: [tailwindcss()],
    define: {
      'import.meta.env.PUBLIC_BUILD_ID': JSON.stringify(BUILD_ID),
    },
  },
});
