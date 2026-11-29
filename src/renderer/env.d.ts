import type { CodexApi } from '../shared/codex';
import type { ProjectApi } from '../shared/project';

declare global {
  interface Window {
    project: ProjectApi;
    codex: CodexApi;
  }
}
