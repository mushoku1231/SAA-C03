export type ManageTab = "explorer" | "generate" | "solve" | "dedup" | "analytics" | "curriculum";

export interface KnowledgeItem {
  id: string;
  uid: string;
  type?: "problem" | "guide";
  question: string;
  choices: string[];
  correctAnswer: number;
  explanation: string;
  trapNote?: string;
  domain: "D1" | "D2" | "D3" | "D4";
  tags: string[];
  difficulty: number;
  sourceSession: string;
  requiredService?: string;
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
  similarityScore?: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionDraftDoc {
  id: string;
  uid: string;
  status: "drafting" | "choices" | "done" | "blocked" | "error";
  progressPercent: number;
  scenarioFacts?: string;
  problem?: {
    question: string;
    choices: string[];
    correctAnswer: number;
    explanation: string;
    trapNote?: string;
    domain: string;
    tags: string[];
    difficulty: number;
    sourceSession: string;
    requiredService?: string;
  };
  embedding?: number[];
  error?: string;
  createdAt: any;
  updatedAt?: any;
}
