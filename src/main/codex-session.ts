import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import * as v from 'valibot';
import type { GenerationResult } from '../shared/codex';

const record = v.looseObject({});
const idSchema = v.object({ id: v.string() });
const envelope = v.object({
  id: v.optional(v.union([v.number(), v.string()])),
  method: v.optional(v.string()),
  params: v.optional(record),
  result: v.optional(v.unknown()),
  error: v.optional(v.unknown()),
});

export async function runCodexTurn(
  workspace: string, codexHome: string, signal: AbortSignal, preview: (source: string) => void,
  { prompt, outputLimit, instructions, outputSchema }: {
    prompt: string; outputLimit: number; instructions?: string; outputSchema?: object;
  },
): Promise<GenerationResult> {
  if (signal.aborted) return { status: 'cancelled' };
  mkdirSync(workspace, { recursive: true, mode: 0o700 });
  mkdirSync(codexHome, { recursive: true, mode: 0o700 });
  const environment: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: codexHome };
  delete environment.OPENAI_API_KEY;
  delete environment.CODEX_API_KEY;

  const child = spawn(process.env.ARCHLAB_CODEX_BIN ?? 'codex', [
    'app-server', '--listen', 'stdio://',
    '-c', 'cli_auth_credentials_store="file"',
    '-c', 'web_search="disabled"',
    '-c', 'mcp_servers={}',
    '--disable', 'apps', '--disable', 'plugins', '--disable', 'hooks',
    '--disable', 'multi_agent', '--disable', 'multi_agent_v2',
  ], { cwd: workspace, env: environment, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>();
  let id = 0;
  let stage = 'initialize';
  let threadId: string | undefined;
  let turnId: string | undefined;
  let settled = false;
  const items = new Map<string, string>();
  const events: v.InferOutput<typeof envelope>[] = [];
  let finalText: string | undefined;
  const send = (message: object) => child.stdin.write(JSON.stringify(message) + '\n');

  let resolveCompletion!: (result: GenerationResult) => void;
  const completion = new Promise<GenerationResult>(resolve => { resolveCompletion = resolve; });
  function finish(result: GenerationResult) {
    if (settled) return;
    settled = true;
    resolveCompletion(result);
  }
  const fail = (failedStage = stage, code?: number) => finish({ status: 'failed', stage: failedStage, code });
  function cancel() {
    if (turnId) send({ id: ++id, method: 'turn/interrupt', params: { threadId, turnId } });
    finish({ status: 'cancelled' });
  }

  const timeout = setTimeout(() => fail(`${stage} / timeout`), 120_000);
  signal.addEventListener('abort', cancel, { once: true });
  child.on('error', (error: NodeJS.ErrnoException) => finish({
    status: error.code === 'ENOENT' ? 'unavailable' : 'failed',
  }));
  child.on('close', () => fail());
  child.stdin.on('error', () => fail());

  function notify({ method, params }: v.InferOutput<typeof envelope>) {
    if (settled || !params || params.threadId !== threadId) return;
    if (!turnId) {
      if (events.length < 128) events.push({ method, params });
      else fail();
      return;
    }
    if (params.turnId !== turnId && method !== 'turn/completed') return;
    if (method === 'item/agentMessage/delta' && typeof params.delta === 'string' && typeof params.itemId === 'string') {
      const source = (items.get(params.itemId) ?? '') + params.delta;
      if (source.length > outputLimit || items.size >= 16 && !items.has(params.itemId)) return fail();
      items.set(params.itemId, source);
      preview(source);
    } else if (method === 'item/completed') {
      const item = v.parse(record, params.item);
      if (item.type === 'agentMessage' && item.phase !== 'commentary' && typeof item.text === 'string') finalText = item.text;
    } else if (method === 'turn/completed') {
      const turn = v.parse(v.object({ id: v.string(), status: v.string() }), params.turn);
      if (turn.id !== turnId) return;
      if (turn.status === 'completed' && finalText?.trim() && finalText.length <= outputLimit) {
        finish({ status: 'completed', source: finalText });
      } else fail();
    }
  }

  lines.on('line', line => {
    if (settled) return;
    try {
      const message = v.parse(envelope, JSON.parse(line));
      if (message.method && message.id !== undefined) {
        send({ id: message.id, error: { code: -32601, message: 'Unsupported request' } });
      } else if (typeof message.id === 'number') {
        const callback = pending.get(message.id);
        pending.delete(message.id);
        if (callback && message.error) {
          const error = v.safeParse(v.object({ code: v.number() }), message.error);
          fail(stage, error.success ? error.output.code : undefined);
          callback.reject(new Error('Codex request rejected'));
        } else callback?.resolve(message.result);
      } else if (threadId) notify(message);
    } catch {
      fail();
    }
  });

  const request = (method: string, params: object = {}) => new Promise<unknown>((resolve, reject) => {
    stage = method;
    pending.set(++id, { resolve, reject });
    send({ id, method, params });
  });

  async function run() {
    await request('initialize', {
      clientInfo: { name: 'archlab', version: '0.0.0' },
      capabilities: { experimentalApi: true },
    });
    send({ method: 'initialized' });
    const { account } = v.parse(v.object({ account: v.nullable(record) }), await request('account/read'));
    if (account?.type !== 'chatgpt') return finish({ status: 'login-required' });
    const { thread } = v.parse(v.object({ thread: idSchema }), await request('thread/start', {
      cwd: workspace, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never', environments: [],
      developerInstructions: instructions,
    }));
    threadId = thread.id;
    const { turn } = v.parse(v.object({ turn: idSchema }), await request('turn/start', {
      threadId,
      input: [{ type: 'text', text_elements: [], text: prompt }],
      outputSchema,
    }));
    turnId = turn.id;
    stage = 'turn/completed';
    for (const event of events.splice(0)) notify(event);
  }

  void run().catch(() => fail());
  try {
    return await completion;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
    for (const { reject } of pending.values()) reject(new Error('Codex session ended'));
    pending.clear();
    lines.close();
    child.kill();
  }
}
