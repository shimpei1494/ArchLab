import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test } from '@playwright/test';

for (const mode of ['独自スキーマ', 'A2UI']) {
  test(`${mode} validates, approves and saves a proposal across desktop restarts`, async () => {
    test.setTimeout(60_000);
    const profile = mkdtempSync(join(tmpdir(), 'archlab-e2e-'));
    const launch = () => _electron.launch({
      args: ['.', `--user-data-dir=${profile}`],
      timeout: 15_000,
    });

    try {
      const first = await launch();
      try {
        const page = await first.firstWindow();
        await expect(page.getByText('AWS WAF 無効')).toBeVisible();
        await page.getByText(mode, { exact: true }).click();
        await expect(page.getByTestId('waf-delta')).toHaveText('$6.60');
        const invalid = page.getByRole('checkbox', { name: '無効なフォーム定義を試す' });
        await invalid.check();
        await expect(page.getByRole('alert')).toHaveText('設定フォームの定義を読み込めませんでした。');
        await expect(page.getByTestId('waf-delta')).toHaveText('$6.60');
        await expect(page.getByRole('button', { name: '変更内容を確認' })).toHaveCount(0);
        await page.getByRole('link', { name: '変更履歴' }).click();
        await expect(page.getByRole('listitem')).toHaveCount(1);
        await page.getByRole('link', { name: '構成', exact: true }).click();
        await page.getByText(mode, { exact: true }).click();
        await page.getByRole('checkbox', { name: 'CloudFront の AWS WAF を有効にする' }).check();
        await page.getByRole('button', { name: '変更内容を確認' }).click();
        await page.getByRole('button', { name: 'キャンセル' }).click();
        await expect(page.getByText('AWS WAF 無効')).toBeVisible();

        const invalidRequest = await page.evaluate(async () => {
          try {
            await window.project.apply({ baseRevision: 1, operation: { type: 'unsupported' as 'enable-waf' } });
            return 'accepted';
          } catch {
            return 'rejected';
          }
        });
        expect(invalidRequest).toBe('rejected');

        await page.getByRole('button', { name: '変更内容を確認' }).click();
        await page.getByRole('button', { name: '承認して適用' }).click();
        await expect(page.getByText('AWS WAF 有効')).toBeVisible();
        await expect(page.getByRole('button', { name: '適用済み' })).toBeDisabled();
        await expect(page.getByTestId('waf-delta')).toHaveText('$0.00');
        const retry = await page.evaluate(() => window.project.apply({
          baseRevision: 1,
          operation: { type: 'enable-waf' },
        }));
        expect(retry.status).toBe('stale');
        expect(retry.project.revisions).toHaveLength(2);
      } finally {
        await first.close();
      }

      const second = await launch();
      try {
        const page = await second.firstWindow();
        await expect(page.getByText('AWS WAF 有効')).toBeVisible();
        await page.getByText(mode, { exact: true }).click();
        await expect(page.getByTestId('waf-delta')).toHaveText('$0.00');
        await expect(page.getByRole('button', { name: '適用済み' })).toBeDisabled();
        await page.getByRole('link', { name: '変更履歴' }).click();
        await expect(page.getByRole('heading', { name: '変更履歴' })).toBeVisible();
        await expect(page.getByRole('listitem')).toHaveCount(2);
        await expect(page.getByText('CloudFront に AWS WAF を追加')).toBeVisible();
      } finally {
        await second.close();
      }
    } finally {
      rmSync(profile, { recursive: true, force: true });
    }
  });
}
