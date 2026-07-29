export type ManageTab = "explorer" | "generate" | "solve" | "dedup" | "analytics" | "curriculum";

export interface KnowledgeItem {
  id: string;
  uid: string;
  type?: "problem" | "guide";
  question: string;
  choices: string[];
  correctAnswer: number;
  explanation: string;
  trapNote: string;
  domain: "D1" | "D2" | "D3" | "D4";
  tags: string[];
  difficulty: number;
  sourceSession: string;
  embedding: number[];
  /** Which generator produced `embedding` (absent on older documents). */
  embeddingKind?: string;
  stats: {
    attempts: number;
    /**
     * Raw numerators kept by the server so repeated attempts do not accumulate
     * rounding error. `correctRate` / `avgTimeSec` are derived from these and
     * are what the UI displays. Optional: documents written before this was
     * introduced only carry the derived values.
     */
    correctCount?: number;
    totalTimeSec?: number;
    correctRate: number;
    avgTimeSec: number;
    lastAsked: string;
    confidenceHistory: ("◎" | "○" | "△")[];
  };
  quality: {
    version: number;
    upvotes: number;
    downvotes: number;
    autoScore: number;
  };
  history?: Array<{
    version: number;
    explanation: string;
    trapNote: string;
    archivedAt: string;
  }>;
  guide?: SessionGuide;
  /**
   * null when the item cannot be compared against the query -- it was embedded
   * with a different generator, so a score would be meaningless. Distinct from
   * a genuine 0.
   */
  similarityScore?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TagDefinition {
  id: string;
  name: string;
  description: string;
}

/**
 * Display labels for the T01-T14 tags.
 *
 * These are labels only -- filtering is done on `SessionMeta.tag`, so the label
 * must describe whatever `THEME_TEMPLATES` in `src/data/curriculumData.ts`
 * actually assigns to that tag. That file (and the matching `themes` table in
 * `server.ts`) is the source of truth; keep this list in step with it.
 *
 * T04-T11 and T13 previously described a completely different taxonomy here
 * than the one the sessions were generated from -- e.g. "T05: Route53 / CDN"
 * while every T05 session is RDS/DynamoDB -- so filtering by tag returned
 * sessions unrelated to the label the user picked.
 */
export const SAA_TAGS: TagDefinition[] = [
  { id: "T01", name: "EC2 / EBS / Auto Scaling", description: "インスタンス選定・EBS・ASG・AMI・EFS" },
  { id: "T02", name: "S3", description: "アクセス制御・ストレージクラス・ライフサイクル・レプリケーション" },
  { id: "T03", name: "VPC基礎", description: "Subnet/CIDR・IGW/NAT・SG・NACL・VPC Endpoint" },
  { id: "T04", name: "IAM / Organizations", description: "ポリシー評価論理・SCP・ロール・クロスアカウント" },
  { id: "T05", name: "DB (RDS/Aurora/DynamoDB)", description: "Multi-AZ・リードレプリカ・DynamoDB・ElastiCache" },
  { id: "T06", name: "CDN / DNS", description: "CloudFront・Route 53・Global Accelerator・API Gateway" },
  { id: "T07", name: "サーバーレス / コンテナ", description: "Lambda・ECS Fargate・Step Functions・SQS" },
  { id: "T08", name: "メッセージング / ストリーミング", description: "Kinesis・SNS・EventBridge・MSK・Glue" },
  { id: "T09", name: "分析 / データ基盤", description: "Athena・Redshift・OpenSearch・EMR・QuickSight" },
  { id: "T10", name: "セキュリティ / 暗号化", description: "KMS・Secrets Manager・WAF・Shield・GuardDuty" },
  { id: "T11", name: "監査 / 運用監視", description: "CloudTrail・CloudWatch・Config・Systems Manager" },
  { id: "T12", name: "コスト最適化", description: "Cost Explorer・Savings Plans・RI・Storage Gateway・Glacier" },
  { id: "T13", name: "IaC / デプロイ", description: "CloudFormation・CDK・Service Catalog・Elastic Beanstalk" },
  { id: "T14", name: "Well-Architected / DR / ハイブリッド", description: "5つの柱・RTO/RPO・Direct Connect/VPN・Control Tower" }
];

export interface UserProgress {
  sessionId: string;
  uid: string;
  status: "done" | "△" | "incomplete";
  confidence: "◎" | "○" | "△";
  timeSpentSec: number;
  lastPhase: string;
  attempts: number;
  notes?: string;
  next_review: string;
  updatedAt: string;
  createdAt: string;
}

export interface StudyLog {
  id: string;
  uid: string;
  sessionId: string;
  status: string;
  confidence: string;
  timeSpentSec: number;
  phase: string;
  timestamp: string;
}

export interface SessionQueueItem {
  sessionId: string;
  type: "new" | "review";
  theme: string;
  domain: string;
  tag: string;
  interval: string;
  confidence?: string;
  isDone?: boolean;
  status?: string;
}

export interface SessionGuide {
  sessionId: string;
  theme: string;
  summary30Sec: string;
  mnemonicTips: string;
  visualConceptHtml: string;
  comparisonTable: Array<{
    feature: string;
    itemA: string;
    itemB: string;
    judgment: string;
  }>;
  trapNote: string;
  keyCheckpoints: string[];
}

export interface DailyQueueData {
  targetPace?: "standard" | "light" | "heavy";
  queueDate?: string;
  planInfo?: {
    newTargetPerDay: number;
    reviewTargetPerDay: number;
    totalDaysNeeded: number;
    completedNewCount?: number;
    totalNewCount?: number;
    completedReviewCount?: number;
    totalReviewCount?: number;
  };
  queue: SessionQueueItem[];
  streakCount: number;
  heatMapData: Array<{ date: string; count: number }>;
  generatedAt: string;
}

export const DOMAIN_INFO = {
  D1: { label: "D1 安全なアーキテクチャ", weight: "30%", color: "bg-blue-600 text-white", border: "border-blue-200", lightBg: "bg-blue-50 text-blue-700" },
  D2: { label: "D2 回復力のあるアーキテクチャ", weight: "26%", color: "bg-emerald-600 text-white", border: "border-emerald-200", lightBg: "bg-emerald-50 text-emerald-700" },
  D3: { label: "D3 高性能アーキテクチャ", weight: "24%", color: "bg-amber-600 text-white", border: "border-amber-200", lightBg: "bg-amber-50 text-amber-700" },
  D4: { label: "D4 コスト最適化", weight: "20%", color: "bg-purple-600 text-white", border: "border-purple-200", lightBg: "bg-purple-50 text-purple-700" }
};
