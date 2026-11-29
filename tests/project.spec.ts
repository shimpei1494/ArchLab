import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { _electron, expect, test } from '@playwright/test';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { initialArchitecture } from '../src/shared/project';

test('OpenUI Lang validates, approves and saves a proposal across desktop restarts', async () => {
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
      const diagram = page.getByRole('region', { name: 'AWS 構成図' });
      await expect(diagram.getByText('CloudFront', { exact: true })).toBeVisible();
      await expect(diagram.getByText('DynamoDB', { exact: true })).toBeVisible();
      await expect(diagram.getByText('AWS WAF', { exact: true })).toHaveCount(0);
      await expect(diagram.getByText('既定の配置を表示しています。', { exact: false })).toHaveCount(0);
      await expect(page.getByTestId('waf-delta')).toHaveText('$6.60');
      const requests = page.getByRole('textbox', { name: '月間リクエスト数' });
      await requests.fill('2000000');
      await expect(page.getByTestId('waf-delta')).toHaveText('$7.20');
      await requests.fill('');
      await expect(page.getByText('リクエスト数は 0〜10 億の整数で入力してください。')).toBeVisible();
      await requests.fill('1000000');
      const invalid = page.getByRole('checkbox', { name: '無効なフォーム定義を試す' });
      await invalid.check();
      await expect(page.getByRole('alert')).toHaveText('設定フォームの定義を読み込めませんでした。');
      await expect(page.getByTestId('waf-delta')).toHaveText('$6.60');
      await expect(page.getByRole('button', { name: '変更内容を確認' })).toHaveCount(0);
      await page.getByRole('link', { name: '通信経路' }).click();
      await expect(page.getByRole('heading', { name: '通信経路シミュレーション' })).toBeVisible();
      const path = page.getByRole('region', { name: '選択された経路' });
      const endpoint = page.getByRole('checkbox', { name: 'DynamoDB Gateway Endpoint を関連付ける' });
      const nat = page.getByRole('checkbox', { name: 'NAT Gateway への既定ルートを追加する' });
      await expect(path.getByText('DynamoDB Gateway Endpoint', { exact: true })).toBeVisible();
      await endpoint.uncheck();
      await expect(path.getByText('NAT Gateway', { exact: true })).toBeVisible();
      await nat.uncheck();
      await expect(page.getByText('ルートなし')).toBeVisible();
      await endpoint.check();
      await expect(path.getByText('DynamoDB Gateway Endpoint', { exact: true })).toBeVisible();
      await page.getByRole('radio', { name: '公開 HTTPS サービス' }).check();
      await expect(page.getByText('ルートなし')).toBeVisible();
      await nat.check();
      await expect(path.getByText('NAT Gateway', { exact: true })).toBeVisible();
      await page.getByRole('link', { name: '変更履歴' }).click();
      await expect(page.getByRole('listitem')).toHaveCount(1);
      await page.getByRole('link', { name: '構成', exact: true }).click();
      await page.getByRole('checkbox', { name: 'CloudFront の AWS WAF を有効にする' }).check();
      await page.getByRole('button', { name: '変更内容を確認' }).click();
      await page.getByRole('button', { name: 'キャンセル' }).click();
      await expect(page.getByText('AWS WAF 無効')).toBeVisible();

      const invalidRequest = await page.evaluate(async () => {
        try {
          await window.project.apply({ projectId: 1, baseRevision: 1, operation: { type: 'unsupported' as 'enable-waf' } });
          return 'accepted';
        } catch {
          return 'rejected';
        }
      });
      expect(invalidRequest).toBe('rejected');

      await page.getByRole('button', { name: '変更内容を確認' }).click();
      await page.getByRole('button', { name: '承認して適用' }).click();
      await expect(page.getByText('AWS WAF 有効')).toBeVisible();
      await expect(diagram.getByText('AWS WAF', { exact: true })).toBeVisible();
      await expect(diagram.getByText('関連付け', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: '適用済み' })).toBeDisabled();
      await expect(page.getByTestId('waf-delta')).toHaveText('$0.00');
      const retry = await page.evaluate(() => window.project.apply({
        projectId: 1,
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
      await expect(page.getByRole('region', { name: 'AWS 構成図' }).getByText('AWS WAF', { exact: true })).toBeVisible();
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

test('streams a Codex form and enables it only after generation succeeds', async () => {
  test.setTimeout(60_000);
  test.skip(process.platform === 'win32', 'The CLI fixture uses a Unix shebang');
  const profile = mkdtempSync(join(tmpdir(), 'archlab-codex-e2e-'));
  const launch = () => _electron.launch({
    args: ['.', `--user-data-dir=${profile}`],
    env: { ...process.env, ARCHLAB_CODEX_BIN: join(process.cwd(), 'tests/fixtures/codex-app-server.mjs') },
    timeout: 15_000,
  });
  try {
    const electron = await launch();
    try {
      const page = await electron.firstWindow();
      const form = page.getByRole('checkbox', { name: 'CloudFront の AWS WAF を有効にする' });
      const generate = page.getByRole('button', { name: 'Codex でフォームを生成' });
      await generate.click();
      await expect(form).toBeDisabled();
      await page.getByRole('button', { name: '生成を停止' }).click();
      await expect(page.getByText('生成を停止しました。')).toBeVisible();
      await expect(form).toBeEnabled();

      await generate.click();
      await expect(form).toBeDisabled();
      await expect(page.getByText('Codex からフォーム定義を受信しました。')).toBeVisible();
      await expect(form).toBeEnabled();
      await form.check();
      await page.getByRole('button', { name: '変更内容を確認' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByText('AWS WAF 無効')).toBeVisible();
      await page.getByRole('button', { name: '承認して適用' }).click();
      await expect(page.getByText('AWS WAF 有効')).toBeVisible();
    } finally {
      await electron.close();
    }

    const restarted = await launch();
    try {
      const page = await restarted.firstWindow();
      await page.getByRole('link', { name: '変更履歴' }).click();
      const history = page.getByRole('region', { name: 'Codex 生成履歴' });
      const entry = history.getByRole('button', { name: /WAF フォーム定義/ });
      await expect(entry).toHaveCount(1);
      await expect(entry).toContainText('Revision 1');
      await entry.click();
      await expect(history.getByText('root = WafForm("enable-waf")')).toBeVisible();

      await page.getByRole('link', { name: 'プロジェクト' }).click();
      await page.getByRole('textbox', { name: 'プロジェクト名' }).fill('履歴のない構成');
      await page.getByRole('button', { name: '初期構成から作成' }).click();
      await expect(page.getByRole('heading', { name: '履歴のない構成' })).toBeVisible();
      await page.getByRole('link', { name: '変更履歴' }).click();
      await expect(page.getByText('このプロジェクトには生成履歴がありません。')).toBeVisible();
    } finally {
      await restarted.close();
    }
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
});

test('migrates a saved project and keeps new projects and their revisions separate', async () => {
  test.setTimeout(60_000);
  const profile = mkdtempSync(join(tmpdir(), 'archlab-projects-e2e-'));
  const launch = () => _electron.launch({ args: ['.', `--user-data-dir=${profile}`], timeout: 15_000 });
  try {
    const baseline = '20261129091943_initial';
    const migrations = join(profile, 'legacy-migrations');
    cpSync(join('drizzle', baseline), join(migrations, baseline), { recursive: true });
    {
      using db = new DatabaseSync(join(profile, 'archlab.sqlite'));
      migrate(drizzle({ client: db }), { migrationsFolder: migrations });
      const insert = db.prepare('INSERT INTO revisions (id, parent_id, architecture, created_at, description) VALUES (?, ?, ?, ?, ?)');
      insert.run(1, null, JSON.stringify(initialArchitecture), '2026-11-29T00:00:00Z', '旧版で作成');
      const updated = { ...initialArchitecture, frontend: { ...initialArchitecture.frontend, wafEnabled: true } };
      insert.run(2, 1, JSON.stringify(updated), '2026-11-29T01:00:00Z', '旧版で WAF を有効化');
    }

    const first = await launch();
    try {
      const page = await first.firstWindow();
      await expect(page.getByText('AWS WAF 有効')).toBeVisible();
      await page.getByRole('link', { name: '変更履歴' }).click();
      await expect(page.getByText('旧版で WAF を有効化')).toBeVisible();
      await expect(page.getByText('旧版で作成')).toBeVisible();

      await page.getByRole('link', { name: 'プロジェクト' }).click();
      await page.getByRole('textbox', { name: 'プロジェクト名' }).fill('比較用');
      await page.getByRole('button', { name: '初期構成から作成' }).click();
      await expect(page.getByRole('heading', { name: '比較用' })).toBeVisible();
      await expect(page.getByText('AWS WAF 無効')).toBeVisible();
      await page.getByRole('link', { name: '変更履歴' }).click();
      await expect(page.getByRole('listitem')).toHaveCount(1);
      await expect(page.getByText('旧版で WAF を有効化')).toHaveCount(0);
    } finally {
      await first.close();
    }

    const second = await launch();
    try {
      const page = await second.firstWindow();
      await expect(page.getByRole('heading', { name: '比較用' })).toBeVisible();
      await page.getByRole('link', { name: 'プロジェクト' }).click();
      const saved = page.getByRole('listitem').filter({ hasText: '東京リージョンの基本構成' });
      await saved.getByRole('button', { name: '開く' }).click();
      await expect(page.getByText('AWS WAF 有効')).toBeVisible();
      await page.getByRole('link', { name: '変更履歴' }).click();
      await expect(page.getByRole('listitem')).toHaveCount(2);
    } finally {
      await second.close();
    }
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
});

test('streams and restores a project conversation without applying changes', async () => {
  test.setTimeout(60_000);
  test.skip(process.platform === 'win32', 'The CLI fixture uses a Unix shebang');
  const profile = mkdtempSync(join(tmpdir(), 'archlab-conversation-e2e-'));
  const launch = () => _electron.launch({
    args: ['.', `--user-data-dir=${profile}`],
    env: { ...process.env, ARCHLAB_CODEX_BIN: join(process.cwd(), 'tests/fixtures/codex-app-server.mjs') },
    timeout: 15_000,
  });
  const initialQuestion = 'WAF の状態を教えてください。<b>確認</b>';
  try {
    const first = await launch();
    try {
      const page = await first.firstWindow();
      await page.getByRole('link', { name: '会話' }).click();
      await expect(page.getByText('このプロジェクトには会話履歴がありません。')).toBeVisible();
      const question = page.getByRole('textbox', { name: '質問' });
      const submit = page.getByRole('button', { name: '送信' });
      await question.fill('   ');
      await expect(submit).toBeDisabled();
      await expect(page.evaluate(async () => {
        try {
          await window.codex.ask({ projectId: 1, question: 'a'.repeat(2001) });
          return 'accepted';
        } catch {
          return 'rejected';
        }
      })).resolves.toBe('rejected');

      await question.fill('停止する質問');
      await submit.click();
      await expect(page.getByText('Revision 1 の WAF は無効です。')).toBeVisible();
      await page.getByRole('button', { name: '回答を停止' }).click();
      await expect(page.getByText('生成を停止しました。')).toBeVisible();
      await expect(question).toHaveValue('停止する質問');
      await expect(page.getByText('このプロジェクトには会話履歴がありません。')).toBeVisible();

      await question.fill(initialQuestion);
      await submit.click();
      await expect(page.getByText('Revision 1 の WAF は無効です。')).toBeVisible();
      await expect(question).toHaveValue('');
      const transcript = page.getByRole('region', { name: '会話履歴' });
      await expect(transcript.getByText(initialQuestion)).toBeVisible();
      await expect(transcript.locator('b')).toHaveCount(0);
      const project = await page.evaluate(() => window.project.read());
      expect(project.architecture.frontend.wafEnabled).toBe(false);
      expect(project.revisions).toHaveLength(1);
    } finally {
      await first.close();
    }

    const restarted = await launch();
    try {
      const page = await restarted.firstWindow();
      await page.getByRole('checkbox', { name: 'CloudFront の AWS WAF を有効にする' }).check();
      await page.getByRole('button', { name: '変更内容を確認' }).click();
      await page.getByRole('button', { name: '承認して適用' }).click();
      await expect(page.getByText('AWS WAF 有効')).toBeVisible();
      await page.getByRole('link', { name: '会話' }).click();
      await expect(page.getByText(initialQuestion)).toBeVisible();
      const question = page.getByRole('textbox', { name: '質問' });
      await question.fill('前の質問について、今の状態は？');
      await page.getByRole('button', { name: '送信' }).click();
      await expect(page.getByText(`Revision 2 の WAF は有効です。 前の質問「${initialQuestion}」を参照しました。`)).toBeVisible();
      await expect(question).toHaveValue('');

      await page.getByRole('link', { name: 'プロジェクト' }).click();
      await page.getByRole('textbox', { name: 'プロジェクト名' }).fill('会話のない構成');
      await page.getByRole('button', { name: '初期構成から作成' }).click();
      await expect(page.getByRole('heading', { name: '会話のない構成' })).toBeVisible();
      await page.getByRole('link', { name: '会話' }).click();
      await expect(page.getByText('このプロジェクトには会話履歴がありません。')).toBeVisible();
    } finally {
      await restarted.close();
    }
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
});
