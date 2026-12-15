import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectsPayload,
  decodeHtmlEntities,
  extractMetaFromHtml,
  fetchAllDnsRecords,
  normalizeSiteTitle,
} from '../scripts/lib/projects-sync.mjs';

const baseRegistry = {
  excludeHostnames: ['www.yunyun.page'],
  excludePatterns: ['-media$', '^api$', '^cdn$'],
  manualProjects: [],
  overrides: {},
};

describe('decodeHtmlEntities / normalizeSiteTitle', () => {
  test('명명·숫자 엔티티를 디코딩한다', () => {
    assert.equal(decodeHtmlEntities('Tom &amp; Jerry &#39;25 &quot;x&quot;'), 'Tom & Jerry \'25 "x"');
    assert.equal(decodeHtmlEntities('&#x41;&#66;'), 'AB');
  });

  test('제목은 구분자 앞 부분만 유지한다', () => {
    assert.equal(normalizeSiteTitle('서비스 | YunYun'), '서비스');
    assert.equal(normalizeSiteTitle(''), undefined);
    assert.equal(normalizeSiteTitle(undefined), undefined);
  });
});

describe('extractMetaFromHtml', () => {
  test('title/description/icon을 추출하고 상대 icon을 절대 URL로 바꾼다', () => {
    const html = `<html><head>
      <title>내 서비스 | 브랜드</title>
      <meta content='설명 &amp; 소개' name="description">
      <link rel="shortcut icon" href="/favicon.svg">
    </head></html>`;
    const meta = extractMetaFromHtml(html, 'https://svc.yunyun.page/');
    assert.equal(meta.title, '내 서비스');
    assert.equal(meta.description, '설명 & 소개');
    assert.equal(meta.icon, 'https://svc.yunyun.page/favicon.svg');
  });

  test('작은따옴표 속성에 isn\'t 같은 설명이 잘리지 않는다', () => {
    const html = `<meta name="description" content="it's fine">`;
    assert.equal(extractMetaFromHtml(html, 'https://a.b/').description, "it's fine");
  });
});

