# Codex App Server の技術検証

## 公式資料と実行結果

| 機能 | 公式資料・プロトコルでの確認 | 実行結果 |
| --- | --- | --- |
| ローカル接続 | stdio の JSONL、`initialize`、`initialized`、`account/read` | Codex CLI 0.172.0-alpha.2 で成功。未ログイン状態を取得 |
| ChatGPT 認証 | managed OAuth の `account/login/start` と `account/login/completed`。Codex が認証情報を管理 | 正式な認証 URL の発行を確認。macOS でログイン状態を WAF フォーム生成に再利用できたことを利用者が確認。CLI 0.172.0 の `account/read` で認証状態を取得 |
| 会話とストリーミング | `thread/start`、`turn/start`、`item/agentMessage/delta`、`turn/completed` | 認証済み実行待ち。PoC は試行ごとに一時スレッドを作る |
| 独自ツール | `dynamicTools` と `item/tool/call`。実験的 API の opt-in が必要 | 固定デモ構成を返す読み取り専用ツールを実装。モデルによる呼び出しは未検証 |
| 構造化出力 | `turn/start.outputSchema` はターン単位の JSON Schema | 完成メッセージを Valibot で検証する PoC を実装。モデル出力は未検証 |
| Web 検索 | `web_search` 設定と `webSearch` スレッド項目。利用可否には環境・ワークスペースの設定が関わる | live 検索モードで AWS の公式料金ページを要求する PoC を実装。実検索は未検証 |
| キャンセル | `turn/interrupt` と終了通知 | 割り込みと終了状態の確認を実装。モデル実行中の挙動は未検証 |
| SQLite | Electron 42 は Node.js 24 系を内蔵。Drizzle 1.0.0-beta.22 は `drizzle-orm/node-sqlite` を公開 | Linux x86_64 と macOS arm64 の Electron 42.11.18、Node 24.19.0、SQLite 3.53.3 で書き込み・再オープン・読み取りに成功。macOS arm64 の Playwright で Main Process の起動とマイグレーションを確認 |

App Server の詳細は検証に使った CLI から `codex app-server generate-ts --experimental --out <directory>` で生成した定義と、公式リポジトリの公開資料を照合した。運用時にサポートする CLI バージョンは、安定版で同じ試験を行って確定する。

- [App Server 公開ドキュメント](https://developers.openai.com/codex/app-server)
- [公式リポジトリの App Server プロトコル例](https://github.com/openai/codex/blob/rust-v0.100.0/codex-rs/app-server/README.md)
- [Codex 設定リファレンス](https://developers.openai.com/codex/config-reference)
- [Electron リリース](https://github.com/electron/electron/releases/tag/v42.11.18)

## 認証・利用条件・配布

公式 Codex CLI は ChatGPT アカウントによるサインインを案内している。プランごとの対象機能、利用枠、組織ワークスペースの管理者設定は利用するアカウントに依存する。PoC はユーザーがインストールした CLI の managed OAuth を使い、トークンは Codex が専用ディレクトリにファイルとして保持する。製品版では macOS の Keychain を使う案と、専用ディレクトリでのファイル保存案を実機で比較する。

公開プロトコルが利用可能という技術上の確認に加え、製品配布前には第三者クライアントで各アカウントの契約を利用できる条件、組織での認可、Codex CLI を同梱する場合の Apache-2.0 上の義務を確認する。今回の環境では OpenAI のポリシーページへの接続が拒否されたため、個人向け・組織向けの契約本文と ArchLab の外部配布への適用は確認保留。

- [Codex CLI 公式 README と ChatGPT ログイン案内](https://github.com/openai/codex#using-codex-with-your-chatgpt-plan)
- [ChatGPT プランでの Codex 利用](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan)
- [OpenAI 利用規約](https://openai.com/policies/terms-of-use/)
- [OpenAI Services Agreement](https://openai.com/policies/services-agreement/)
- [Codex CLI のライセンス](https://github.com/openai/codex/blob/main/LICENSE)


## デスクトップでの WAF フォーム生成

開発版のアプリは PoC と同じ `.archlab-poc/codex/` のログイン状態を利用する。Main から独立した App Server を起動し、Web 検索を無効にした一時スレッドに WAF フォーム用の固定指示を送る。料金やプロジェクトの保存データはリクエストに含めない。フォームの生成と構成変更の承認は別の操作として扱う。

Linux の Electron で模擬 App Server を使い、差分受信、生成中の操作制限、停止、完了後の承認と保存を確認した。実 CLI ではアカウント状態の取得まで確認済み。macOS の開発版で、利用者が ChatGPT にログインした状態から WAF フォームの生成と表示まで確認済み。

デスクトップの初期化では `experimentalApi` を有効にする。`thread/start` で実行環境を空にする指定に必要で、この指定を外すと CLI は RPC エラー `-32600` を返す。実 CLI で再現し、初期化変更後にスレッドの作成を確認した。

## プロジェクト会話の検証

macOS arm64 の Playwright で、模擬 App Server を使って差分受信、停止、再起動後の履歴復元、最新の構成を使った続きの質問、プロジェクト間の履歴の分離を確認した。Codex CLI 0.172.0 では `npm run probe:codex -- status` で ChatGPT 認証状態を取得できた。新しい会話経路で実際の回答生成を確認するには、サンプル構成を ChatGPT へ送信する検証が残っている。

構成キャンバスの「構成案を作る」は `turn/start.outputSchema` で説明、仮定、構成グラフを要求する。Main は受信したグラフの形式とリソース・接続の制約を照合し、承認時に生成元のリビジョンまたは下書きの版を確認する。模擬 App Server の検証では、未登録サービスを含む案と既存構成への追加案を扱う。実 Codex の構造化出力は実際の応答を使って検証する必要がある。
