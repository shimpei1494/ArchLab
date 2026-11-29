# ArchLab

AWS 構成を対話で設計・比較するローカルデスクトップアプリの試作です。現在は Phase 0 の技術検証段階です。

## PoC の実行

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
