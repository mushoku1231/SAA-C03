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
  stats: {
    attempts: number;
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
  similarityScore?: number;
  createdAt: string;
  updatedAt: string;
}

export interface TagDefinition {
  id: string;
  name: string;
  description: string;
}

export const SAA_TAGS: TagDefinition[] = [
  { id: "T01", name: "EC2/ASG/ELB", description: "コンピューティング基盤 & 負荷分散" },
  { id: "T02", name: "S3系 (EFS/FSx含む)", description: "ストレージ & ライフサイクル" },
  { id: "T03", name: "VPC基礎", description: "Subnet/SG/NACL/Endpoints" },
  { id: "T04", name: "VPC応用", description: "Peering/TGW/VPN/DX" },
  { id: "T05", name: "Route53 / CDN", description: "DNS/CloudFront/Global Accelerator" },
  { id: "T06", name: "IAM/KMS/認証", description: "SCP/Cognito/WAF/GuardDuty" },
  { id: "T07", name: "DB (RDS/Aurora/DynamoDB)", description: "リレーショナル & NoSQL DB" },
  { id: "T08", name: "サーバーレス", description: "Lambda/API Gateway/Step Functions" },
  { id: "T09", name: "コンテナ", description: "ECS/EKS/Fargate/App Runner" },
  { id: "T10", name: "モニタリング", description: "CloudWatch/CloudTrail/Config" },
  { id: "T11", name: "災害対策 / DR", description: "Multi-Region / Pilot Light" },
  { id: "T12", name: "コスト最適化", description: "Savings Plans / Spot / Budgets" },
  { id: "T13", name: "ハイブリッド / 移行", description: "DMS/DataSync/Snowball" },
  { id: "T14", name: "Well-Architected", description: "5つの柱 & 総合判断" }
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
