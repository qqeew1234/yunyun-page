// 구현은 shared/projects-sync.mjs에 있고, 이 파일은 타입 포함 셸이다.
export { buildProjectsPayload, fetchAllDnsRecords } from '../shared/projects-sync.mjs';
export type {
  DnsRecordLike,
  LiveMeta,
  ProjectItem,
  ProjectsPayload,
  ProjectsRegistry,
  ProjectStatus,
} from '../shared/projects-sync.mjs';