describe('buildProjectsPayload', () => {
  const dns = [
    { type: 'A', name: 'svc.yunyun.page', content: '1.2.3.4' },
    { type: 'CNAME', name: 'cdn.yunyun.page', content: 'x' },
    { type: 'A', name: 'www.yunyun.page', content: '1.2.3.4' },
    { type: 'A', name: 'feedlog-media.yunyun.page', content: '1.2.3.4' },
    { type: 'A', name: 'bucket.yunyun.page', content: 'bucket.r2.dev' },
    { type: 'TXT', name: 'txtsvc.yunyun.page', content: 'v=spf1' },
    { type: 'AAAA', name: 'deep.sub.yunyun.page', content: '::1' },
    { type: 'A', name: 'yunyun.page', content: '1.2.3.4' },
    { type: 'A', name: 'svc.yunyun.page', content: '5.6.7.8' },
  ];

  test('제외 규칙·R2·다단계·TXT를 걸러 중복을 제거한다', async () => {
    const payload = await buildProjectsPayload({ dnsRecords: dns, registry: baseRegistry });
    assert.deepEqual(payload.projects.map((p) => p.id), ['svc']);
    assert.equal(payload.projects[0].hostname, 'svc.yunyun.page');
  });

  test('override가 liveMeta보다 우선하고 필드 기본값이 채워진다', async () => {
    const registry = {
      ...baseRegistry,
      overrides: { svc: { name: { ko: '공식 이름', en: 'Official Name' }, order: 1 } },
    };
    const payload = await buildProjectsPayload({
      dnsRecords: dns,
      registry,
      fetchLiveMeta: true,
      metaFetcher: async () => ({ title: '라이브 제목' }),
    });
    assert.deepEqual(payload.projects[0].name, { ko: '공식 이름', en: 'Official Name' });
    assert.equal(payload.projects[0].status, 'live');
    assert.deepEqual(payload.projects[0].platforms, ['Web']);
  });

  test('override의 tags/shortName이 페이로드에 전달되고, 없으면 생략된다', async () => {
    const registry = {
      ...baseRegistry,
      overrides: {
        svc: {
          name: { ko: '공식 이름', en: 'Official Name' },
          order: 1,
          tags: ['의료', '지도'],
          shortName: { ko: '공식 이름', en: 'Official' },
        },
      },
    };
    const payload = await buildProjectsPayload({
      dnsRecords: dns,
      registry,
    });
    assert.deepEqual(payload.projects[0].tags, ['의료', '지도']);
    assert.deepEqual(payload.projects[0].shortName, { ko: '공식 이름', en: 'Official' });

    const plain = await buildProjectsPayload({ dnsRecords: dns, registry: baseRegistry });
    assert.equal('tags' in plain.projects[0], false);
    assert.equal('shortName' in plain.projects[0], false);
  });

  test('override가 있어도 liveMeta.icon이 있으면 최신 파비콘을 우선 사용한다', async () => {
    const registry = {
      ...baseRegistry,
      overrides: {
        svc: {
          name: { ko: '공식 이름', en: 'Official Name' },
          icon: 'https://svc.yunyun.page/old-icon.png',
          order: 1,
        },
      },
    };
    const withLiveIcon = await buildProjectsPayload({
      dnsRecords: [{ type: 'A', name: 'svc.yunyun.page', content: '1.1.1.1' }],
      registry,
      metaFetcher: async () => ({ icon: 'https://svc.yunyun.page/new-favicon.svg' }),
    });
    assert.equal(withLiveIcon.projects[0].icon, 'https://svc.yunyun.page/new-favicon.svg');

    const fallbackIcon = await buildProjectsPayload({
      dnsRecords: [{ type: 'A', name: 'svc.yunyun.page', content: '1.1.1.1' }],
      registry,
      metaFetcher: async () => ({}),
    });
    assert.equal(fallbackIcon.projects[0].icon, 'https://svc.yunyun.page/old-icon.png');
  });

  test('override가 없으면 주입된 metaFetcher 결과를 사용한다', async () => {
    const payload = await buildProjectsPayload({
      dnsRecords: [{ type: 'A', name: 'svc.yunyun.page', content: '1.1.1.1' }],
      registry: baseRegistry,
      metaFetcher: async () => ({ title: '라이브 제목', description: '설명', icon: 'https://i/x.png' }),
    });
    assert.deepEqual(payload.projects[0].name, { ko: '라이브 제목', en: '라이브 제목' });
    assert.equal(payload.projects[0].order, 99);
  });

  test('override 이름의 ko가 비어 있으면 en으로 폴백한다', async () => {
    const registry = {
      ...baseRegistry,
      overrides: {
        svc: {
          name: { ko: '', en: 'Official' },
          shortName: { ko: '', en: 'Off' },
          order: 1,
        },
      },
    };
    const payload = await buildProjectsPayload({ dnsRecords: dns, registry });
    assert.deepEqual(payload.projects[0].name, { ko: 'Official', en: 'Official' });
    assert.deepEqual(payload.projects[0].shortName, { ko: 'Off', en: 'Off' });
  });

  test('manualProjects는 중복 id를 건너뛰고 hostname을 유도한다', async () => {
    const registry = {
      ...baseRegistry,
      manualProjects: [
        { id: 'svc', name: '중복', description: 'd', url: 'https://dup.example', category: 'c', platforms: ['Web'], status: 'live', icon: 'https://i/x.png', order: 9 },
        { id: 'ext', name: '외부', description: 'd', url: 'https://ext.example/path', category: 'c', platforms: ['Web'], status: 'beta', icon: 'https://i/x.png', order: 5 },
      ],
    };
    const payload = await buildProjectsPayload({
      dnsRecords: [{ type: 'A', name: 'svc.yunyun.page', content: '1.1.1.1' }],
      registry,
    });
    assert.deepEqual(payload.projects.map((p) => p.id), ['ext', 'svc']);
    assert.equal(payload.projects.find((p) => p.id === 'ext').hostname, 'ext.example');
  });

  test('order는 잘못된 정규식 패턴이면 예외를 던진다 (검증기에서 사전 검출)', async () => {
    await assert.rejects(
      buildProjectsPayload({ dnsRecords: [], registry: { ...baseRegistry, excludePatterns: ['('] } }),
      /Invalid regular expression/
    );
  });
});

describe('fetchAllDnsRecords', () => {
  test('total_pages를 따라 페이지네이션한다', async () => {
    const pages = {
      1: { success: true, result: [{ name: 'a' }], result_info: { total_pages: 2 } },
      2: { success: true, result: [{ name: 'b' }], result_info: { total_pages: 2 } },
    };
    const seen = [];
    const fetchImpl = async (url) => {
      const page = Number(new URL(url).searchParams.get('page'));
      seen.push(page);
      return { ok: true, json: async () => pages[page] };
    };
    const records = await fetchAllDnsRecords({ token: 't', zoneId: 'z', fetchImpl });
    assert.deepEqual(records.map((r) => r.name), ['a', 'b']);
    assert.deepEqual(seen, [1, 2]);
  });

  test('result_info가 없으면 짧은 페이지에서 멈춘다', async () => {
    const fetchImpl = async () => ({ ok: true, json: async () => ({ success: true, result: [{ name: 'a' }] }) });
    const records = await fetchAllDnsRecords({ token: 't', zoneId: 'z', fetchImpl });
    assert.equal(records.length, 1);
  });

  test('API 실패 시 예외를 던진다', async () => {
    const fetchImpl = async () => ({ ok: false, status: 403, json: async () => ({}) });
    await assert.rejects(
      fetchAllDnsRecords({ token: 't', zoneId: 'z', fetchImpl }),
      /HTTP 403/
    );
  });
});
