# ArchLab

AWS 構成を対話で設計・比較するローカルデスクトップアプリの試作です。構成の表示、変更提案の承認、SQLite での保存・履歴表示を試せます。

## デスクトップアプリの起動

Node.js 24 と npm が必要です。

```sh
npm ci
npm run dev
```

初回起動時に Electron 本体を取得します。手動で取得する場合は `npm exec -- install-electron` を実行してください。

「プロジェクト」では、名前を付けて東京リージョンの初期構成から新規プロジェクトを作成できます。構成と変更履歴はプロジェクトごとに保存され、再起動時に最後に開いたプロジェクトが表示されます。旧版の構成と履歴は更新時に「東京リージョンの基本構成」へ引き継がれます。

「AWS 構成図」では、保存した構成の静的配信、API、データ操作の関係を表示します。図はドラッグで移動でき、左下のボタンでズームと全体表示を切り替えられます。

「料金比較と設定」で「CloudFront の AWS WAF を有効にする」にチェックし、「変更内容を確認」から承認すると、変更が「変更履歴」に追加されます。終了後も構成は Electron のユーザーデータディレクトリ内の `archlab.sqlite` に残ります。サンプル提案はローカルデータで動きます。料金カードと設定フォームは OpenUI Lang で描画します。「無効なフォーム定義を試す」を選ぶと、設定フォームのエラー表示を確認できます。

ビルドしたアプリは `npm run build` のあと `npm start` で起動できます。承認・保存・再起動の動線は `npm run test:e2e` で検証できます。画面のない Linux では Xvfb などの仮想ディスプレイ上で実行します。

「通信経路」では、プライベートサブネット内の EC2 からの IPv4 経路を試せます。宛先を選び、Gateway Endpoint の関連付けや NAT Gateway への既定ルートを切り替えると、選択されたルートと経由点が更新されます。「料金比較と設定」では、月間リクエスト数を変えて WAF のサンプル月額を比較できます。これらの試算条件は保存済み構成には反映されません。

## Codex で設定フォームを生成

Codex CLI は別途インストールします。未インストールの場合は、以下を実行してバージョンが表示されることを確認します。

```sh
npm install -g @openai/codex
codex --version
```

インストール済みでも ArchLab から見つからない場合は、`export ARCHLAB_CODEX_BIN="/path/to/codex"` で実行ファイルの絶対パスを指定し、同じターミナルでログインと開発起動を行ってください。

リポジトリのルートから `npm run probe:codex -- login` を実行し、同じ端末のブラウザで ChatGPT にサインインします。次に `npm run dev` でアプリを開き、「Codex でフォームを生成」を選びます。生成対象は WAF 設定フォームです。完了した応答は「変更履歴」の「Codex 生成履歴」で確認できます。初期表示は引き続きローカルのサンプルで確認できます。

「会話」では、開いているプロジェクトの AWS 構成について Codex に質問できます。「送信」を選ぶと、質問、保存済みの構成、直近の会話 6 往復を Codex に送信します。完了した質問と回答は、送信時のリビジョンとともにプロジェクトに保存されます。生成中は「回答を停止」で中断できます。構成の変更は「構成」画面で提案を承認して適用します。

## Phase 0 PoC の実行

Node.js 24、npm、PATH 上の Codex CLI が必要です。検証時の CLI は `0.172.0-alpha.2` です。別のバイナリを試す場合は `ARCHLAB_CODEX_BIN` に絶対パスを指定できます。

```sh
npm ci
npm run check
npm run probe:sqlite
npm run probe:codex -- status
```

以下は個人の ChatGPT ログインを使う検証です。ログイン URL はコマンドを起動した端末のブラウザで開きます。認証状態は作業ディレクトリの `.archlab-poc/codex/` に分離され、その後の検証で再利用されます。

```sh
npm run probe:codex -- login
npm run probe:codex -- tools
npm run probe:codex -- search
npm run probe:codex -- cancel
```

- [調査・検証結果](docs/codex-integration.md)
- [製品の目的と初期構成](docs/product.md)
- [アーキテクチャ](docs/architecture.md)
- [ドメインモデル](docs/domain-model.md)
- [Generative UI の比較](docs/generative-ui.md)
- [MVP ロードマップ](docs/roadmap.md)
