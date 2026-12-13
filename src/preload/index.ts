import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { CodexApi } from '../shared/codex';
import { codexChannels, projectChannels } from '../shared/ipc';
import type { ProjectApi } from '../shared/project';

const project: ProjectApi = {
  read: (id) => ipcRenderer.invoke(projectChannels.read, id),
  list: () => ipcRenderer.invoke(projectChannels.list),
  create: (name, empty) => ipcRenderer.invoke(projectChannels.create, name, empty),
  apply: (proposal) => ipcRenderer.invoke(projectChannels.apply, proposal),
  updateDraft: (update) => ipcRenderer.invoke(projectChannels.updateDraft, update),
  saveDraft: (context) => ipcRenderer.invoke(projectChannels.saveDraft, context),
  exportDrawio: (context) => ipcRenderer.invoke(projectChannels.exportDrawio, context),
  readIcons: () => ipcRenderer.invoke(projectChannels.readIcons),
  importIcons: () => ipcRenderer.invoke(projectChannels.importIcons),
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
  acceptArchitecture: (projectId, id) => ipcRenderer.invoke(codexChannels.acceptArchitecture, projectId, id),
};

contextBridge.exposeInMainWorld('codex', codex);
