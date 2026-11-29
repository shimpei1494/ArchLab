import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { codexChannels, type GenerationResult } from '../shared/codex';
import { generateWafForm } from './codex-generation';
import * as v from 'valibot';
import { projectChannels, projectIdSchema } from '../shared/project';
import { openProjectStore } from './project-store';

async function start() {
  await app.whenReady();
  const dataPath = app.getPath('userData');
  mkdirSync(dataPath, { recursive: true });
  const store = openProjectStore(join(dataPath, 'archlab.sqlite'), join(app.getAppPath(), 'drizzle'));
  app.once('will-quit', () => store.close());

  const renderer = new URL(
    (!app.isPackaged && process.env.ELECTRON_RENDERER_URL)
    || pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href,
  );
  let window: BrowserWindow | null = null;

  function assertSender(event: IpcMainInvokeEvent) {
    const frame = event.senderFrame;
    if (!window || event.sender !== window.webContents || !frame || frame !== event.sender.mainFrame) {
      throw new Error('Untrusted project IPC sender');
    }
    const url = new URL(frame.url);
    url.hash = '';
    if (url.href !== renderer.href) throw new Error('Untrusted project IPC URL');
  }

  ipcMain.handle(projectChannels.read, (event, id: unknown) => {
    assertSender(event);
    return store.read(id);
  });
  ipcMain.handle(projectChannels.list, (event) => {
    assertSender(event);
    return store.list();
  });
  ipcMain.handle(projectChannels.create, (event, name: unknown) => {
    assertSender(event);
    return store.create(name);
  });
  ipcMain.handle(projectChannels.apply, (event, proposal: unknown) => {
    assertSender(event);
    return store.apply(proposal);
  });

  ipcMain.handle(codexChannels.history, (event, id: unknown) => {
    assertSender(event);
    return store.listFormGenerations(id);
  });

  let generation: AbortController | undefined;
  ipcMain.handle(codexChannels.generate, async (event, id: unknown): Promise<GenerationResult> => {
    assertSender(event);
    if (generation) return { status: 'failed' };
    const controller = new AbortController();
    generation = controller;
    try {
      const project = store.read(v.parse(projectIdSchema, id));
      const result = await generateWafForm(
        join(dataPath, 'codex-workspace'),
        join(app.getAppPath(), '.archlab-poc', 'codex'),
        controller.signal,
        source => {
          if (!controller.signal.aborted && !event.sender.isDestroyed()) {
            event.sender.send(codexChannels.preview, source);
          }
        },
      );
      if (controller.signal.aborted) return { status: 'cancelled' };
      if (result.status === 'completed') {
        try {
          store.saveFormGeneration(project.revisions[0].id, result.source);
        } catch {
          return { status: 'failed', stage: 'history/save' };
        }
      }
      return result;
    } catch {
      return { status: 'failed' };
    } finally {
      generation = undefined;
    }
  });
  ipcMain.handle(codexChannels.cancel, (event) => {
    assertSender(event);
    generation?.abort();
  });
  app.once('before-quit', () => generation?.abort());

  async function openWindow() {
    if (window) return;
    const next = new BrowserWindow({
      width: 1180,
      height: 800,
      minWidth: 680,
      minHeight: 540,
      backgroundColor: '#f4f6fb',
      title: 'ArchLab',
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    window = next;
    next.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    next.webContents.on('will-navigate', (event) => event.preventDefault());
    next.webContents.on('will-redirect', (event) => event.preventDefault());
    next.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    next.webContents.session.setPermissionCheckHandler(() => false);
    next.once('closed', () => {
      generation?.abort();
      window = null;
    });
    await next.loadURL(renderer.href);
  }

  app.on('activate', () => { void openWindow().catch(showStartupError); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  await openWindow();
}

function showStartupError(error: unknown) {
  const detail = error instanceof Error ? error.message : String(error);
  dialog.showErrorBox('ArchLab を起動できませんでした', detail);
  app.quit();
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void start().catch(showStartupError);
} else {
  app.quit();
}
