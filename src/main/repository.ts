import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { workspaceArchitectureSchema, type WorkspaceArchitecture } from '../shared/architecture';
import { analysisReply, type Analysis, type Change, type Inventory, type Preview, type ScanRequest, type SourceMode } from '../shared/repository';
import type { ModelTrace } from '../shared/models';

const exec = promisify(execFile);
const fileLimit = 512 * 1024;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

async function git(root: string, args: string[], maxBuffer = 8 * 1024 * 1024) {
  const { stdout } = await exec('git', ['--no-optional-locks', '--no-replace-objects',
    '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: root, timeout: 12_000, maxBuffer, encoding: 'buffer',
    env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
      GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
  });
  return new TextDecoder('utf-8', { fatal: true }).decode(stdout);
}

function exclusion(path: string) {
  if (sensitive(path)) return '機密候補';
  if (path.length > 1024 || /[\\\x00-\x1f\x7f]/.test(path) || path.split('/').some(p => !p || p === '..' || p === '.'))
    return '対象外のパス';
  if (/(^|\/)(\.git|\.aws|\.ssh|\.archlab-poc|\.codex|node_modules|vendor|dist|out|build|coverage|\.next|\.terraform|\.venv|target|__pycache__)(\/|$)/i.test(path))
    return '内部データ・生成物';
  if (/(^|\/)(\.env[^/]*|\.npmrc|\.pypirc|\.netrc|id_[^/]+|.*(?:secret|credential|password|private[-_]?key).*|.*\.(?:tfstate.*|tfvars.*|pem|key|p12|pfx|jks|kubeconfig|keystore))($|\/)/i.test(path))
    return '機密ファイル';
  if (!/(?:^|\/)(?:Dockerfile(?:\..*)?|Gemfile|Makefile|Procfile|go\.mod|.*\.(?:[cm]?[jt]sx?|py|rb|go|rs|php|java|kt|cs|vue|svelte|graphql|sql|tf|hcl|json|ya?ml|toml|xml|txt|md|sh))$/i.test(path))
    return '対象外の形式';
}

export async function inventory(root: string, mode: SourceMode): Promise<Inventory> {
  if (await realpath(root) !== root || (await git(root, ['rev-parse', '--show-toplevel'])).trimEnd() !== root)
    throw new Error('Select the repository root');
  const head = (await git(root, ['rev-parse', '--verify', 'HEAD'])).trim();
  if (!/^[a-f0-9]{40,64}$/.test(head)) throw new Error('Invalid HEAD');
  const entries = mode === 'head'
    ? await git(root, ['ls-tree', '-rz', head])
    : await git(root, ['ls-files', '--cached', '-z', ...(mode === 'untracked' ? ['--others', '--exclude-standard'] : [])]);
  const files = new Map<string, string | undefined>();
  for (const entry of entries.split('\0')) {
    if (!entry) continue;
    const path = mode === 'head' ? entry.slice(entry.indexOf('\t') + 1) : entry;
    const link = mode === 'head' && !/^100(?:644|755) blob /.test(entry);
    files.set(path, link ? 'リンク・サブモジュール' : exclusion(path));
  }
  return { name: basename(root), head, files: Array.from(files, ([path, excluded]) => ({ path, excluded })) };
}

// Reject whole files rather than changing line numbers in evidence.
function sensitive(text: string) {
  return /-----BEGIN [^-\n]*PRIVATE KEY-----|(?:AKIA|ASIA)[A-Z0-9]{16}|(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{12,}|(?:password|passwd|access[_-]?key|api[_-]?key|secret|token|authorization|database_url)["']?\s*[:=]\s*["']?[^\s,}]{3,}|:\/\/[^/\s:@]+:[^/\s@]+@/i.test(text);
}

async function readSource(root: string, mode: SourceMode, head: string, path: string) {
  if (exclusion(path)) throw new Error('Excluded path');
  let text: string;
  if (mode === 'head') {
    text = await git(root, ['cat-file', 'blob', head + ':' + path], fileLimit);
  } else {
    const full = join(root, path);
    if (await realpath(full) !== full) throw new Error('Link excluded');
    const file = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > fileLimit || stat.nlink > 1 || await realpath(full) !== full)
        throw new Error('Not a regular file');
      const buffer = Buffer.alloc(fileLimit + 1);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      if (bytesRead !== stat.size) throw new Error('File changed');
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead));
    } finally { await file.close(); }
  }
  if (!text.trim() || text.includes('\0') || sensitive(text)) throw new Error('Excluded content');
  return text;
}

