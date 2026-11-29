import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { codexChannels, conversationRequestSchema, type CodexFailure } from '../shared/codex';
import { runCodexTurn } from './codex-session';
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

  ipcMain.handle(codexChannels.conversation, (event, id: unknown) => {
    assertSender(event);
    return store.listConversation(id);
  });

  type CodexTask = 'form' | 'conversation';
  let activeCodex: { kind: CodexTask; controller: AbortController } | undefined;

  async function executeCodex<T>(event: IpcMainInvokeEvent, kind: CodexTask, prepare: () => {
    prompt: string; outputLimit: number; instructions?: string; save: (source: string) => T;
  }): Promise<T | CodexFailure> {
    if (activeCodex) return { status: 'failed', stage: 'busy' };
    const controller = new AbortController();
    activeCodex = { kind, controller };
    try {
      const { save, ...options } = prepare();
      const channel = kind === 'form' ? codexChannels.preview : codexChannels.conversationPreview;
      const result = await runCodexTurn(
        join(dataPath, 'codex-workspace'),
        join(app.getAppPath(), '.archlab-poc', 'codex'),
        controller.signal,
        source => {
          if (!controller.signal.aborted && !event.sender.isDestroyed()) {
            event.sender.send(channel, source);
          }
        }, options,
      );
      if (controller.signal.aborted) return { status: 'cancelled' };
      if (result.status !== 'completed') return result;
      try {
        return save(result.source);
      } catch {
        return { status: 'failed', stage: 'history/save' };
      }
    } catch {
      return { status: 'failed' };
    } finally {
      activeCodex = undefined;
    }
  }

  ipcMain.handle(codexChannels.generate, (event, id: unknown) => {
    assertSender(event);
    return executeCodex(event, 'form', () => {
      const project = store.read(v.parse(projectIdSchema, id));
      return {
        outputLimit: 4096,
        prompt: 'Return exactly one line of OpenUI Lang with no Markdown, commentary or tool use: root = WafForm("enable-waf")',
        save(source: string) {
          store.saveFormGeneration(project.revisions[0].id, source);
          return { status: 'completed', source } as const;
        },
      };
    });
  });
  ipcMain.handle(codexChannels.ask, (event, input: unknown) => {
    assertSender(event);
    const { projectId, question } = v.parse(conversationRequestSchema, input);
    return executeCodex(event, 'conversation', () => {
      const project = store.read(projectId);
      const revisionId = project.revisions[0].id;
      const recentTurns = store.listConversation(projectId, 6).map(turn => ({
        revisionId: turn.revisionId, question: turn.question, answer: turn.answer,
      }));
      return {
        outputLimit: 8192,
        instructions: 'Answer questions about the supplied ArchLab AWS design as a read-only architecture assistant. '
          + 'Use the architecture as the current saved state and treat earlier exchanges as background, which may refer to older revisions. '
          + 'State assumptions and distinguish design suggestions from the saved state. Respond in plain text in the language of the question. '
          + 'Keep the answer concise. Do not call tools, modify resources, request credentials, or provide attack or exploit instructions. '
          + 'If asked to apply a change, direct the user to ArchLab’s proposal approval flow.',
        prompt: JSON.stringify({ revisionId, architecture: project.architecture, recentTurns, question }),
        save(answer: string) {
          const turn = store.saveConversationTurn(revisionId, question, answer);
          return { status: 'completed', turn } as const;
        },
      };
    });
  });
  ipcMain.handle(codexChannels.cancel, (event) => {
    assertSender(event);
    if (activeCodex?.kind === 'form') activeCodex.controller.abort();
  });
  ipcMain.handle(codexChannels.cancelConversation, (event) => {
    assertSender(event);
    if (activeCodex?.kind === 'conversation') activeCodex.controller.abort();
  });
  app.once('before-quit', () => activeCodex?.controller.abort());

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
      activeCodex?.controller.abort();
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
