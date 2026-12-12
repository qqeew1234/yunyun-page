import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProjectsData } from '../scripts/lib/validate-projects.mjs';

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
    publicProjects: JSON.parse(JSON.stringify(generated)),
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

  test('public/projects.json 불일치와 잘못된 패턴을 검출한다', () => {
    const data = validData();
    data.publicProjects.projects = [];
    data.registry.excludePatterns = ['('];
    const errors = validateProjectsData(data);
    assert.ok(errors.some((e) => e.includes('일치하지 않')));
    assert.ok(errors.some((e) => e.includes('excludePatterns')));
  });

  test('requireLive는 registry 폴백 소스를 거부한다', () => {
    const data = validData();
    data.generated.source = 'registry-fallback';
    data.publicProjects.source = 'registry-fallback';
    assert.ok(validateProjectsData({ ...data, requireLive: true }).some((e) => e.includes('cloudflare-dns')));
    assert.deepEqual(validateProjectsData(data), []);
  });

  test('ko가 비어 있어도 en이 있으면 이름·짧은이름이 유효하다', () => {
    const data = validData();
    const pair = { ko: '', en: 'Service' };
    data.generated.projects[0].name = pair;
    data.publicProjects.projects[0].name = { ...pair };
    data.registry.overrides.svc.name = { ...pair };
    data.generated.projects[0].shortName = { en: 'Svc' };
    data.publicProjects.projects[0].shortName = { en: 'Svc' };
    assert.deepEqual(validateProjectsData(data), []);
  });

  test('name ko/en이 모두 비면 오류를 검출한다', () => {
    const data = validData();
    data.generated.projects[0].name = { ko: ' ', en: '' };
    data.publicProjects.projects[0].name = { ko: ' ', en: '' };
    assert.ok(validateProjectsData(data).some((e) => e.includes('.name')));
  });

  test('override id가 키와 다르면 오류', () => {
    const data = validData();
    data.registry.overrides = { svc: { id: 'other' } };
    assert.ok(validateProjectsData(data).some((e) => e.includes('키와 다릅니다')));
  });
});
