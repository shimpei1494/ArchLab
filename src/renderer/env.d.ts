import type { ProjectApi } from '../shared/project';

declare global {
  interface Window {
    project: ProjectApi;
  }
}
