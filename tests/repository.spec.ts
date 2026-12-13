import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test } from '@playwright/test';

test('model preferences, scoped Git analysis, citations, conversation and approved import', async () => {
  test.setTimeout(90_000);
  test.skip(process.platform === 'win32', 'The CLI fixture uses a Unix shebang');
  const profile = mkdtempSync(join(tmpdir(), 'archlab-repo-'));
  const root = join(profile, 'photos');
  const launch = () => _electron.launch({
    args: ['.', '--user-data-dir=' + profile],
    env: { ...process.env, ARCHLAB_CODEX_BIN: join(process.cwd(), 'tests/fixtures/codex-app-server.mjs') },
  });
  const file = (path: string, text: string) => writeFileSync(join(root, path), text);
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd: root });
  try {
    mkdirSync(join(root, 'app'), { recursive: true });
    mkdirSync(join(root, 'infra'));
    file('app/upload.ts', 'const LOCAL_ONLY = "committed";');
    file('app/other.ts', 'FORBIDDEN');
    file('infra/main.tf', 'resource "aws_s3_bucket" "photos" {}');
    file('.env', 'FORBIDDEN');
    file('app/settings.json', '{"password":"FORBIDDEN"}');
    symlinkSync('../app/other.ts', join(root, 'link.ts'));
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'fixture');
    file('app/upload.ts', 'const LOCAL_ONLY = "changed";');
    file('app/new.ts', 'FORBIDDEN');
    const first = await launch();
    try {
      const page = await first.firstWindow();
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      await button('AI 設定').click();
      await page.getByLabel('既定', { exact: true }).selectOption('mock-sol');
      await page.getByLabel('リポジトリ分析', { exact: true }).selectOption('mock-astra');
      await page.getByLabel('リポジトリ分析の推論', { exact: true }).selectOption('high');
      await button('設定を保存').click();
      await page.getByRole('link', { name: 'プロジェクト' }).click();
      await first.evaluate(({dialog}, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
      }, root);
      await button('リポジトリを開く').click();
      await expect(page.getByRole('heading', { name: 'photos' })).toBeVisible();
      await expect(page.getByLabel('app/new.ts')).toHaveCount(0);
      await page.getByLabel('app/upload.ts').check();
      await page.getByLabel('app/settings.json').check();
      await button('送信内容を確認').click();
      await expect(page.getByText(/除外　app\/settings.json/)).toBeVisible();
      await page.locator('summary').filter({hasText:'app/upload.ts'}).click();
      await expect(page.locator('pre')).toContainText(['committed']);
      await expect(page.locator('pre').filter({ hasText: 'changed' })).toHaveCount(0);
      await button('確認して分析を開始').click();
      await expect(page.getByText('写真を保存する API です。')).toBeVisible();
      await expect(page.getByText(/2 件 ・ mock-astra/)).toBeVisible();
      await button('インフラ定義').click();
      await page.locator('.workspace-node').filter({ hasText: '画像バケット' }).click();
      await button('infra/main.tf:1–1').click();
      await expect(page.locator('.repo-code')).toContainText('aws_s3_bucket');
      await page.keyboard.press('Escape');
      await button('全体').click();
      await page.locator('.workspace-node').filter({ hasText: '画像 API' }).click();
      await button('分析結果をもとに相談').click();
      await page.getByLabel('今回のモデル', { exact: true }).selectOption('mock-astra');
      await page.getByLabel('今回のモデルの推論', { exact: true }).selectOption('high');
      await page.getByRole('textbox', { name: '質問' }).fill('モデル確認');
      await button('説明を聞く').click();
      await expect(page.getByText('mock-astra / high / 写真を保存する API です。 / api')).toBeVisible({ timeout: 10000 });
      await expect(button('回答を停止')).toHaveCount(0);
      await expect(page.getByLabel('今回のモデル', {exact:true})).toHaveValue('');
      await button('画像バケット').click();
      await expect(button('infra/main.tf:1–1')).toBeVisible();
      await expect(button('missing-reference')).toHaveCount(0);
      await button('分析全体の差分を確認').click();
      expect((await page.evaluate(() => window.project.read(2))).draft).toBeNull();
      await button('承認して下書きに反映').click();
      await expect(page.getByText('提案を下書きに反映しました。')).toBeVisible();
      const rejected = await page.evaluate(async () => {
        const bad = await window.codex.ask({ projectId: 2, question: 'test', choice: {model:'missing'} });
        const effort = await window.codex.ask({ projectId: 2, question: 'test', choice: {model:'mock-sol', effort:'high'} });
        return [bad, effort];
      });
      expect(rejected).toEqual(Array(2).fill({status:'failed',stage:'model/unavailable'}));
    } finally { await first.close(); }

    const restarted = await launch();
    try {
      const page = await restarted.firstWindow();
      await expect(page.getByText('編集中の下書き')).toBeVisible();
      const [settings, info, turns] = await page.evaluate(async () => Promise.all([
        window.codex.preferences(), window.repository.info(2), window.codex.conversation(2),
      ]));
      expect(settings.analysis).toEqual({ model:'mock-astra', effort:'high' });
      expect(info?.analysis?.trace?.actual).toBe('mock-astra');
      expect(JSON.stringify(info)).not.toContain('LOCAL_ONLY');
      expect(turns[0].analysisId).toBe(info?.analysis?.id);
      expect(turns[0].trace?.requested?.effort).toBe('high');
      const denied = await page.evaluate(async () => Promise.all(['../outside.ts', '.env', 'link.ts', 'app/new.ts'].map(async path => {
        try {
          await window.repository.preview({ projectId:2, mode:'head', paths:[path], depth:'overview' });
          return false;
        } catch { return true; }
      })));
      expect(denied.every(Boolean)).toBe(true);
      const scan = await page.evaluate(async () => {
        const repo = window.repository;
        const tracked = await repo.inventory(2, 'tracked');
        const all = await repo.inventory(2, 'untracked');
        const preview = await repo.preview({projectId:2, mode:'tracked', paths:['app/upload.ts','link.ts'], depth:'detail'});
        return {tracked, all, preview};
      });
      expect(scan.tracked.files.find(f => f.path === 'app/upload.ts')?.change).toBe('modified');
      expect(scan.tracked.files.find(f => f.path === 'infra/main.tf')?.change).toBe('related');
      expect(scan.tracked.files.some(f => f.path === 'app/new.ts')).toBe(false);
      expect(scan.all.files.some(f => f.path === 'app/new.ts')).toBe(true);
      expect(scan.preview.files).toHaveLength(1);
      expect(scan.preview.files[0].text).toContain('changed');
      file('app/worker.ts', 'const processImages = true;');
      git('add', 'app/worker.ts', 'app/upload.ts');
      git('rm', '-q', 'app/other.ts');
      git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--no-gpg-sign', '-qm', 'changes');
      const current = await page.evaluate(() => window.repository.inventory(2, 'head'));
      expect(current.comparison?.missing).toEqual(['app/other.ts']);
      expect(current.files.find(f => f.path === 'app/worker.ts')?.change).toBe('added');
      await page.getByRole('button', { name: '追加分析' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText(/追加・変更 2 件/)).toBeVisible();
      await dialog.getByRole('button', { name: '変更のみ選択' }).click();
      await expect(dialog.getByLabel(/infra\/main.tf/)).not.toBeChecked();
      await dialog.getByRole('button', { name: '変更と関連を選択' }).click();
      await expect(dialog.getByLabel(/infra\/main.tf/)).toBeChecked();
      await dialog.getByLabel('差分候補のみ表示').check();
      await expect(dialog.getByRole('checkbox')).toHaveCount(4);
      await dialog.getByRole('button', { name: '送信内容を確認' }).click();
      await expect(dialog.getByText(/3 件 ・ 本文/)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      expect((await page.evaluate(() => window.repository.info(2)))?.analysis?.id).toBe(info?.analysis?.id);
      file('app/upload.ts', 'BAD_LINE');
      expect(await page.evaluate(token => window.repository.analyze(2, token), scan.preview.token))
        .toMatchObject({status:'failed',stage:'analysis/stale'});
      const run = () => page.evaluate(async () => {
        const preview = await window.repository.preview({projectId:2, mode:'tracked', paths:['app/upload.ts'], depth:'detail'});
        return window.repository.analyze(2, preview.token);
      });
      expect(await run()).toMatchObject({status:'failed',stage:'analysis/validate'});
      file('app/upload.ts', 'const LOCAL_ONLY = "v2";');
      const cancelled = await page.evaluate(async () => {
        const preview = await window.repository.preview({projectId:2, mode:'tracked', paths:['app/upload.ts'], depth:'detail'});
        const task = window.repository.analyze(2, preview.token);
        await window.repository.cancel();
        return task;
      });
      expect(cancelled.status).toBe('cancelled');
      const edited = await page.evaluate(async () => {
        const project = await window.project.read(2);
        const draft = project.draft!;
        draft.architecture.resources[0].name = '編集中の名前';
        return window.project.updateDraft({ projectId: 2, version: draft.version, architecture: draft.architecture });
      });
      const next = await run();
      expect(next.status).toBe('completed');
      if (next.status !== 'completed') throw new Error('No analysis');
      expect(next.analysis.comparison?.previousId).toBe(info?.analysis?.id);
      const imported = await page.evaluate(async ({id, version}) => {
        const keep = await window.repository.propose(2, id, version, []);
        const overwrite = await window.repository.propose(2, id, version, ['api']);
        return [keep.architecture.resources[0].name, overwrite.architecture.resources[0].name];
      }, { id: next.analysis.id, version: edited.project.draft!.version });
      expect(imported).toEqual(['編集中の名前','画像 API']);
      file('app/upload.ts', 'changed again');
      expect(await page.evaluate(id => window.repository.evidence(2, id, 0),next.analysis.id)).toBeNull();
      expect((await page.evaluate(() => window.project.read(2))).draft?.architecture.resources).toHaveLength(2);
    } finally { await restarted.close(); }
    expect(readFileSync(join(profile, 'archlab.sqlite')).includes('LOCAL_ONLY')).toBe(false);
  } finally { rmSync(profile, { recursive: true, force:true }); }
});
