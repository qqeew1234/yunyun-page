import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProjectsData } from '../scripts/lib/validate-projects.mjs';
import { validateProjectsPayload } from '../shared/projects-schema.mjs';

function validData() {
  const project = {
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
  };
  const generated = {
    schemaVersion: 1,
    hub: { name: '윤윤', url: 'https://yunyun.page' },
    updatedAt: '2026-01-01T00:00:00.000Z',
    source: 'cloudflare-dns',
    projects: [project],
  };
  return {
    registry: { excludeHostnames: [], excludePatterns: [], manualProjects: [], overrides: { svc: { name: { ko: '서비스', en: 'Service' } } } },
    generated,
  };
}

describe('validateProjectsData', () => {
  test('정상 데이터는 오류가 없다', () => {
    assert.deepEqual(validateProjectsData(validData()), []);
  });

  test('중복 id·잘못된 status·hostname 불일치를 검출한다', () => {
    const data = validData();
    data.generated.projects.push({ ...data.generated.projects[0], status: 'unknown', hostname: 'other.example' });
    const errors = validateProjectsData(data);
    assert.ok(errors.some((e) => e.includes('중복')));
    assert.ok(errors.some((e) => e.includes('status')));
    assert.ok(errors.some((e) => e.includes('hostname')));
  });

  test('잘못된 패턴을 검출한다', () => {
    const data = validData();
    data.registry.excludePatterns = ['('];
    const errors = validateProjectsData(data);
    assert.ok(errors.some((e) => e.includes('excludePatterns')));
  });

  test('requireLive는 registry 폴백 소스를 거부한다', () => {
    const data = validData();
    data.generated.source = 'registry-fallback';
    assert.ok(validateProjectsData({ ...data, requireLive: true }).some((e) => e.includes('cloudflare-dns')));
    assert.deepEqual(validateProjectsData(data), []);
  });

  test('ko가 비어 있어도 en이 있으면 이름·짧은이름이 유효하다', () => {
    const data = validData();
    const pair = { ko: '', en: 'Service' };
    data.generated.projects[0].name = pair;
    data.registry.overrides.svc.name = { ...pair };
    data.generated.projects[0].shortName = { en: 'Svc' };
    assert.deepEqual(validateProjectsData(data), []);
  });

  test('name ko/en이 모두 비면 오류를 검출한다', () => {
    const data = validData();
    data.generated.projects[0].name = { ko: ' ', en: '' };
    assert.ok(validateProjectsData(data).some((e) => e.includes('.name')));
  });

  test('override id가 키와 다르면 오류', () => {
    const data = validData();
    data.registry.overrides = { svc: { id: 'other' } };
    assert.ok(validateProjectsData(data).some((e) => e.includes('키와 다릅니다')));
  });
});

describe('validateProjectsPayload', () => {
  const validPayload = () => JSON.parse(JSON.stringify(validData().generated));

  test('정상 페이로드는 오류가 없다', () => {
    assert.deepEqual(validateProjectsPayload(validPayload()), []);
  });

  test('name 한쪽이 누락되면 오류를 검출한다', () => {
    const missingEn = validPayload();
    delete missingEn.projects[0].name.en;
    assert.ok(validateProjectsPayload(missingEn).some((e) => e.includes('.name')));

    const missingKo = validPayload();
    delete missingKo.projects[0].name.ko;
    assert.ok(validateProjectsPayload(missingKo).some((e) => e.includes('.name')));
  });

  test('name이 모두 빈 문자열이면 오류를 검출한다', () => {
    const payload = validPayload();
    payload.projects[0].name = { ko: ' ', en: '' };
    assert.ok(validateProjectsPayload(payload).some((e) => e.includes('.name')));
  });

  test('필수 필드 누락·잘못된 값을 검출한다', () => {
    const payload = validPayload();
    delete payload.projects[0].description;
    delete payload.projects[0].icon;
    payload.projects[0].status = 'unknown';
    const errors = validateProjectsPayload(payload);
    assert.ok(errors.some((e) => e.includes('.description')));
    assert.ok(errors.some((e) => e.includes('.icon')));
    assert.ok(errors.some((e) => e.includes('.status')));
  });

  test('빈 projects 배열은 allowEmpty가 false면 오류, true면 통과한다', () => {
    const payload = validPayload();
    payload.projects = [];
    assert.ok(validateProjectsPayload(payload).length > 0);
    assert.ok(validateProjectsPayload(payload, { allowEmpty: false }).length > 0);
    assert.deepEqual(validateProjectsPayload(payload, { allowEmpty: true }), []);
  });

  test('schemaVersion·updatedAt·hub.url 오류를 검출한다', () => {
    const payload = validPayload();
    payload.schemaVersion = 2;
    payload.updatedAt = 'not-a-date';
    payload.hub = {};
    const errors = validateProjectsPayload(payload);
    assert.ok(errors.some((e) => e.includes('schemaVersion')));
    assert.ok(errors.some((e) => e.includes('updatedAt')));
    assert.ok(errors.some((e) => e.includes('hub.url')));
  });
});
