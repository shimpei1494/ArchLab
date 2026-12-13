import type { CodexApi } from '../shared/codex';
import type { ProjectApi } from '../shared/project';

declare global {
  interface Window {
    project: ProjectApi;
    repository: import('../shared/repository').RepositoryApi;
    codex: CodexApi;
  }
}
