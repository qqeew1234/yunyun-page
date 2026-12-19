import { describe, test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

const bundledPayload = JSON.parse(
  await readFile(new URL('../src/data/projects.generated.json', import.meta.url), 'utf8')
);

const validPayload = {
  schemaVersion: 1,
  hub: { name: '윤윤', url: 'https://yunyun.page' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  source: 'cloudflare-dns',
  projects: [
    {
      id: 'svc',
      name: { ko: '서비스', en: 'Service' },
      description: '설명',
      url: 'https://svc.yunyun.page',
      hostname: 'svc.yunyun.page',
      category: '웹',
      platforms: ['Web'],
      status: 'live',
      icon: 'https://svc.yunyun.page/favicon.ico',
      order: 1,
    },
  ],
};

function createEnv(kvValue, assetBody = 'asset-ok') {
  return {
    PROJECTS_KV: {
      get: async () => {
        if (kvValue instanceof Error) throw kvValue;
        return kvValue;
      },
    },
    ASSETS: {
      fetch: async (request) => {
        const path = new URL(request.url).pathname;
        if (path === '/version.json') {
          return new Response(JSON.stringify({ version: 'test-build', builtAt: '2026-01-01T00:00:00.000Z' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=0' },
          });
        }
        if (path === '/404.html') {
          return new Response('<h1>404</h1>', { status: 200, headers: { 'Content-Type': 'text/html' } });
        }
        return new Response(assetBody, { status: 200 });
      },
    },
  };
}

let worker;

before(async () => {
  // TypeScript Worker를 테스트 시점에 번들링한다 (node --test와 별도 빌드 단계 불필요).
  const result = await build({
    entryPoints: ['worker/index.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
  });
  const code = result.outputFiles[0].text;
  const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  worker = (await import(url)).default;
});

describe('worker /projects.json', () => {
  test('KV 정상 페이로드를 그대로 서빙한다', async () => {
    const env = createEnv(JSON.stringify(validPayload));
    const res = await worker.fetch(new Request('https://yunyun.page/projects.json'), env);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    const body = await res.json();
    assert.equal(body.source, 'cloudflare-dns');
    assert.equal(body.projects[0].id, 'svc');
  });

  test('KV가 비어 있으면 번들 폴백을 서빙한다', async () => {
    const env = createEnv(null);
    const res = await worker.fetch(new Request('https://yunyun.page/projects.json'), env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.projects.length, bundledPayload.projects.length);
    assert.equal(body.source, bundledPayload.source);
  });

  test('KV JSON 파싱 실패 시 번들 폴백으로 복구한다', async () => {
    const env = createEnv('{not-json');
    const res = await worker.fetch(new Request('https://yunyun.page/projects.json'), env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.projects.length, bundledPayload.projects.length);
    assert.equal(body.source, bundledPayload.source);
  });

  test('OPTIONS 204, POST 405, HEAD 본문 없음', async () => {
    const env = createEnv(JSON.stringify(validPayload));
    const options = await worker.fetch(new Request('https://yunyun.page/projects.json', { method: 'OPTIONS' }), env);
    assert.equal(options.status, 204);

    const post = await worker.fetch(new Request('https://yunyun.page/projects.json', { method: 'POST' }), env);
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD, OPTIONS');

    const head = await worker.fetch(new Request('https://yunyun.page/projects.json', { method: 'HEAD' }), env);
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.ok(Number(head.headers.get('content-length')) > 0);
  });
});

describe('worker /version.json', () => {
  test('쿼리 스트링이 있어도 no-store 헤더로 최신 에셋을 서빙한다', async () => {
    const env = createEnv(JSON.stringify(validPayload));
    const res = await worker.fetch(new Request('https://yunyun.page/version.json?t=123456'), env);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(res.headers.get('pragma'), 'no-cache');
    assert.equal(res.headers.get('etag'), null);
    assert.deepEqual(await res.json(), { version: 'test-build', builtAt: '2026-01-01T00:00:00.000Z' });
  });
});

describe('worker /health', () => {
  test('KV 정상 시 ok=true', async () => {
    const env = createEnv(JSON.stringify(validPayload));
    const res = await worker.fetch(new Request('https://yunyun.page/health'), env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.kv.ok, true);
    assert.equal(body.kv.state, 'populated');
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
  });

  test('KV 읽기 실패 시 503과 ok=false를 반환한다', async () => {
    const env = createEnv(new Error('kv down'));
    const res = await worker.fetch(new Request('https://yunyun.page/health'), env);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.kv.ok, false);
  });
});

describe('worker /404', () => {
  test('직접 접근 시 404 상태와 404 본문을 반환한다', async () => {
    const env = createEnv(JSON.stringify(validPayload));
    const res = await worker.fetch(new Request('https://yunyun.page/404'), env);
    assert.equal(res.status, 404);
    assert.match(await res.text(), /<h1>404<\/h1>/);
  });
});