// Only the candidate picker needs this information. Preview and send still
// validate the selected paths and bytes independently.
export async function analysisInventory(root: string, mode: SourceMode, previous?: Analysis): Promise<Inventory> {
  const list = await inventory(root, mode);
  if (!previous) return list;
  const changes = new Map<string, Change>();
  const missing = new Set<string>();
  const available = new Map(list.files.map(file => [file.path, file]));
  let historyUnavailable = false;
  if (previous.head !== list.head) {
    try {
      if (!/^[a-f0-9]{40,64}$/.test(previous.head)) throw new Error('Invalid base');
      const entries = (await git(root, ['diff-tree', '--no-commit-id', '--no-renames', '--no-ext-diff',
        '--no-textconv', '--name-status', '-r', '-z', previous.head, list.head])).split('\0');
      for (let i = 0; i + 1 < entries.length; i += 2) {
        const path = entries[i + 1];
        if (exclusion(path)) continue;
        if (entries[i] === 'D') {
          if (!available.has(path)) missing.add(path);
        } else changes.set(path, entries[i] === 'A' ? 'added' : 'modified');
      }
    } catch { historyUnavailable = true; }
  }
  // Working tree reads stay limited to the previous selection, even when
  // the commit has not moved. A missing/unsafe file is never a deletion order.
  for (const file of previous.files) {
    const entry = available.get(file.path);
    if (!entry || entry.excluded) { missing.add(file.path); continue; }
    if (mode === 'head' && previous.mode === 'head' && !historyUnavailable && !changes.has(file.path)) continue;
    try {
      const text = await readSource(root, mode, list.head, file.path);
      if (hash(text) === file.hash) changes.delete(file.path);
      else changes.set(file.path, 'modified');
    } catch { changes.set(file.path, 'unavailable'); }
  }

  const touched = new Set(previous.facts.filter(f => f.source &&
    (changes.has(f.source.path) || missing.has(f.source.path))).map(f => f.target));
  const neighbors = new Set(touched);
  for (const edge of previous.architecture.connections) {
    if ([edge.id, edge.source, edge.target].some(id => touched.has(id))) {
      for (const id of [edge.id, edge.source, edge.target]) neighbors.add(id);
    }
  }
  for (const { target, source } of previous.facts) {
    if (source && neighbors.has(target) && !changes.has(source.path)) changes.set(source.path, 'related');
  }
  for (const file of list.files) {
    if (file.excluded) continue;
    file.change = changes.get(file.path);
    if (file.change === 'unavailable') file.excluded = '前回の資料を再確認できません';
  }
  list.comparison = { base: previous.head, historyUnavailable, missing: [...missing] };
  return list;
}

export async function previewFiles(root: string, request: ScanRequest): Promise<Preview> {
  const { mode, paths, depth } = request;
  const list = await inventory(root, mode);
  const allowed = new Set(list.files.filter(f => !f.excluded).map(f => f.path));
  const files: Preview['files'] = [];
  const excluded: string[] = [];
  let characters = 0;
  for (const path of new Set(paths)) {
    if (!allowed.has(path)) throw new Error('Not in inventory');
    const max = Math.min(depth === 'overview' ? 3000 : 24000, 90000 - characters);
    if (!max) { excluded.push(path + '（送信量の上限）'); continue; }
    try {
      const source = await readSource(root, mode, list.head, path);
      const text = source.slice(0, max);
      files.push({ path, text, hash: hash(source), truncated: source.length > max });
      characters += text.length;
    } catch {
      excluded.push(path + '（機密候補・リンク・容量・形式・読み取りエラー）');
    }
  }
  return { head: list.head, files, excluded, characters,
    token: hash(JSON.stringify([request, list.head, files.map(f => f.hash), excluded])) };
}

