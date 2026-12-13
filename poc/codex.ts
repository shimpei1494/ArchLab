import { spawn } from 'node:child_process';
import { mkdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import * as v from 'valibot';

const probe = v.safeParse(v.picklist(['status', 'models', 'login', 'tools', 'search', 'cancel']), process.argv[2] ?? 'status');
if (!probe.success) {
  throw new Error('Usage: npm run probe:codex -- status|models|login|tools|search|cancel');
}
const mode = probe.output;

const root = resolve('.archlab-poc');
mkdirSync(resolve(root, 'workspace'), { recursive: true, mode: 0o700 });
mkdirSync(resolve(root, 'codex'), { recursive: true, mode: 0o700 });
const cwd = realpathSync(resolve(root, 'workspace'));
const environment: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: resolve(root, 'codex') };
for (const name of ['OPENAI_API_KEY', 'CODEX_API_KEY'] as const) delete environment[name];

const codexBinary = process.env.ARCHLAB_CODEX_BIN ?? 'codex';
const server = spawn(codexBinary, [
  'app-server', '--listen', 'stdio://',
  '-c', 'cli_auth_credentials_store="file"',
  '-c', `web_search="${mode === 'search' ? 'live' : 'disabled'}"`,
], { cwd, env: environment, stdio: ['pipe', 'pipe', 'ignore'] });
const lines = createInterface({ input: server.stdout });
const object = v.looseObject({});
const envelope = v.object({
  id: v.optional(v.union([v.number(), v.string()])),
  method: v.optional(v.string()),
  params: v.optional(object),
  result: v.optional(v.unknown()),
  error: v.optional(v.unknown()),
});
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void }>();
let nextId = 0;
let receive: (message: v.InferOutput<typeof envelope>) => void = () => {};
const send = (message: unknown) => server.stdin.write(JSON.stringify(message) + '\n');

async function request(method: string, params: unknown = {}) {
  const id = ++nextId;
  return await new Promise<unknown>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });
}

let abortProbe: (error: Error) => void = () => {};
function fail(error: Error) {
  for (const callback of pending.values()) callback.reject(error);
  pending.clear();
  abortProbe(error);
}

server.on('error', fail);
server.stdin.on('error', fail);
server.on('close', (code) => fail(new Error(`Codex App Server closed (${code}).`)));
lines.on('line', (line) => {
  try {
    const message = v.parse(envelope, JSON.parse(line));
    if (message.method && message.id !== undefined) {
      const success = mode === 'tools' && message.method === 'item/tool/call'
        && message.params?.tool === 'read_demo_architecture'
        && message.params.namespace == null
        && v.safeParse(v.strictObject({}), message.params.arguments).success;
      if (success) {
        toolCalled = true;
        send({ id: message.id, result: { success, contentItems: [{ type: 'inputText',
          text: JSON.stringify({ region: 'ap-northeast-1', storage: 'S3', database: 'DynamoDB' }) }] } });
      } else {
        send({ id: message.id, error: { code: -32601, message: 'Request unsupported by ArchLab PoC' } });
      }
    } else if (typeof message.id === 'number') {
      const callback = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) callback?.reject(new Error(`App Server request failed: ${JSON.stringify(message.error)}`));
      else callback?.resolve(message.result);
    } else {
      receive(message);
    }
  } catch (error) {
    fail(error instanceof Error ? error : new Error('Invalid App Server message'));
  }
});

let toolCalled = false;
const resultShape = v.strictObject({ region: v.literal('ap-northeast-1'), summary: v.string() });

