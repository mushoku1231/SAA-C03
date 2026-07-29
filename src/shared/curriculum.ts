/**
 * The 250-session SAA-C03 curriculum. Single source of truth.
 *
 * This existed twice -- once here (as src/data/curriculumData.ts) for the
 * client and once inline in server.ts for queue generation -- with different
 * theme tables. The domain/tag assignment matched, but the client rotated
 * through 5 themes per tag while the server rotated through 3, so from S005
 * onward the two disagreed about what a session is even about: the queue said
 * "S005: AWS Organizations + SCP" while the curriculum browser and the AI
 * prompt said "マルチアカウント構成とクロスアカウントアクセス".
 *
 * `theme` is the descriptive text only. It used to carry an "[S005] ... (Step 3)"
 * decoration, which duplicated the session id already shown next to it in the
 * UI and added noise to every AI prompt built from it.
 */

export interface SessionMeta {
  id: string; // S001 - S250
  week: number; // 1 - 12
  domain: "D1" | "D2" | "D3" | "D4";
  tag: string; // T01 - T14
  theme: string;
  summary: string;
  recommendedTimeSec: number;
}

export const TOTAL_SESSIONS = 250;

/**
 * Which tags belong to which exam domain, and the session ranges they cover.
 * Weights are the SAA-C03 blueprint percentages.
 */
export const DOMAIN_DISTRIBUTION = [
  { domain: "D1" as const, weight: 30, upTo: 75, tagList: ["T04", "T03", "T10", "T11"] },
  { domain: "D2" as const, weight: 26, upTo: 140, tagList: ["T01", "T02", "T05", "T06"] },
  { domain: "D3" as const, weight: 24, upTo: 200, tagList: ["T07", "T08", "T09"] },
  { domain: "D4" as const, weight: 20, upTo: 250, tagList: ["T12", "T13", "T14"] },
];

/**
 * Topics per tag. The labels in src/types.ts (SAA_TAGS) describe these, and
 * test/consistency.test.ts asserts the two stay in step -- they drifted apart
 * for 9 tags before that test existed.
 */
export const THEME_TEMPLATES: Record<string, string[]> = {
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
  T14: ["AWS Well-Architected Framework 5つの柱", "災害復旧 (DR) パターン (RTO/RPO)", "ハイブリッドクラウド (Direct Connect / Site-to-Site VPN)", "Control Towerと Landing Zone", "マルチリージョン活活構成アーキテクチャ"],
};

function tagForSession(num: number): { domain: "D1" | "D2" | "D3" | "D4"; tag: string } {
  let rangeStart = 1;
  for (const band of DOMAIN_DISTRIBUTION) {
    if (num <= band.upTo) {
      return { domain: band.domain, tag: band.tagList[(num - rangeStart) % band.tagList.length] };
    }
    rangeStart = band.upTo + 1;
  }
  // Unreachable for 1..TOTAL_SESSIONS; keeps the return type honest.
  const last = DOMAIN_DISTRIBUTION[DOMAIN_DISTRIBUTION.length - 1];
  return { domain: last.domain, tag: last.tagList[0] };
}

/** Built once at module load; the catalog is a pure function of the session number. */
export const ALL_250_SESSIONS: SessionMeta[] = Array.from({ length: TOTAL_SESSIONS }, (_, i) => {
  const num = i + 1;
  const id = `S${num.toString().padStart(3, "0")}`;
  const week = Math.min(Math.ceil(num / 21), 12); // 12 weeks, ~21 sessions each
  const { domain, tag } = tagForSession(num);

  const templates = THEME_TEMPLATES[tag] || ["AWSアーキテクチャ基礎設計"];
  const theme = templates[(num - 1) % templates.length];

  return {
    id,
    week,
    domain,
    tag,
    theme,
    summary: `15分で「${theme}」の図解理解・シナリオ問題即答・SAA罠ポイントをマスター`,
    recommendedTimeSec: 900,
  };
});

const SESSION_BY_ID = new Map(ALL_250_SESSIONS.map((s) => [s.id, s]));

/** Look up a session by id (S001 form). Returns undefined for unknown ids. */
export function getSession(id: string): SessionMeta | undefined {
  return SESSION_BY_ID.get(id);
}
