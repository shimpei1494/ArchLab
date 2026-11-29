# プロダクト

ArchLab は、AWS アーキテクチャを図として編集し、AI と対話しながら構成・費用・通信経路を比較する学習・設計ツール。計算と通信経路の評価はローカルの論理モデルで行う。

初期シナリオは東京リージョン（ap-northeast-1）。React の静的フロントエンドを S3 と CloudFront で配信し、FastAPI を単一 EC2 で稼働させる。データベースは DynamoDB オンデマンド。WAF とアプリケーションの Multi-AZ は初期状態で無効。

MVP の対象は macOS Apple Silicon 上の個人・少人数利用。AWS リソース作成、Terraform 連携、Web 版は将来の検討対象。
