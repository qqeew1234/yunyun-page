import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateProjectsData } from './lib/validate-projects.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const requireLive = process.argv.includes('--live');

async function readJson(path) {
  return JSON.parse(await readFile(resolve(ROOT_DIR, path), 'utf8'));
}

const registry = await readJson('src/data/projects.registry.json');
const generated = await readJson('src/data/projects.generated.json');
const publicProjects = await readJson('public/projects.json');

const errors = validateProjectsData({ registry, generated, publicProjects, requireLive });
if (errors.length > 0) {
  console.error('[validate-projects] 데이터 검증 실패:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(
  `[validate-projects] OK: ${generated.projects.length}개 프로젝트 (source: ${generated.source})`
);
