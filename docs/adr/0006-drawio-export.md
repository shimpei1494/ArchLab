# ADR 0006 — AWS 構成図の draw.io 出力

状態は採用。初回リリースは編集可能な `.drawio` の書き出しを対象とする。

## 背景

壁打ちで作った AWS 構成案を、チームに渡して編集や設計レビューを続けられるようにする。構成画面では React Flow と ELK.js を使っており、編集可能なキャンバスはこの描画と配置を基盤とする。 [構成キャンバスの方針](0005-editable-architecture-workspace.md)

## 採用方針

- ArchLab の構成データとキャンバスの配置から、画面表示と出力ファイルを作る。構成画面では AWS サービスのアイコン、VPC・サブネットの枠、ラベル付きの接続線を使う。部品カタログに、画面で使うアイコンと draw.io で使う図形の対応を持たせる。 [AWS 公式アーキテクチャアイコン](https://aws.amazon.com/architecture/icons/) · [draw.io の AWS 図形ライブラリ](https://www.drawio.com/docs/diagram-types/aws-diagrams/)
- キャンバスに表示中の下書きや保存済み構成を一つの `.drawio` ファイルに書き出す。初回は一ページの非圧縮 XML とし、部品、ラベル、位置、グループ、接続の端点を編集可能な要素として保持する。AWS サービスは対応する draw.io 内蔵図形を使い、カタログ外のサービスも名前付きの汎用図形として出力する。 [`.drawio` ファイル仕様](https://www.drawio.com/docs/reference/file-format/)
- TypeScript の変換処理で構成と配置を `.drawio` の要素に対応づける。XML の組み立てには `xmlbuilder2` を第一候補とする。 [xmlbuilder2](https://oozcitak.github.io/xmlbuilder2/builder-functions.html)
- [リポジトリ分析](0008-local-repository-analysis.md)から取り込んだ図にも同じ出力規則を使う。書き出すのは選択中の構成と配置で、根拠のパスやコード、会話履歴、個人のモデル設定は付加しない。共有前に図中のラベルを確認できるようにする。

## 代替案

- `@pairdraw/drawio` は TypeScript での読み書きを提供する。draw.io で編集したファイルを取り込む要件が決まった段階で、対応範囲と依存関係を比較する。 [パッケージの説明](https://www.npmjs.com/package/@pairdraw/drawio?activeTab=readme)
- draw.io Embed mode はアプリ内で draw.io の編集機能を使える。既存の編集画面と構成データを双方向に同期する設計が必要になる。 [draw.io Embed mode](https://www.drawio.com/docs/reference/embed-mode/)

## 検証と配布前の確認

VPC とサブネットの中に複数サービスを置いた構成を出力し、draw.io で開く。画面上の配置と接続先が対応しており、個別ノードの移動、ラベル編集、接続の変更、グループごとの移動ができることを確認する。公開前に対応する draw.io の環境を決め、使用する AWS 図形をその環境で検証する。ArchLab に公式アイコン素材を同梱する場合は、素材の利用条件と配布方法を確認する。
