import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { architectureReplyJsonSchema, architectureReplySchema, resourceCatalog, workspaceArchitectureSchema } from '../shared/architecture';
import { conversationRequestSchema, type ArchitectureProposal, type CodexFailure } from '../shared/codex';
import { codexChannels, projectChannels } from '../shared/ipc';
import { runCodexTurn } from './codex-session';
import { encodeDrawio } from './drawio';
import { importIcons, readIcons } from './architecture-icons';
import * as v from 'valibot';
import { asWorkspace, projectContext, projectIdSchema, workspaceContextSchema } from '../shared/project';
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
  ipcMain.handle(projectChannels.create, (event, name: unknown, empty: unknown) => {
    assertSender(event);
    return store.create(name, empty);
  });
  ipcMain.handle(projectChannels.apply, (event, proposal: unknown) => {
    assertSender(event);
    return store.apply(proposal);
  });
  ipcMain.handle(projectChannels.updateDraft, (event, input: unknown) => {
    assertSender(event);
    return store.updateDraft(input);
  });
  ipcMain.handle(projectChannels.saveDraft, (event, input: unknown) => {
    assertSender(event);
    return store.saveDraft(input);
  });
  ipcMain.handle(projectChannels.exportDrawio, async (event, input: unknown) => {
    assertSender(event);
    const { projectId, version } = workspaceContextSchema.parse(input);
    const project = store.read(projectId);
    const context = projectContext(project);
    if (context.version !== version) return 'stale';
    if (!window) throw new Error('Window is closed');
    const filename = project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'architecture';
    const result = await dialog.showSaveDialog(window, {
      title: '構成図を書き出す',
      defaultPath: `${filename}.drawio`,
      filters: [{ name: 'draw.io', extensions: ['drawio'] }],
    });
    if (result.canceled || !result.filePath) return 'cancelled';
    await writeFile(result.filePath, encodeDrawio(project.name, asWorkspace(context.architecture)), 'utf8');
    return 'saved';
  });
  const iconCache = join(dataPath, 'aws-icons');
  ipcMain.handle(projectChannels.readIcons, event => {
    assertSender(event);
    return readIcons(iconCache);
  });
  ipcMain.handle(projectChannels.importIcons, async event => {
    assertSender(event);
    if (!window) throw new Error('Window is closed');
    const result = await dialog.showOpenDialog(window, {
      title: '展開した AWS Architecture Icons のフォルダを選択',
      properties: ['openDirectory'],
    });
    const [directory] = result.filePaths;
    if (result.canceled || !directory) return { status: 'cancelled' };
    if (!await importIcons(directory, iconCache)) return { status: 'missing' };
    return { status: 'imported', icons: await readIcons(iconCache) };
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
  const pendingProposals = new Map<number, ArchitectureProposal>();

  async function executeCodex<T>(event: IpcMainInvokeEvent, kind: CodexTask, prepare: () => {
    prompt: string; outputLimit: number; instructions?: string; outputSchema?: object; save: (source: string) => T;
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
          if (!options.outputSchema && !controller.signal.aborted && !event.sender.isDestroyed()) {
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
    const { projectId, question, mode, version } = v.parse(conversationRequestSchema, input);
    const project = store.read(projectId);
    const context = projectContext(project);
    if (version !== undefined && version !== context.version) return { status: 'stale' };
    return executeCodex(event, 'conversation', () => {
      const { revisionId } = context;
      const { positions, schemaVersion: _schemaVersion, ...graph } = asWorkspace(context.architecture);
      const recentTurns = store.listConversation(projectId, 6).map(turn => ({
        revisionId: turn.revisionId, question: turn.question, answer: turn.answer,
        state: turn.draftVersion ? 'draft' : 'saved',
      }));
      const design = mode === 'design';
      const designInstructions = 'Return a concise message, assumptions, and a complete proposed graph, or null when clarification is needed. '
        + 'Preserve the IDs, settings, and logical relationships of unchanged resources. If revising, modify only what the question asks for. '
        + 'Use single-line names and labels, and short unique IDs containing ASCII letters, digits, hyphens, or underscores, starting with a letter or digit. '
        + 'Use at most 48 resources and 96 connections. '
        + 'Choose catalog types when available. Use aws-service and the full AWS service name for services outside the catalog. '
        + 'Use external for users and external systems. Connections are logical dependencies or associations, not verified network routes. '
        + 'A subnet can be placed in a VPC. EC2 and generic AWS services may be placed in a VPC or subnet. Only non-group nodes can be connection endpoints. '
        + 'Use empty settings arrays for unknown values, and use the supplied catalog field keys for known ones. ';
      const catalog = design ? Object.entries(resourceCatalog).map(([kind, definition]) => ({
        kind, name: definition.label, settings: definition.settings.map(({ key, values, pattern }) => ({
          key, values, pattern: pattern?.source,
        })),
      })) : undefined;
      return {
        outputLimit: design ? 96_000 : 8192,
        outputSchema: design ? architectureReplyJsonSchema : undefined,
        instructions: 'Answer questions about the supplied ArchLab AWS design as a read-only architecture assistant. '
          + 'Use the supplied architecture as the current context and treat earlier exchanges as background, which may refer to older revisions. '
          + 'Keep the answer concise. Do not call tools, modify resources, request credentials, or provide attack or exploit instructions. '
          + 'Answer in the language of the question. '
          + (design ? designInstructions : 'Use plain text. State assumptions and distinguish suggestions from the current design.'),
        prompt: JSON.stringify({
          revisionId, state: project.draft ? 'draft' : 'saved',
          architecture: design || context.architecture.schemaVersion === 2 ? graph : context.architecture,
          catalog, recentTurns, question,
        }),
        save(source: string) {
          let answer = source;
          let proposal: ArchitectureProposal | undefined;
          if (design) {
            const parsed = architectureReplySchema.safeParse(parseJson(source));
            if (!parsed.success) return { status: 'failed', stage: 'proposal/validate' } as const;
            const reply = parsed.data;
            answer = [reply.message, ...reply.assumptions.map(item => `前提　${item}`)].join('\n');
            if (reply.proposal) {
              const unchangedParents = new Map(graph.resources.map(node => [node.id, node.parentId]));
              const proposed = workspaceArchitectureSchema.safeParse({
                ...reply.proposal,
                schemaVersion: 2,
                positions: positions.filter(position => reply.proposal?.resources.some(node =>
                  node.id === position.id && node.parentId === unchangedParents.get(node.id))),
              });
              if (!proposed.success) return { status: 'failed', stage: 'proposal/validate' } as const;
              proposal = { id: randomUUID(), version: context.version, architecture: proposed.data };
            }
          }
          const turn = store.saveConversationTurn(revisionId, question, answer, project.draft?.version);
          if (design) pendingProposals.delete(projectId);
          if (proposal) pendingProposals.set(projectId, proposal);
          return { status: 'completed', turn, proposal } as const;
        },
      };
    });
  });
  ipcMain.handle(codexChannels.acceptArchitecture, (event, projectInput: unknown, proposalId: unknown) => {
    assertSender(event);
    const projectId = v.parse(projectIdSchema, projectInput);
    const proposal = pendingProposals.get(projectId);
    if (!proposal || proposal.id !== proposalId) return { status: 'stale', project: store.read(projectId) };
    const result = store.updateDraft({ projectId, version: proposal.version, architecture: proposal.architecture });
    pendingProposals.delete(projectId);
    return result;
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

function parseJson(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    return undefined;
  }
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
