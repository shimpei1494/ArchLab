# ADR 0001 — Electron と SQLite

状態は Electron 採用方針、Drizzle ベータ使用承認済み、対象 OS での動作検証待ち。

Electron 内蔵の Node.js と node:sqlite を使い、DB 接続を Main に置く。Drizzle の安定系列 0.45.4 には node:sqlite 専用エントリーポイントがなく、PoC は実際にエントリーポイントが確認できた 1.0.0-beta.22 を固定する。代替は node:sqlite の直接利用、または安定版 Drizzle と別 SQLite ドライバーの組み合わせ。直接利用は ORM の恩恵が減り、ネイティブアドオンを使う構成は Electron ABI と arm64 ビルドの検証が増える。

PoC の型チェックでは、Drizzle の他 DB 向け宣言を含む依存型の診断を避けるため `skipLibCheck` を設定した。プロジェクトのコードは strict で検査する。
