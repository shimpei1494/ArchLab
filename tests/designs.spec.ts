import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test } from '@playwright/test';

test('named designs survive restart, compare separately and restore only after review', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'archlab-designs-'));
  const launch = () => _electron.launch({ args: ['.', '--user-data-dir=' + profile] });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    const save = async (name: string) => {
      await click('構成案を保存・比較');
      await page.getByLabel(/に名前を付けて保存/).fill(name);
      await click('新しい案として保存');
      await expect(page.getByText('「' + name + '」を保存しました。')).toBeVisible();
      await click('比較を閉じる');
    };
    await click('構成を編集・相談');
    await save('東京');
    await page.getByRole('tab', { name: '構成', exact: true }).click();
    await page.getByLabel('AWS リージョン').fill('us-east-2');
    await click('リージョンを更新');
    await expect(page.getByText('下書きを保存しました。')).toBeVisible();
    await save('オハイオ');
    const before = await page.evaluate(() => window.project.read());
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await click('構成案を保存・比較');
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('比較元', {exact:true}).selectOption('2');
    await dialog.getByLabel('比較先', {exact:true}).selectOption('1');
    await expect(dialog.locator('.workspace-diff')).toContainText('us-east-2 → ap-northeast-1');
    await expect(dialog.locator('.workspace-diagram')).toHaveCount(2);
    expect(await page.evaluate(() => window.project.read())).toEqual(before);
    await click('比較先を現在の構成と比べて反映する');
    await click('承認して比較先を下書きに反映');
    await expect(page.getByText('構成案を下書きに反映しました。')).toBeVisible();
    const result = await page.evaluate(async () => {
      const current = await window.project.read();
      const list = await window.project.listDesigns(current.id);
      const stale = await window.project.restoreDesign({projectId:current.id, version:list[1].version, designId:list[1].id});
      const other = await window.project.create('別のプロジェクト', true);
      const rejected = await window.project.restoreDesign({
        projectId:other.id, version:'revision-' + other.revisions[0].id, designId:list[0].id,
      }).then(() => false, () => true);
      return { current, list, stale:stale.status, rejected, other:await window.project.listDesigns(other.id) };
    });
    expect(result.current.revisions).toEqual(before.revisions);
    expect(result.current.draft?.architecture).toEqual(result.list[2].architecture);
    expect(result.list[0].architecture).toEqual(before.draft?.architecture);
    expect(result.list).toHaveLength(3);
    expect(result.stale).toBe('stale');
    expect(result.rejected).toBe(true);
    expect(result.other).toEqual([]);
  } finally {
    await app.close();
    rmSync(profile, { recursive:true, force:true });
  }
});
