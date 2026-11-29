# アーキテクチャ案

Electron Main が Codex の stdio 子プロセス、SQLite、ローカルファイル操作を所有する。Preload は操作ごとの型付き API を公開し、Main は呼び出し元と入力を検証する。Renderer は context isolation と sandbox を有効にし、React と Mantine で描画する。Codex の通知は用途ごとに絞って Renderer に渡す。

構成グラフを共有ドメイン型で管理する。React Flow はその投影を描画し、ELK.js が配置を計算する。React の画面遷移には TanStack Router、編集中の状態には Jotai、チャートには Recharts を候補とする。配置と選択状態は構成の意味から独立させる。

SQLite は Main から Drizzle を介して使う。ベータ版の node:sqlite 用ドライバーはユーザー承認済み。PoC は DDL と CRUD の互換性だけを試し、MVP で Drizzle Kit によるマイグレーションと旧データからのアップグレードを検証する。

基盤には electron-vite を候補とし、ドメインロジックを Electron から独立させて Vitest で検証する。Playwright はローカルのデスクトップ動線に使う。Electron Builder と GitHub Actions による arm64 ビルドを Phase 4 で検証する。

- [Electron のセキュリティガイド](https://www.electronjs.org/docs/latest/tutorial/security)
- [Electron 42 の Node.js バージョン定義](https://github.com/electron/electron/blob/v42.0.0/DEPS)
- [Node.js SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)
- [Drizzle SQLite ガイド](https://orm.drizzle.team/docs/get-started-sqlite)
