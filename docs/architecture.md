# アーキテクチャ案

Electron Main が Codex の stdio 子プロセス、SQLite、ローカルファイル操作を所有する。Preload は操作ごとの型付き API を公開し、Main は呼び出し元と入力を検証する。Renderer は context isolation と sandbox を有効にし、React と Mantine で描画する。Codex の通知は用途ごとに絞って Renderer に渡す。

構成グラフを共有ドメイン型で管理する。React Flow はその投影を描画し、ELK.js が配置を計算する。React の画面遷移には TanStack Router、編集中の状態には Jotai、チャートには Recharts を候補とする。配置と選択状態は構成の意味から独立させる。

SQLite は Main から Drizzle を介して使う。ベータ版の node:sqlite 用ドライバーはユーザー承認済み。Phase 1 では Drizzle Kit で生成した初回マイグレーションを起動時に適用する。今後のスキーマ変更時には、前バージョンのデータからのアップグレードも検証する。

基盤には electron-vite を採用した。Playwright で Electron を起動し、保存と再起動を検証する。ドメインロジックが増えた段階で Vitest による単体検証を追加する。Electron Builder と GitHub Actions による arm64 ビルドを Phase 4 で検証する。

Phase 1 は単一の初期プロジェクトを扱い、最新リビジョンを現在の構成として表示する。保存するのは構成スナップショットと親リビジョンを含む履歴。Main は IPC の送信元と Valibot スキーマを確認し、提案の変更元が現在のリビジョンと一致する場合に同一トランザクションで変更を保存する。

- [Electron のセキュリティガイド](https://www.electronjs.org/docs/latest/tutorial/security)
- [Electron 42 の Node.js バージョン定義](https://github.com/electron/electron/blob/v42.0.0/DEPS)
- [Node.js SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)
- [Drizzle SQLite ガイド](https://orm.drizzle.team/docs/get-started-sqlite)

現在の構成図は保存済み構成を React Flow のノードとエッジに投影し、ELK.js で配置する。初期プロジェクトの用途から静的配信と API・データ操作の論理的な依存関係を描く。WAF を承認して有効にすると Web ACL の関連付けを点線で表示する。図の配置は一時的な表示状態として扱う。


## プロジェクトの保存

旧版のリビジョンは、スキーマ移行で既定プロジェクトに引き継ぐ。新規プロジェクトと最初のリビジョンは同じトランザクションで保存する。変更提案にはプロジェクト ID と変更元リビジョン ID が含まれ、Main は対象プロジェクトの最新リビジョンとの一致を確認する。最後に開いたプロジェクト ID は画面の設定として保持する。

Codex フォーム生成の完了応答は、生成開始時のリビジョン ID と受信日時に関連付けて SQLite に保存する。履歴は対象プロジェクトのリビジョンを基準に取得し、定義をプレーンテキストとして表示する。停止した生成や途中の差分は保存しない。

自由入力の会話は、回答が完了した時点で質問、回答、送信時のリビジョン ID、保存日時を 1 行として SQLite に保存する。「会話」画面は対象プロジェクトの履歴をプレーンテキストで表示する。各回答は一時スレッドで生成し、質問、最新の保存済み構成、リビジョン ID、同じプロジェクトの直近 6 往復を文脈に含める。フォーム生成と会話は同じ App Server クライアントを使い、実行中の操作に対応するストリームと停止用 IPC を使う。

- [ADR 0004 — Codex のプロジェクト会話](adr/0004-project-conversation.md)

## 構成キャンバス

構成キャンバスはリソースの所属と接続を持つバージョン 2 の構成モデルを使う。旧版の固定構成は表示時にリソースと接続へ展開し、既存のリビジョンはそのまま参照できる。編集はプロジェクトごとに一つの下書きへ保存し、確定時は同一トランザクションでリビジョンを追加して下書きを取り除く。下書きを更新するたびに版を発行し、古い版を参照する手操作や Codex 提案の反映を拒否する。

キャンバスと draw.io 出力はリソース、接続、グループ、配置を共通のデータから作る。draw.io の編集可能な XML は Main でシリアライズし、保存ダイアログで選ばれたファイルへ書き込む。利用者が読み込んだ AWS アイコンは Electron のユーザーデータ内に保持する。

- [ADR 0005 — 編集できる AWS 構成キャンバス](adr/0005-editable-architecture-workspace.md)
- [ADR 0006 — AWS 構成図の draw.io 出力](adr/0006-drawio-export.md)
- [ADR 0011 — AWS 構成図の階層配置と接続線の自動調整（実装予定）](adr/0011-architecture-layout.md)

## 通信経路シミュレーション

「処理の流れ」は表示中の構成の依存関係を幅優先で探索し、送信元から宛先までの最短経路を一つ選ぶ。関連付けを除外し、循環する接続でも各ノードを一度だけ訪問する。React Flow 上の再生は論理的な依存を説明するもので、実際の通信の観測や到達性判定は行わない。

「IPv4 経路と料金」は DynamoDB への依存がある EC2 を抽出し、送信元がプライベートサブネットにあると仮定する。DynamoDB Gateway Endpoint を関連付けた場合、同一リージョンの DynamoDB 宛て通信ではサービスのプレフィックスリストに対応するルートを優先する。公開 HTTPS サービスはこのルートに一致せず、NAT Gateway への既定ルートがある場合にそのルートを選ぶ。両経路に一致しなければ、ルートテーブルで終了する。

この画面の入力は試行用の一時状態。NAT Gateway のパブリックサブネット側と Internet Gateway は構成済みと仮定する。判定は IPv4 の送信ルートに限定し、DNS、セキュリティグループ、ネットワーク ACL、エンドポイントポリシーは評価対象外。

料金計算と経路図は `src/shared/egress.ts` の同じルート判定を使う。使用量と料金の計算はローカルで完結する。前提と未評価項目は [ADR 0009](adr/0009-traffic-simulation.md) に記録する。

- [AWS VPC Gateway Endpoint のルーティング](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)
- [AWS VPC NAT Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)

## 個人設定とリポジトリ分析

Main は端末のユーザーデータ内の `model-preferences.json` にモデルの個人設定を保存する。会話と分析の送信時に指定を解決し、明示指定があれば同じ App Server の一覧とスレッド開始応答を照合する。認証情報は Codex が管理する。

Git リポジトリのルートはネイティブのフォルダー選択で取得し、プロジェクトごとに `repositories` へ記録する。Main は選択された相対パスを Git の一覧と照合し、抜粋のプレビューを作る。送信時に対象の版とハッシュを再検査し、確認済みの資料を隔離した作業場所の Codex に渡す。分析結果は構成スキーマ、参照 ID、ファイルと行範囲を検証して `analyses` に保存する。送信した抜粋はこのテーブルに保存しない。分析の根拠を開くときは元ファイルを読み直し、ハッシュが一致した行を表示する。

分析結果は参照用の構成として表示する。取り込みは編集用の下書きとの差分を作って承認を待つ。キャンバスでの追加質問では、分析結果の構成、要約、判定区分、選択中の ID を渡す。説明の応答に含まれる参照 ID は分析結果と照合し、対応する部品や接続へ移動できるようにする。

- [モデル選択](adr/0007-codex-model-selection.md)
- [リポジトリ分析](adr/0008-local-repository-analysis.md)
