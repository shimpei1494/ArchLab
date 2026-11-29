import { contextBridge, ipcRenderer } from 'electron';
import { projectChannels, type ProjectApi } from '../shared/project';

const project: ProjectApi = {
  read: () => ipcRenderer.invoke(projectChannels.read),
  apply: (proposal) => ipcRenderer.invoke(projectChannels.apply, proposal),
};

contextBridge.exposeInMainWorld('project', project);
