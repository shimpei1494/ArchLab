import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { codexChannels, type CodexApi } from '../shared/codex';
import { projectChannels, type ProjectApi } from '../shared/project';

const project: ProjectApi = {
  read: () => ipcRenderer.invoke(projectChannels.read),
  apply: (proposal) => ipcRenderer.invoke(projectChannels.apply, proposal),
};

contextBridge.exposeInMainWorld('project', project);

const codex: CodexApi = {
  generate: () => ipcRenderer.invoke(codexChannels.generate),
  cancel: () => ipcRenderer.invoke(codexChannels.cancel),
  onPreview(listener) {
    const preview = (_event: IpcRendererEvent, source: string) => listener(source);
    ipcRenderer.on(codexChannels.preview, preview);
    return () => ipcRenderer.removeListener(codexChannels.preview, preview);
  },
};

contextBridge.exposeInMainWorld('codex', codex);
