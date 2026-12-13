import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
      if (project.architecture.schemaVersion !== 1) throw new Error('Expected the sample architecture');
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

test('designs two projects, restores drafts and exports an editable draw.io document', async () => {
  test.setTimeout(60_000);
  test.skip(process.platform === 'win32', 'The CLI fixture uses a Unix shebang');
  const profile = mkdtempSync(join(tmpdir(), 'archlab-workspace-e2e-'));
  const launch = () => _electron.launch({
    args: ['.', `--user-data-dir=${profile}`],
    env: { ...process.env, ARCHLAB_CODEX_BIN: join(process.cwd(), 'tests/fixtures/codex-app-server.mjs') },
    timeout: 15_000,
  });
  try {
    const first = await launch();
    try {
      const page = await first.firstWindow();
      await page.getByRole('link', { name: 'プロジェクト' }).click();
      await page.getByRole('textbox', { name: 'プロジェクト名' }).fill('写真共有の設計');
      await page.getByRole('button', { name: '空の構成から作成' }).click();
      await expect(page.getByRole('heading', { name: '構成キャンバス' })).toBeVisible();
      await page.getByRole('button', { name: 'Codex に相談' }).click();
      const question = page.getByRole('textbox', { name: '質問' });
      const generate = page.getByRole('button', { name: '構成案を作る' });
      await question.fill('無効な構成をためす');
      await generate.click();
      await expect(page.getByText('Codex で回答を生成できませんでした（proposal/validate）。')).toBeVisible();
      const approve = page.getByRole('button', { name: '承認して下書きに反映' });
      await expect(approve).toHaveCount(0);

      await question.fill('写真共有アプリを作りたい。');
      await generate.click();
      await expect(page.getByRole('heading', { name: '提案の変更点' })).toBeVisible();
      await expect(page.getByText('追加　Amazon SQS（その他の AWS サービス）', { exact: true })).toBeVisible();
      expect((await page.evaluate(() => window.project.read(2))).draft).toBeNull();
      await approve.click();
      await expect(page.getByText('提案を下書きに反映しました。')).toBeVisible();

      const iconFolder = join(profile, 'fixture-icons');
      const storageIcons = join(iconFolder, 'Architecture-Service-Icons_20261130', 'Arch_Storage', '48');
      mkdirSync(storageIcons, { recursive: true });
      const png = await first.evaluate(({ nativeImage }) => nativeImage
        .createFromBitmap(Buffer.alloc(64 * 64 * 4, 255), { width: 64, height: 64 }).toPNG().toString('base64'));
      writeFileSync(join(storageIcons, 'Arch_Amazon-Simple-Storage-Service_48.png'), Buffer.from(png, 'base64'));
      await first.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
      }, iconFolder);
      await page.getByRole('tab', { name: '構成', exact: true }).click();
      await page.getByRole('button', { name: 'AWS アイコンを読み込む' }).click();
      await expect(page.locator('img.workspace-service-icon')).toHaveCount(1);

      await page.getByRole('tab', { name: '部品' }).click();
      await page.getByRole('combobox', { name: '編集する部品' }).click();
      await page.getByRole('option', { name: 'Amazon SQS' }).click();
      await expect(page.getByText('この部品の固有設定、経路、料金は未評価です。')).toBeVisible();
      await page.getByRole('textbox', { name: '部品名' }).fill('Amazon SQS <画像>');
      await page.getByRole('button', { name: '部品を更新' }).click();
      await expect(page.getByText('下書きを保存しました。')).toBeVisible();

      await page.getByRole('tab', { name: '接続' }).click();
      await page.getByRole('combobox', { name: '編集する接続' }).click();
      await page.getByRole('option', { name: /処理を開始/ }).click();
      await page.getByRole('textbox', { name: '接続の用途' }).fill('キューを処理');
      await page.getByRole('button', { name: '接続を更新' }).click();
      await expect(page.getByText('キューを処理', { exact: true })).toBeVisible();
    } finally {
      await first.close();
    }

    const restarted = await launch();
    try {
      const page = await restarted.firstWindow();
      await expect(page.getByRole('heading', { name: '写真共有の設計' })).toBeVisible();
      await expect(page.getByText('編集中の下書き')).toBeVisible();
      const canvas = page.getByRole('region', { name: 'AWS 構成キャンバス' });
      await expect(canvas.getByText('Amazon SQS <画像>', { exact: true })).toBeVisible();

      await page.getByRole('button', { name: 'Codex に相談' }).click();
      await page.getByRole('textbox', { name: '質問' }).fill('図にどんな部品がある？');
      await page.getByRole('button', { name: '説明を聞く' }).click();
      await expect(page.getByText('現在の図に「写真 & 画像、Amazon SQS <画像>、サムネイル処理」があります。')).toBeVisible();

      const stale = await page.evaluate(async () => {
        const project = await window.project.read(2);
        if (!project.draft) throw new Error('Missing draft');
        return window.project.updateDraft({
          projectId: project.id,
          version: `revision-${project.revisions[0].id}`,
          architecture: project.draft.architecture,
        });
      });
      expect(stale.status).toBe('stale');

      const filePath = join(profile, 'photos.drawio');
      await restarted.evaluate(({ dialog }, path) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      }, filePath);
      await page.getByRole('button', { name: '.drawio 書き出し' }).click();
      await expect(page.getByText('構成図を書き出しました。')).toBeVisible();
      const output = readFileSync(filePath, 'utf8');
      expect(output).toContain('<mxGraphModel>');
      expect(output).toContain('value="写真 &amp; 画像"');
      expect(output).toContain('value="Amazon SQS &lt;画像');
      expect(output).toContain('resIcon=mxgraph.aws4.s3;');
      expect(output).toContain('source="resource-queue" target="resource-thumbnail"');
      expect(output).toContain('value="キューを処理"');

      await page.getByRole('button', { name: '構成を保存' }).click();
      await expect(page.getByText('構成を変更履歴に保存しました。')).toBeVisible();
      const saved = await page.evaluate(() => window.project.read(2));
      expect(saved.draft).toBeNull();
      expect(saved.architecture.schemaVersion).toBe(2);
      expect(saved.revisions).toHaveLength(2);

      await page.getByRole('link', { name: 'プロジェクト' }).click();
      await page.getByRole('listitem').filter({ hasText: '東京リージョンの基本構成' })
        .getByRole('button', { name: '開く' }).click();
      await page.getByRole('button', { name: '構成を編集・相談' }).click();
      await page.getByRole('button', { name: 'Codex に相談' }).click();
      await page.getByRole('textbox', { name: '質問' }).fill('既存の EC2 と DynamoDB の構成を見直したい。');
      await page.getByRole('button', { name: '構成案を作る' }).click();
      await expect(page.getByText('追加　アプリサブネット')).toBeVisible();
      await page.getByRole('button', { name: '承認して下書きに反映' }).click();
      await expect(page.getByText('提案を下書きに反映しました。')).toBeVisible();
      const legacy = await page.evaluate(() => window.project.read());
      expect(legacy.architecture.schemaVersion).toBe(1);
      expect(legacy.draft?.architecture.resources.find(node => node.id === 'ec2')?.parentId).toBe('subnet');
      expect(legacy.draft?.architecture.resources.some(node => node.kind === 'dynamodb')).toBe(true);
      await page.getByRole('button', { name: '.drawio 書き出し' }).click();
      await expect(page.getByText('構成図を書き出しました。')).toBeVisible();
      const grouped = readFileSync(filePath, 'utf8');
      expect(grouped).toContain('id="resource-subnet" parent="resource-vpc"');
      expect(grouped).toContain('id="resource-ec2" parent="resource-subnet"');
    } finally {
      await restarted.close();
    }
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
});
