#!/usr/bin/env node
import { createInterface } from 'node:readline';

const threadId = 'waf-thread';
const turnId = 'waf-turn';
const itemId = 'waf-form';
const source = 'root = WafForm("enable-waf")';
const lines = createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n');
const notify = (method, params) => send({ method, params: { threadId, turnId, ...params } });

lines.on('line', line => {
  const { id, method } = JSON.parse(line);
  const result = {
    initialize: {},
    'account/read': { account: { type: 'chatgpt' } },
    'thread/start': { thread: { id: threadId } },
    'turn/start': { turn: { id: turnId } },
  }[method];

  if (method === 'turn/start') {
    notify('item/agentMessage/delta', { itemId, delta: source });
    setTimeout(() => {
      notify('item/completed', { item: { type: 'agentMessage', text: source } });
      notify('turn/completed', { turn: { id: turnId, status: 'completed' } });
    }, 2500);
  }

  if (result) send({ id, result });
});
