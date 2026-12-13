import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test } from '@playwright/test';
import { asWorkspace, initialArchitecture } from '../src/shared/project';
import { dependencyPaths } from '../src/shared/traffic';

test('dependency paths respect direction, cycles, shortest hops and associations', () => {
  const graph = asWorkspace(initialArchitecture);
  graph.connections.push(
    { id: 'loop', source: 'dynamodb', target: 'browser', label: 'Loop', kind: 'dependency' },
    { id: 'policy', source: 'browser', target: 's3', label: 'Policy', kind: 'association' },
  );
  const paths = dependencyPaths(graph, 'browser');
  expect(paths.get('dynamodb')?.map(e => e.id)).toEqual(['api', 'database']);
  expect(paths.get('s3')?.map(e => e.id)).toEqual(['static', 'origin']);
  expect(paths.has('browser')).toBe(false);
  expect(dependencyPaths(graph, 's3').size).toBe(0);
  graph.connections.push({ id: 'direct', source: 'browser', target: 's3', label: 'Direct', kind: 'dependency' });
  expect(dependencyPaths(graph, 'browser').get('s3')?.map(e => e.id)).toEqual(['direct']);
});

test('plays and pauses actual canvas connections without changing the draft', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'archlab-flow-'));
  const app = await _electron.launch({ args: ['.', '--user-data-dir=' + profile] });
  try {
    const page = await app.firstWindow();
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await click('構成を編集・相談');
    await click('通信を試す');
    await page.getByLabel('送信元', { exact: true }).selectOption('browser');
    await page.getByLabel('宛先の部品').selectOption('dynamodb');
    const steps = page.getByRole('list', {name:'通信ステップ'});
    await expect(steps.getByRole('button')).toHaveCount(2);
    await click('通信を再生');
    await click('一時停止');
    await expect(page.locator('.traffic-packet')).toHaveCSS('animation-play-state','paused');
    await click('次へ');
    await expect(steps.locator('[aria-current]')).toContainText('DynamoDB');
    await click('前へ');
    await click('通信を再生');
    await expect(page.getByRole('status')).toContainText('到着', { timeout: 9000 });
    await click('もう一度再生');
    await page.getByLabel('送信元', { exact: true }).selectOption('ec2');
    await page.getByLabel('宛先の部品').selectOption('s3');
    await expect(page.getByText(/この向きにたどれる/)).toBeVisible();
    await expect(page.getByRole('button', {name:'通信を再生'})).toBeDisabled();
    await click('図に戻る');
    expect((await page.evaluate(() => window.project.read())).draft).toBeNull();
  } finally {
    await app.close();
    rmSync(profile, { recursive:true, force:true });
  }
});

test('compares monthly costs on an edited graph and stops at missing routes', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'archlab-cost-'));
  const app = await _electron.launch({ args: ['.', '--user-data-dir=' + profile] });
  try {
    const page = await app.firstWindow();
    const draft = asWorkspace(initialArchitecture);
    draft.region = 'us-east-2';
    draft.resources.find(n => n.id === 'dynamodb')!.name = '注文テーブル';
    draft.resources.push({ id: 'payment', name: '決済 API', kind:'external', purpose:'', parentId:null, settings:[] });
    draft.connections.push({ id:'pay', label:'決済', kind:'dependency', source:'ec2', target:'payment' });
    const before = await page.evaluate(async architecture => {
      const project = await window.project.create('注文の処理');
      return (await window.project.updateDraft({
        projectId: project.id, version: 'revision-' + project.revisions[0].id, architecture,
      })).project;
    }, draft);
    await page.getByRole('link', { name: 'プロジェクト' }).click();
    await page.getByRole('button', { name: '開く', exact: true }).click();
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await click('通信を試す');
    await click('IPv4 経路と料金');
    const subtotal = page.getByTestId('nat-total');
    const delta = page.getByTestId('nat-saving');
    await expect(subtotal).toHaveText('$37.35');
    await expect(delta).toContainText('$45.00');
    await click('A　NAT のみ');
    await expect(subtotal).toHaveText('$82.35');
    const input = page.getByRole('textbox', { name: '注文テーブル の通信量' });
    await input.fill('2000');
    await expect(subtotal).toHaveText('$127.35');
    await click('B　Endpoint を追加');
    await expect(subtotal).toHaveText('$37.35');
    await expect(delta).toContainText('$90.00');
    await page.getByRole('radio', { name: /決済 API/ }).check();
    await click('C　NAT を削除');
    await expect(delta).toHaveText('削減額は比較対象外');
    await click('通信を再生');
    await expect(page.getByText('1 / 1　ここで停止')).toBeVisible();
    await click('B　Endpoint を追加');
    await page.getByRole('checkbox', { name: 'NAT Gateway への既定ルートを追加する' }).uncheck();
    await expect(subtotal).toHaveText('$32.85');
    await input.fill('-5');
    await expect(subtotal).toHaveCount(0);
    await input.fill('1.5');
    await expect(subtotal).toHaveCount(0);
    await input.fill('');
    await expect(subtotal).toHaveCount(0);
    const slider = page.getByRole('slider', { name: '注文テーブル の通信量を調整' });
    await slider.press('End');
    await expect(input).toHaveValue('5000');
    await slider.press('Home');
    await expect(input).toHaveValue('0');
    await expect(subtotal).toHaveText('$32.85');
    await click('図に戻る');
    await page.getByRole('link', { name: '通信経路' }).click();
    await expect(subtotal).toHaveText('$37.35');
    await expect(page.getByRole('radio', { name: /注文テーブル/ })).toBeChecked();
    expect(await page.evaluate(id => window.project.read(id), before.id)).toEqual(before);
  } finally {
    await app.close();
    rmSync(profile, { recursive:true, force:true });
  }
});