export async function evidence(root: string, analysis: Analysis, index: number) {
  const source = analysis.facts[index]?.source;
  if (!source) return null;
  const file = analysis.files.find(f => f.path === source.path);
  if (!file) return null;
  try {
    const list = await inventory(root, analysis.mode);
    if (!list.files.some(f => !f.excluded && f.path === source.path)) return null;
    const text = await readSource(root, analysis.mode, list.head, file.path);
    if (hash(text) !== file.hash) return null;
    return text.split('\n').slice(source.start - 1, source.end)
      .map((line, i) => (source.start + i) + '  ' + line).join('\n');
  } catch { return null; }
}

export function validateAnalysis(raw: string, request: ScanRequest, preview: Preview, trace?: ModelTrace): Analysis {
  const reply = analysisReply.parse(JSON.parse(raw));
  const { resources, connections } = workspaceArchitectureSchema.parse({
    ...reply.architecture, schemaVersion: 2, positions: [],
  });
  const ids = new Set([...resources, ...connections].map(item => item.id));
  if (!resources.length || ids.size !== resources.length + connections.length || sensitive(JSON.stringify(reply)))
    throw new Error('Invalid graph');
  const covered = new Set<string>();
  const settings = new Set<string>();
  for (const fact of reply.facts) {
    if (!ids.has(fact.target) || (fact.setting && !resources.find(n => n.id === fact.target)
      ?.settings.some(s => s.key === fact.setting))) throw new Error('Unknown target');
    if (!fact.setting) covered.add(fact.target);
    else settings.add(fact.target + ':' + fact.setting);
    if (fact.status === 'confirmed' && !fact.source) throw new Error('Missing evidence');
    if (fact.source) {
      const { path, start, end } = fact.source;
      const file = preview.files.find(f => f.path === path);
      if (!file || start > end || end > file.text.split('\n').length) throw new Error('Invalid citation');
    }
  }
  if (covered.size !== ids.size || resources.some(node => node.settings.some(s => !settings.has(node.id + ':' + s.key))))
    throw new Error('Missing classification');
  // Reject verbatim source echoed into fields retained for follow-up questions.
  const retained = JSON.stringify([reply.summary, reply.architecture]);
  for (const file of preview.files) {
    if (file.text.split('\n').some(line => line.trim().length >= 16 &&
      retained.includes(JSON.stringify(line.trim()).slice(1,-1))))
      throw new Error('Source echoed in response');
  }
  return { ...reply, id: randomUUID(), head: preview.head, mode: request.mode, depth: request.depth,
    createdAt: new Date().toISOString(), trace, files: preview.files.map(({path, hash}) => ({path, hash})) };
}

export function compareAnalyses(before: Analysis, after: Analysis) {
  const prior = [...before.architecture.resources, ...before.architecture.connections];
  const current = [...after.architecture.resources, ...after.architecture.connections];
  function label(item: typeof prior[number]) { return 'name' in item ? item.name : item.label; }
  const changes: string[] = [];
  for (const item of current) {
    const match = prior.find(previous => previous.id === item.id);
    if (!match) changes.push('追加　' + label(item));
    else if (JSON.stringify(match) !== JSON.stringify(item)) changes.push('変更　' + label(match) + ' → ' + label(item));
  }
  for (const item of prior) {
    if (!current.some(next => next.id === item.id)) changes.push('今回未検出　' + label(item));
  }
  return { previousId: before.id, changes };
}

export function mergeAnalysis(base: WorkspaceArchitecture, analysis: Analysis, replace: string[]) {
  function merge<T extends { id: string }>(existing: T[], incoming: T[]) {
    const items = new Map(existing.map(item => [item.id, item]));
    for (const item of incoming) {
      if (!items.has(item.id) || replace.includes(item.id)) items.set(item.id, item);
    }
    return [...items.values()];
  }
  const resources = merge(base.resources, analysis.architecture.resources);
  const connections = merge(base.connections, analysis.architecture.connections);
  return workspaceArchitectureSchema.parse({
    ...base, resources, connections,
    positions: base.positions.filter(p => base.resources.find(r => r.id === p.id)?.parentId
      === resources.find(r => r.id === p.id)?.parentId),
  });
}