async function run() {
  await request('initialize', {
    clientInfo: { name: 'archlab_poc', version: '0.0.0' },
    capabilities: { experimentalApi: true },
  });
  send({ method: 'initialized' });

  const { account } = v.parse(v.object({ account: v.nullable(object) }), await request('account/read'));
  if (mode === 'status') {
    console.log({ connected: true, accountType: account?.type ?? null });
    return;
  }
  if (mode === 'models') {
    const models = v.object({ data: v.array(v.object({
      model: v.string(), displayName: v.string(), hidden: v.boolean(), isDefault: v.boolean(),
      supportedReasoningEfforts: v.array(v.object({ reasoningEffort: v.string() })),
    })) });
    const page = v.parse(models, await request('model/list', { includeHidden: false, limit: 100 }));
    console.log({ visibleOnFirstPage: page.data.filter(model => !model.hidden).length });
    return;
  }
  if (mode === 'login') {
    let loginId: string | undefined;
    const completed = new Map<unknown, boolean>();
    const login = new Promise<boolean>((resolve) => {
      receive = ({ method, params }) => {
        if (method !== 'account/login/completed' || !params) return;
        completed.set(params.loginId, params.success === true);
        if (loginId === params.loginId) resolve(params.success === true);
      };
    });
    const result = v.parse(v.object({ loginId: v.string(), authUrl: v.string() }),
      await request('account/login/start', { type: 'chatgpt' }));
    loginId = result.loginId;
    const url = new URL(result.authUrl);
    if (url.origin !== 'https://auth.openai.com') throw new Error('Unexpected sign-in origin');
    console.log('Open this sign-in URL on the same computer:', url.href);
    if (!(completed.get(loginId) ?? await login)) throw new Error('ChatGPT sign-in failed');
    console.log('ChatGPT sign-in completed.');
    return;
  }
  if (account?.type !== 'chatgpt') throw new Error('Run the login probe on this computer first.');

  const { thread } = v.parse(v.object({ thread: v.object({ id: v.string() }) }),
    await request('thread/start', {
      cwd, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never', environments: [],
      ...(mode === 'tools' && { dynamicTools: [{
        type: 'function', name: 'read_demo_architecture', description: 'Read the fixed AWS demo architecture.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      }] }),
    }));

  let finalText: string | undefined;
  let searched = false;
  let streamed = false;
  const completion = new Promise<unknown>((resolve) => {
    receive = ({ method, params }) => {
      if (params?.threadId !== thread.id) return;
      if (method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
        streamed = true;
        process.stdout.write(params.delta);
      }
      if (method === 'item/completed') {
        const item = v.parse(object, params.item);
        if (item.type === 'agentMessage' && typeof item.text === 'string') finalText = item.text;
        if (item.type === 'webSearch') searched = true;
      }
      if (method === 'turn/completed') resolve(params.turn);
    };
  });
  const { turn } = v.parse(v.object({ turn: v.object({ id: v.string() }) }),
    await request('turn/start', {
      threadId: thread.id,
      input: [{ type: 'text', text: {
        tools: 'Call read_demo_architecture and summarize its components.',
        search: 'Use web search to find the official AWS DynamoDB on-demand pricing page and cite its URL.',
        cancel: 'Write a detailed AWS glossary of 100 entries.',
      }[mode], text_elements: [] }],
      ...(mode === 'tools' && { outputSchema: {
        type: 'object', properties: { region: { type: 'string', enum: ['ap-northeast-1'] }, summary: { type: 'string' } },
        required: ['region', 'summary'], additionalProperties: false,
      } }),
    }));
  if (mode === 'cancel') await request('turn/interrupt', { threadId: thread.id, turnId: turn.id });

  const finished = v.parse(v.object({ id: v.string(), status: v.string() }), await completion);
  const expected = mode === 'cancel' ? 'interrupted' : 'completed';
  if (finished.id !== turn.id || finished.status !== expected) throw new Error(`Unexpected turn status: ${finished.status}`);
  if (mode === 'tools') {
    if (!toolCalled || !finalText) throw new Error('Missing tool call or structured output');
    v.parse(resultShape, JSON.parse(finalText));
  }
  if (mode === 'search') {
    if (!searched || !finalText?.includes('https://aws.amazon.com/dynamodb/pricing/on-demand/')) {
      throw new Error('Missing webSearch item or official AWS pricing URL');
    }
  }
  if (mode !== 'cancel' && !streamed) throw new Error('No streaming delta received');
  console.log('\n', { status: finished.status, streamed, toolCalled, searched });
}

const timeout = setTimeout(() => fail(new Error('Probe timed out')), mode === 'login' ? 300_000 : 120_000);
try {
  await Promise.race([new Promise<never>((_, reject) => { abortProbe = reject; }), run()]);
} catch (error) {
  if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
    console.error(`Codex CLI を起動できませんでした (${codexBinary})。`);
    if (!process.env.ARCHLAB_CODEX_BIN) {
      console.error('未インストールの場合は npm install -g @openai/codex を実行してください。');
    }
    console.error('インストール済みなら PATH を確認するか、ARCHLAB_CODEX_BIN に実行ファイルの絶対パスを指定してください。');
    process.exitCode = 1;
  } else {
    throw error;
  }
} finally {
  clearTimeout(timeout);
  lines.close();
  server.kill();
}
