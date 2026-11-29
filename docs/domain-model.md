# ドメインモデル案

- Project は ID と現在の Revision を持つ。Revision は保存した構成、親 Revision、適用日時を持つ。
- Architecture はスキーマバージョン、リージョン、型付きの Resource と Connection を持つ。Resource は安定 ID と種類別の設定を持ち、Connection は両端の ID と用途を参照する。
- Proposal は変更元 Revision と編集操作を持つ。適用時に参照整合性とリソース制約を検証し、変更元が最新の場合に限り新しい Revision を同一トランザクションで保存する。
- PriceObservation はサービス・料金項目、値、通貨、リージョン、単位、出典 URL と取得日時を持つ。見積もりは保存済み単価と利用量からプログラムで計算し、前提と未取得項目を表示する。
- 通信経路の計算は、明示されたサブネット、宛先、ルートテーブル、Gateway Endpoint の関連付けから、経由点と到達性の理由を返す。
- 会話と生成 UI は Project や Revision を参照できる。構成変更の反映は Proposal の適用を経由する。
