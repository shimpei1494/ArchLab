import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test } from '@playwright/test';
import { asWorkspace, initialArchitecture } from '../src/shared/project';
import { simulateOutage } from '../src/shared/outage';

test('nested outages, alternate paths, cycles and associations', () => {
  const graph = asWorkspace(initialArchitecture);
  const api = graph.resources.find(n => n.id === 'ec2')!;
  api.parentId = 'private';
  graph.resources.push(
    { ...api, id:'private', kind:'subnet', parentId:'network', settings:[] },
    { ...api, id:'network', kind:'vpc', parentId:null, settings:[] },
  );
  graph.connections.push(
    { id:'weak', kind:'association', source:'browser', target:'dynamodb', label:'policy' },
    { id:'cycle', kind:'dependency', source:'dynamodb', target:'browser', label:'loop' },
  );
  const down = simulateOutage(graph, 'browser', {kind:'node', id:'network'});
  expect([...down.nodes]).toEqual(['network', 'private', 'ec2']);
  expect(down.targets.filter(t => t.status === 'lost').map(t => t.node.id)).toEqual(['ec2','dynamodb']);
  graph.connections.push({id:'fallback',kind:'dependency',source:'s3',target:'dynamodb',label:'test'});
  const next = simulateOutage(graph, 'browser', {kind:'edge',id:'database'});
  const db = next.targets.find(t => t.node.id === 'dynamodb')!;
  expect(db.status).toBe('alternate');
  expect(db.remaining?.map(e => e.id)).toEqual(['static','origin','fallback']);
  expect(next.targets.filter(t => t.status === 'same')).toHaveLength(3);
  const origin = simulateOutage(graph, 'browser', {kind:'node', id:'browser'});
  expect(origin.targets.every(t => t.status === 'lost')).toBe(true);
  expect(graph.connections).toHaveLength(7);
});

test('compares paths before and after an outage on the active diagram', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'archlab-outage-'));
  const app = await _electron.launch({ args: ['.', '--user-data-dir=' + profile] });
  try {
    const page = await app.firstWindow();
    const click = (name: string) => page.getByRole('button', { name, exact:true }).click();
    await page.getByRole('link', { name:'通信経路' }).click();
    await click('障害を試す');
    await page.getByLabel('停止する部品・接続').selectOption('node-ec2');
    await expect(page.getByText(/4 件中 2 件の経路が消失/)).toBeVisible();
    await expect(page.locator('[data-down=true]')).toContainText('EC2');
    await expect(page.getByText(/DynamoDB への別経路もありません/)).toBeVisible();
    await click('障害前');
    await expect(page.locator('[data-down=true]')).toHaveCount(0);
    await expect(page.getByRole('list', {name:'通信ステップ'}).getByRole('button')).toHaveCount(2);
    await page.getByLabel('停止する部品・接続').selectOption('edge-database');
    await expect(page.getByText(/4 件中 1 件の経路が消失/)).toBeVisible();
    await click('通信を再生');
    await expect(page.getByRole('status')).toContainText('ここで停止');
    await click('学習課題');
    const answer = async (name: string) => {
      await page.getByRole('radio', {name, exact:true}).check();
      await click('答えと理由を確認');
    };
    await expect(page.getByRole('button', {name:'答えと理由を確認'})).toBeDisabled();
    await answer('別の経路が残る');
    await expect(page.getByText('もう一歩です')).toBeVisible();
    await expect(page.getByText(/元の経路は React → EC2 → DynamoDB/)).toBeVisible();
    await click('次の課題');
    await answer('DynamoDB Gateway Endpoint');
    await expect(page.getByText('正解です')).toBeVisible();
    await click('次の課題');
    await answer('一致するルートなし');
    await expect(page.getByText(/プレフィックスリストに含まれません/)).toBeVisible();
    await click('次の課題');
    await answer('$62.00');
    await expect(page.getByText(/小計は \$113.46 から \$51.46/)).toBeVisible();
    await click('次の課題');
    await answer('経路がなくなる');
    await click('次の課題');
    await answer('経路がなくなる');
    await click('結果を見る');
    await expect(page.getByText('6 問中 5 問正解')).toBeVisible();
    await click('もう一度挑戦');
    await expect(page.getByText('正解 0 問')).toBeVisible();
    expect((await page.evaluate(() => window.project.read())).draft).toBeNull();
  } finally {
    await app.close();
    rmSync(profile, { recursive:true, force:true });
  }
});
