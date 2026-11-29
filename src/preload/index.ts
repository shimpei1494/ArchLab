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

function subscribe(channel: string, listener: (source: string) => void) {
  const preview = (_event: IpcRendererEvent, source: string) => listener(source);
  ipcRenderer.on(channel, preview);
  return () => ipcRenderer.removeListener(channel, preview);
}

const codex: CodexApi = {
  generate: (projectId) => ipcRenderer.invoke(codexChannels.generate, projectId),
  history: (projectId) => ipcRenderer.invoke(codexChannels.history, projectId),
  cancel: () => ipcRenderer.invoke(codexChannels.cancel),
  onPreview: (listener) => subscribe(codexChannels.preview, listener),
  ask: (request) => ipcRenderer.invoke(codexChannels.ask, request),
  conversation: (id) => ipcRenderer.invoke(codexChannels.conversation, id),
  cancelConversation: () => ipcRenderer.invoke(codexChannels.cancelConversation),
  onConversationPreview: (listener) => subscribe(codexChannels.conversationPreview, listener),
};

contextBridge.exposeInMainWorld('codex', codex);
