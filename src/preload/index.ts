import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { codexChannels, type CodexApi } from '../shared/codex';
import { projectChannels, type ProjectApi } from '../shared/project';

const project: ProjectApi = {
  read: (id) => ipcRenderer.invoke(projectChannels.read, id),
  list: () => ipcRenderer.invoke(projectChannels.list),
  create: (name) => ipcRenderer.invoke(projectChannels.create, name),
  apply: (proposal) => ipcRenderer.invoke(projectChannels.apply, proposal),
};

contextBridge.exposeInMainWorld('project', project);

const codex: CodexApi = {
  generate: (projectId) => ipcRenderer.invoke(codexChannels.generate, projectId),
  history: (projectId) => ipcRenderer.invoke(codexChannels.history, projectId),
  cancel: () => ipcRenderer.invoke(codexChannels.cancel),
  onPreview(listener) {
    const preview = (_event: IpcRendererEvent, source: string) => listener(source);
    ipcRenderer.on(codexChannels.preview, preview);
    return () => ipcRenderer.removeListener(codexChannels.preview, preview);
  },
};

contextBridge.exposeInMainWorld('codex', codex);
