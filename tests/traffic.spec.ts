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
