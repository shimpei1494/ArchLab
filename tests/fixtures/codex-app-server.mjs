#!/usr/bin/env node
import { createInterface } from 'node:readline';

const threadId = 'waf-thread';
const turnId = 'waf-turn';
const itemId = 'waf-form';
const form = 'root = WafForm("enable-waf")';
const lines = createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n');
const notify = (method, params) => send({ method, params: { threadId, turnId, ...params } });

let experimentalApi = false;
let selectedModel;
const models = ['mock-sol', 'mock-astra'].map((model, index) => ({
  model, displayName: model, hidden: false, isDefault: index === 0,
  supportedReasoningEfforts: [{ reasoningEffort: 'low' }, ...(index ? [{ reasoningEffort: 'high' }] : [])],
}));

function analyze(files) {
  if (files.some(f => /FORBIDDEN/.test(f.text))) throw new Error('Unapproved content');
  const path = files.find(f => f.path.endsWith('.ts'))?.path ?? files[0].path;
  const infra = files.find(f => f.path.endsWith('.tf'));
  const fact = (target, layer, file) => ({ target, setting: null, layer, status: 'confirmed',
    source: {path: file, start: 1, end: files[0].text.includes('BAD_LINE') ? 9000 : 1} });
  return {
    summary: '写真を保存する API です。',
    architecture: {
      region: 'ap-northeast-1',
      resources: [resource('api', 'application', '画像 API'), resource('bucket', 's3', '画像バケット')],
      connections: [{ id: 'upload', source: 'api', target: 'bucket', kind: 'dependency', label: '保存' }],
    },
    facts: [fact('api', 'application', path), fact('bucket', infra ? 'infra' : 'application', infra?.path ?? path),
      fact('upload', 'application', path)],
  };
}

function resource(id, kind, name, parentId = null) {
  return { id, kind, name, purpose: '', parentId, settings: [] };
}

function design(architecture, question) {
  if (question.includes('無効な構成')) {
    return { message: '接続先のないモデル出力', assumptions: [], proposal: {
      ...architecture, connections: [{ id: 'invalid', source: 'missing', target: 'other', label: '無効', kind: 'dependency' }],
    } };
  }
  if (question.includes('写真共有')) {
    return { message: '画像を保存し、キュー経由で処理する案です。', assumptions: ['後で公開範囲を確認します。'], proposal: {
      region: architecture.region,
      resources: [
        resource('photos', 's3', '写真 & 画像'),
        resource('queue', 'aws-service', 'Amazon SQS'),
        resource('thumbnail', 'lambda', 'サムネイル処理'),
      ],
      connections: [
        { id: 'notify', source: 'photos', target: 'queue', label: 'アップロード通知', kind: 'dependency' },
        { id: 'consume', source: 'queue', target: 'thumbnail', label: '処理を開始', kind: 'dependency' },
      ],
    } };
  }
  return { message: '既存構成に VPC とサブネットを追加する案です。', assumptions: [], proposal: {
    ...architecture,
    resources: [
      resource('vpc', 'vpc', '運用 VPC'),
      resource('subnet', 'subnet', 'アプリサブネット', 'vpc'),
      ...architecture.resources.map(node => node.kind === 'ec2' ? { ...node, parentId: 'subnet' } : node),
    ],
  } };
}

lines.on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') experimentalApi = params?.capabilities?.experimentalApi === true;
  if (method === 'thread/start' && params?.environments !== undefined && !experimentalApi) {
    send({ id, error: { code: -32600, message: 'thread/start.environments requires experimentalApi capability' } });
    return;
  }
  if (method === 'thread/start') selectedModel = params.model ?? 'mock-sol';
  const result = {
    initialize: {},
    'account/read': { account: { type: 'chatgpt' } },
    'model/list': params?.cursor ? { data: models.slice(1), nextCursor: null } : { data: models.slice(0,1), nextCursor: 'more' },
    'thread/start': { thread: { id: threadId }, model: selectedModel },
    'turn/start': { turn: { id: turnId } },
  }[method];

  if (method === 'turn/start') {
    let source = form;
    if (params.input[0].text.startsWith('{')) {
      const { architecture, revisionId, recentTurns, question, files, repository, selection } = JSON.parse(params.input[0].text);
      if (files) source = JSON.stringify(analyze(files));
      else if (params.input[0].text.includes('LOCAL_ONLY')) throw new Error('Code resent');
      else if (repository && params.outputSchema?.properties?.references) source = JSON.stringify({
        answer: [selectedModel, params.effort, repository.summary, selection].join(' / '),
        references: ['bucket', 'missing-reference'],
      });
      else if (params.outputSchema) source = JSON.stringify(design(architecture, question));
      else if (architecture.resources) source = `現在の図に「${architecture.resources.map(node => node.name).join('、')}」があります。`;
      else {
        const waf = architecture.frontend.wafEnabled ? '有効' : '無効';
        source = `Revision ${revisionId} の WAF は${waf}です。`;
        if (recentTurns.length) source += ` 前の質問「${recentTurns.at(-1).question}」を参照しました。`;
      }
    }
    notify('item/agentMessage/delta', { itemId, delta: source });
    setTimeout(() => {
      notify('item/completed', { item: { type: 'agentMessage', text: source } });
      notify('turn/completed', { turn: { id: turnId, status: 'completed' } });
    }, params.outputSchema ? 150 : 2500);
  }

  if (result) send({ id, result });
});
