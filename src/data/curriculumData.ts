export interface SessionMeta {
  id: string; // S001 〜 S250
  week: number; // 1 〜 12
  domain: "D1" | "D2" | "D3" | "D4";
  tag: string; // T01 〜 T14
  theme: string;
  summary: string;
  recommendedTimeSec: number;
}

// SAA-C03 250セッション体系の完全マスタ定義生成
const DOMAIN_DISTRIBUTION = [
  { domain: "D1" as const, weight: 30, tagList: ["T04", "T03", "T10", "T11"] }, // 75 sessions (S001 - S075)
  { domain: "D2" as const, weight: 26, tagList: ["T01", "T02", "T05", "T06"] }, // 65 sessions (S076 - S140)
  { domain: "D3" as const, weight: 24, tagList: ["T07", "T08", "T09"] },       // 60 sessions (S141 - S200)
  { domain: "D4" as const, weight: 20, tagList: ["T12", "T13", "T14"] },       // 50 sessions (S201 - S250)
];

const THEME_TEMPLATES: Record<string, string[]> = {
  T01: ["EC2インスタンスタイプ選定", "EBSボリュームgp3/io2/st1特徴", "Auto Scalingグループ設定とスケーリングポリシー", "AMIバックアップとライフサイクル", "EFS共有ストレージアーキテクチャ"],
  T02: ["S3バケットアクセス制御(バケットポリシー/ACL)", "S3ストレージクラス7種比較", "S3 Intelligent-Tiering自動移行", "S3 Lifecycleルールと暗号化", "S3 Cross-Region Replication (CRR/SRR)"],
  T03: ["VPCサブネット設計とCIDR計算", "Internet GatewayとNAT Gateway配置", "Security Group(ステートフル)仕様", "Network ACL(ステートレス)ルール設計", "VPC Endpoint (Gateway/Interface)"],
  T04: ["IAM ユーザ・グループ・ロールの基本", "IAMポリシー評価論理(明示的Deny優先)", "AWS OrganizationsとSCP継承", "IAM Roles for EC2/ECS/Lambda", "マルチアカウント構成とクロスアカウントアクセス"],
  T05: ["RDS Multi-AZ高可用性構成", "RDS Read Replica分散構成", "Aurora Serverless v2スケーリング", "DynamoDBキャパシティモード(On-Demand/Provisioned)", "ElastiCache (Redis/Memcached) キャッシュ戦略"],
  T06: ["CloudFrontディストリビューションとOAC認証", "Route 53 ルーティングポリシー(加重/位置/障害)", "Global AcceleratorとCloudFront比較", "API Gatewayとカスタムドメイン", "S3 Static Web Hosting + CloudFront"],
  T07: ["Lambda実行環境とタイムアウト制限", "Lambda Event Source Mapping", "ECS Fargateコンテナ設計", "Step Functionsステートマシン", "SQS標準キュー vs FIFOキュー"],
  T08: ["Kinesis Data Streams vs Firehose", "SNSトピック通知とクロスリージョン", "EventBridgeイベントルーター", "MSK (Managed Streaming for Kafka)", "Glue ETLパイプライン"],
  T09: ["Athena S3標準クエリ最適化", "RedshiftデータウェハウスとRA3", "OpenSearch (Elasticsearch) ログ検索", "EMR並列データ処理", "QuickSightダッシュボード統合"],
  T10: ["KMSカスタマーマネージドキーと自動回転", "Secrets Manager vs Parameter Store", "AWS Shield Advanced DDoS対策", "AWS WAF Web ACLルール作成", "GuardDuty脅威検出とSecurity Hub"],
  T11: ["CloudTrail監査ログの整合性検証", "CloudWatch LogsとMetric Filter", "Configルールのコンプライアンス自動修正", "Systems Manager (SSM) Patch Manager", "AWS Health Dashboardイベント検出"],
  T12: ["Cost ExplorerとBudgetアラート", "AWS Compute Savings Plans設計", "Reserved Instances (RI) 最適購入", "Storage Gateway (Volume/File/Tape)", "S3 Glacier Deep Archiveコスト最適化"],
  T13: ["CloudFormation テンプレート設計", "AWS CDK (Cloud Development Kit)", "Service Catalogによるガバナンス", "Elastic Beanstalk デプロイ戦略", "AppConfig と Feature Flags"],
  T14: ["AWS Well-Architected Framework 5つの柱", "災害復旧 (DR) パターン (RTO/RPO)", "ハイブリッドクラウド (Direct Connect / Site-to-Site VPN)", "Control Towerと Landing Zone", "マルチリージョン活活構成アーキテクチャ"]
};

export const ALL_250_SESSIONS: SessionMeta[] = Array.from({ length: 250 }, (_, i) => {
  const num = i + 1;
  const id = `S${num.toString().padStart(3, "0")}`;
  const week = Math.ceil(num / 21); // 12週間分に分配 (約21セッション/週)

  let domain: "D1" | "D2" | "D3" | "D4" = "D1";
  let tag = "T01";

  if (num <= 75) {
    domain = "D1";
    tag = ["T04", "T03", "T10", "T11"][(num - 1) % 4];
  } else if (num <= 140) {
    domain = "D2";
    tag = ["T01", "T02", "T05", "T06"][(num - 76) % 4];
  } else if (num <= 200) {
    domain = "D3";
    tag = ["T07", "T08", "T09"][(num - 141) % 3];
  } else {
    domain = "D4";
    tag = ["T12", "T13", "T14"][(num - 201) % 3];
  }

  const templates = THEME_TEMPLATES[tag] || ["AWSアーキテクチャ基礎設計"];
  const templateIdx = (num - 1) % templates.length;
  const theme = `[${id}] ${templates[templateIdx]} (Step ${(num % 5) + 1})`;
  const summary = `15分で「${templates[templateIdx]}」の図解理解・シナリオ問題即答・SAA罠ポイントをマスター`;

  return {
    id,
    week: week > 12 ? 12 : week,
    domain,
    tag,
    theme,
    summary,
    recommendedTimeSec: 900
  };
});
