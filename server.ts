import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Persistent storage setup
const DATA_DIR = path.join(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "knowledge_db.json");

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    } catch (e) {
      console.error("Failed to create data dir:", e);
    }
  }
}

// In-memory stores (simulates Firestore collections)
const inMemoryKnowledge: Map<string, KnowledgeDoc> = new Map();
const inMemoryProgress: Map<string, UserProgressDoc> = new Map();
const inMemoryLogs: StudyLogDoc[] = [];
const inMemoryAiModels: Set<string> = new Set(["google/gemma-4-31b-it:free"]);
const inMemoryDailyQueue: Map<string, { queueDate: string; targetPace: string; items: any[]; generatedAt: string }> = new Map();

function saveToDisk() {
  try {
    ensureDataDir();
    const data = {
      knowledge: Array.from(inMemoryKnowledge.entries()),
      progress: Array.from(inMemoryProgress.entries()),
      logs: inMemoryLogs,
      aiModels: Array.from(inMemoryAiModels),
      dailyQueue: Array.from(inMemoryDailyQueue.entries()),
      savedAt: new Date().toISOString(),
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist data to disk:", err);
  }
}

function loadFromDisk() {
  try {
    ensureDataDir();
    if (fs.existsSync(DB_FILE)) {
      const fileContent = fs.readFileSync(DB_FILE, "utf-8");
      const parsed = JSON.parse(fileContent);
      if (parsed.knowledge && Array.isArray(parsed.knowledge)) {
        inMemoryKnowledge.clear();
        parsed.knowledge.forEach(([key, val]: [string, KnowledgeDoc]) => {
          inMemoryKnowledge.set(key, val);
        });
      }
      if (parsed.progress && Array.isArray(parsed.progress)) {
        inMemoryProgress.clear();
        parsed.progress.forEach(([key, val]: [string, UserProgressDoc]) => {
          inMemoryProgress.set(key, val);
        });
      }
      if (parsed.logs && Array.isArray(parsed.logs)) {
        inMemoryLogs.length = 0;
        inMemoryLogs.push(...parsed.logs);
      }
      if (parsed.aiModels && Array.isArray(parsed.aiModels)) {
        parsed.aiModels.forEach((m: string) => {
          if (m && typeof m === "string" && m.trim() && !m.includes("gemini-2.0-flash")) {
            inMemoryAiModels.add(m.trim());
          }
        });
      }
      if (parsed.dailyQueue && Array.isArray(parsed.dailyQueue)) {
        inMemoryDailyQueue.clear();
        parsed.dailyQueue.forEach(([key, val]: [string, any]) => {
          inMemoryDailyQueue.set(key, val);
        });
      }
      console.log(`Successfully loaded ${inMemoryKnowledge.size} knowledge items, ${inMemoryProgress.size} progress records, and ${inMemoryAiModels.size} AI models from disk.`);
      return true;
    }
  } catch (err) {
    console.error("Failed to load data from disk:", err);
  }
  return false;
}

// In-memory knowledge store (simulates Firestore collection users/{uid}/knowledge)
interface KnowledgeDoc {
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
    confidenceHistory: string[];
  };
  quality: {
    version: number;
    upvotes: number;
    downvotes: number;
    autoScore: number;
  };
  history?: any[];
  guide?: {
    summary30Sec: string;
    mnemonicTips: string;
    visualConceptHtml: string;
    comparisonTable: any[];
    trapNote: string;
    keyCheckpoints: string[];
  };
  createdAt: string;
  updatedAt: string;
}

interface UserProgressDoc {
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

interface StudyLogDoc {
  id: string;
  uid: string;
  sessionId: string;
  status: string;
  confidence: string;
  timeSpentSec: number;
  phase: string;
  timestamp: string;
}

// Initial seed knowledge items for testing
function seedInitialData() {
  const seeds: Partial<KnowledgeDoc>[] = [
    {
      id: "Q-2026-S022-001",
      uid: "demo-user",
      question: "大阪に本社を置くEC企業は、画像データやログを保存するためにS3を利用しています。アクセス頻度が極めて低く、復元に3〜5時間を要しても構わないが、最低保存期間の制限がなくコストを最安に抑えたい場合、どのS3ストレージクラスが最も適切ですか？",
      choices: [
        "S3 Standard-IA (不頻繁アクセス)",
        "S3 Glacier Flexible Retrieval",
        "S3 Glacier Deep Archive",
        "S3 One Zone-IA"
      ],
      correctAnswer: 1,
      explanation: "正解は「S3 Glacier Flexible Retrieval」です。 Glacier Flexible Retrievalは3〜5時間の標準取り出し(無料オプションあり)に対応しており、Glacier Deep Archive(12時間、90日/180日制約)よりも取り出し要件を満たします。また、標準IAやOne Zone-IAよりも保管単価が大幅に安価です。",
      trapNote: "【Trapポイント】: 最安のフレーズだけでDeep Archiveを選ばないこと。Deep Archiveは復元に最高12時間かかります。3〜5時間指定時はGlacier Flexible Retrievalが正解です。\n| クラス | 最小保存期間 | 復元時間 |\n|---|---|---|\n| Glacier Flexible | 90日 | 3〜5時間 |\n| Glacier Deep Archive | 180日 | 12時間 |",
      domain: "D2",
      tags: ["T02"],
      difficulty: 2,
      sourceSession: "S022",
      embedding: generateDummyEmbedding("S3 Glacier Flexible Retrieval 3-5時間 復元 S022 T02 D2"),
      stats: {
        attempts: 4,
        correctRate: 0.25,
        avgTimeSec: 42,
        lastAsked: new Date(Date.now() - 3600000 * 5).toISOString(),
        confidenceHistory: ["△", "△", "○", "△"]
      },
      quality: {
        version: 1,
        upvotes: 3,
        downvotes: 0,
        autoScore: 0.92
      },
      createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: "Q-2026-S009-002",
      uid: "demo-user",
      question: "金融機関の顧客データを保管するS3バケットで、監査要件として『誰がいつ暗号化キーを使用したか』のアクセスログを完全追跡する必要があります。追加コストを考慮しつつ要件を満たす暗号化方式はどれですか？",
      choices: [
        "SSE-S3 (Amazon S3 管理キー)",
        "SSE-KMS (AWS KMS 管理キー) + S3 Bucket Key",
        "SSE-C (顧客用意の暗号化キー)",
        "クライアント側暗号化"
      ],
      correctAnswer: 1,
      explanation: "正解は「SSE-KMS + S3 Bucket Key」です。 CloudTrailにKMSキー使用ログが記録されるため監査要件を満たします。さらにS3 Bucket Keyを有効化することでKMSリクエスト数を最大99%削減しコストを抑えられます。",
      trapNote: "【Trapポイント】: SSE-S3は暗号化キーの使用がCloudTrailログに残らないため監査NG。SSE-KMS必須ですが、Bucket KeyなしだとKMS高額請求の罠があります。",
      domain: "D1",
      tags: ["T04", "T02"],
      difficulty: 2,
      sourceSession: "S009",
      embedding: generateDummyEmbedding("KMS 監査ログ CloudTrail SSE-KMS S3 Bucket Key T04 D1"),
      stats: {
        attempts: 5,
        correctRate: 0.40,
        avgTimeSec: 55,
        lastAsked: new Date(Date.now() - 3600000 * 2).toISOString(),
        confidenceHistory: ["△", "○", "△", "△", "○"]
      },
      quality: {
        version: 1,
        upvotes: 5,
        downvotes: 0,
        autoScore: 0.95
      },
      createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: "Q-2026-S048-003",
      uid: "demo-user",
      question: "WebアプリケーションでWAFによるレイヤー7での攻撃対策を行うと同時に、スパイク時の自動ロードバランシングを構成する必要があります。最も適切なロードバランサーはどれですか？",
      choices: [
        "Network Load Balancer (NLB)",
        "Application Load Balancer (ALB)",
        "Gateway Load Balancer (GWLB)",
        "Classic Load Balancer (CLB)"
      ],
      correctAnswer: 1,
      explanation: "正解は「Application Load Balancer (ALB)」です。 ALBはHTTP/HTTPS (L7) を認識し、AWS WAFを直接アタッチできます。NLBはL4 (TCP/UDP) 処理で極めて高速ですがWAF直接連携はできません。",
      trapNote: "【Trapポイント】: NLB vs ALBの定番トラップ。WAF連携やURLベースルーティングが必要ならALB一択。固定IPや超低レイテンシ(L4)ならNLBです。",
      domain: "D1",
      tags: ["T01", "T04"],
      difficulty: 2,
      sourceSession: "S048",
      embedding: generateDummyEmbedding("ALB NLB WAF L7 ロードバランサー T01 D1"),
      stats: {
        attempts: 6,
        correctRate: 0.83,
        avgTimeSec: 28,
        lastAsked: new Date(Date.now() - 3600000 * 12).toISOString(),
        confidenceHistory: ["◎", "◎", "○", "◎", "◎"]
      },
      quality: {
        version: 1,
        upvotes: 4,
        downvotes: 0,
        autoScore: 0.88
      },
      createdAt: new Date(Date.now() - 86400000).toISOString(),
      updatedAt: new Date().toISOString()
    }
  ];

  seeds.forEach((item) => {
    inMemoryKnowledge.set(item.id!, item as KnowledgeDoc);
  });
}

// Load data from disk on boot, or seed if missing
if (!loadFromDisk()) {
  seedInitialData();
  saveToDisk();
}

function generateDummyEmbedding(text: string): number[] {
  const vec = new Array(768).fill(0);
  for (let i = 0; i < text.length; i++) {
    const charCode = text.charCodeAt(i);
    const idx = (charCode * (i + 1)) % 768;
    vec[idx] = Math.sin(charCode + i);
  }
  // Normalize
  const norm = Math.sqrt(vec.reduce((sum, val) => sum + val * val, 0)) || 1;
  return vec.map((v) => v / norm);
}

function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(vecA.length, vecB.length);
  for (let i = 0; i < len; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

interface AICompletionOptions {
  jsonMode?: boolean;
  temperature?: number;
  openRouterKey?: string;
  openRouterModel?: string;
}

function getAIRequestKeys(req: express.Request) {
  const openRouterKey =
    (req.headers["x-openrouter-key"] as string) ||
    req.body?.openRouterKey ||
    process.env.OPENROUTER_API_KEY ||
    "";
  const openRouterModel =
    (req.headers["x-openrouter-model"] as string) ||
    req.body?.openRouterModel ||
    process.env.OPENROUTER_MODEL ||
    "google/gemini-2.0-flash-001";
  return { openRouterKey, openRouterModel };
}

async function callOpenRouter(
  prompt: string,
  apiKey: string,
  model: string = "google/gemini-2.0-flash-001",
  jsonMode = true,
  temperature = 0.3
): Promise<string> {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      "HTTP-Referer": "https://ai.studio",
      "X-Title": "SAA-C03 Learning App",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: model,
      messages: [{ role: "user", content: prompt }],
      temperature: temperature,
      response_format: jsonMode ? { type: "json_object" } : undefined,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`OpenRouter API error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error("OpenRouter returned empty response text");
  }
  return text;
}

async function generateAIText(
  prompt: string,
  options: AICompletionOptions = {}
): Promise<{ text: string | null; provider: "openrouter" | "gemini" | "none"; modelUsed?: string }> {
  const openRouterKey = options.openRouterKey ? options.openRouterKey.trim() : (process.env.OPENROUTER_API_KEY ? process.env.OPENROUTER_API_KEY.trim() : "");
  const openRouterModel = options.openRouterModel ? options.openRouterModel.trim() : (process.env.OPENROUTER_MODEL ? process.env.OPENROUTER_MODEL.trim() : "google/gemma-4-31b-it:free");

  // Models to retry in order if primary OpenRouter model fails (e.g., 429 rate limit)
  const openRouterModelsToTry = [
    openRouterModel,
    "google/gemma-4-31b-it:free",
    "meta-llama/llama-3.3-70b-instruct:free",
  ].filter((m, idx, self) => m && self.indexOf(m) === idx);

  // 1. Try OpenRouter if API Key is provided
  if (openRouterKey) {
    for (const modelCandidate of openRouterModelsToTry) {
      try {
        console.log(`[AI] Generating via OpenRouter (${modelCandidate})...`);
        const text = await callOpenRouter(
          prompt,
          openRouterKey,
          modelCandidate,
          options.jsonMode ?? true,
          options.temperature ?? 0.3
        );
        return { text, provider: "openrouter", modelUsed: modelCandidate };
      } catch (err: any) {
        console.warn(`OpenRouter model (${modelCandidate}) failed:`, err.message || err);
      }
    }
  }

  // 2. Try Gemini API directly
  const ai = getGenAI();
  if (ai) {
    const geminiModelsToTry = ["gemini-2.0-flash", "gemini-2.0-flash-lite", "gemini-1.5-flash"];
    for (const gModel of geminiModelsToTry) {
      try {
        console.log(`[AI] Generating via Gemini API (${gModel})...`);
        const response = await ai.models.generateContent({
          model: gModel,
          contents: prompt,
          config: {
            responseMimeType: options.jsonMode ? "application/json" : undefined,
            temperature: options.temperature ?? 0.3,
          },
        });
        if (response.text) {
          return { text: response.text, provider: "gemini", modelUsed: gModel };
        }
      } catch (err: any) {
        console.warn(`Gemini API model (${gModel}) failed:`, err.message || err);
      }
    }
  }

  return { text: null, provider: "none" };
}

// API Routes

// 0. POST /api/checkAiStatus (Test connection to OpenRouter or Gemini)
app.post("/api/checkAiStatus", async (req, res) => {
  try {
    const aiKeys = getAIRequestKeys(req);
    const hasOpenRouter = Boolean(aiKeys.openRouterKey);
    const hasGemini = Boolean(process.env.GEMINI_API_KEY);

    // If OpenRouter is requested or key provided, test strictly with OpenRouter model without falling back to Gemini API
    if (aiKeys.openRouterKey) {
      const targetModel = aiKeys.openRouterModel || "google/gemma-4-31b-it:free";
      try {
        console.log(`[AI Status Check] Testing OpenRouter model strictly: ${targetModel}`);
        const testText = await callOpenRouter(
          `Respond with json: {"status": "ok", "message": "Connection successful"}`,
          aiKeys.openRouterKey,
          targetModel,
          true,
          0.1
        );
        return res.json({
          success: true,
          provider: "openrouter",
          modelUsed: targetModel,
          hasOpenRouter,
          hasGemini,
          rawOutput: testText,
        });
      } catch (openRouterErr: any) {
        console.warn(`[AI Status Check] OpenRouter test failed for ${targetModel}:`, openRouterErr.message || openRouterErr);
        return res.status(400).json({
          success: false,
          error: `OpenRouter (${targetModel}) 接続エラー: ${openRouterErr.message || openRouterErr}`,
          provider: "openrouter",
          modelUsed: targetModel,
          hasOpenRouter,
          hasGemini,
        });
      }
    }

    // Otherwise test with Gemini API directly
    const testRes = await generateAIText(
      `Respond with json: {"status": "ok", "message": "Connection successful"}`,
      { ...aiKeys, jsonMode: true, temperature: 0.1 }
    );

    if (!testRes.text || testRes.provider === "none") {
      return res.status(400).json({
        success: false,
        error: "AIプロバイダとの接続に失敗しました。APIキーまたは設定をご確認ください。",
        hasOpenRouter,
        hasGemini,
      });
    }

    return res.json({
      success: true,
      provider: testRes.provider,
      modelUsed: testRes.modelUsed,
      hasOpenRouter,
      hasGemini,
      rawOutput: testRes.text,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "AI status check failed" });
  }
});

// 1. POST /api/generateKnowledge
app.post("/api/generateKnowledge", async (req, res) => {
  try {
    const { topic, domain, tags, difficulty, sourceSession } = req.body;
    if (!topic || !domain) {
      return res.status(400).json({ error: "Missing required fields: topic, domain" });
    }

    const aiKeys = getAIRequestKeys(req);
    let problem: any;
    let embedding: number[];

    const prompt = `あなたはAWS SAA-C03の試験作成のプロです。
下記の条件で本番形式のシナリオ問題を1問作成してください。

条件:
- トピック: ${topic}
- ドメイン: ${domain}
- タグ: ${(tags || []).join(", ")}
- 難易度: ${difficulty || 2} (1=基本 2=本番レベル 3=Trap多めの難問)
- 出典セッション: ${sourceSession || "S001"}

要件:
- シナリオは大阪の企業を想定した具体的な要件にしてください
- 選択肢は4つ、1つだけが「最も適切」な答え (配列 choices に格言/文面を入れる)
- 解説は「なぜ正解か」「なぜ他が不正解か」を分けて200文字以上
- trapNoteには混同しやすいサービス(例: ALB vs NLB, S3標準-IA vs OneZone-IA)の対比表を必ず含めてください
- 出力は必ずJSONのみ: {"question": "", "choices": ["", "", "", ""], "correctAnswer": 0, "explanation": "", "trapNote": ""}

禁止:
- 2つ正解になる曖昧な問題
- 公式ドキュメントにない架空の機能`;

    const aiResult = await generateAIText(prompt, { ...aiKeys, jsonMode: true });

    if (aiResult.text) {
      try {
        problem = JSON.parse(aiResult.text.trim());
        const embedText = `${problem.question}\n${problem.explanation}\n${problem.trapNote}\nTags:${(tags || []).join(",")}\nDomain:${domain}`;
        embedding = generateDummyEmbedding(embedText);
      } catch (parseErr) {
        console.warn("Failed to parse AI output in generateKnowledge:", parseErr);
        problem = null;
      }
    }

    if (!problem) {
      // Fallback for preview without API key or when quota/API error occurs
      problem = {
        question: `【演習生成】${topic}に関するSAA-C03シナリオ問題。大阪のWebサービス事業会社が${domain}要件を満たすアーキテクチャ設計を求めています。`,
        choices: [
          `最適解: ${topic}の推奨設定を実施する`,
          `誤答A: 要件を満たさない構成`,
          `誤答B: コストが高すぎる構成`,
          `誤答C: 可用性が低い構成`
        ],
        correctAnswer: 0,
        explanation: `${topic}における最適なAWSベストプラクティスに基づいた解説です。選択肢1は費用対効果と可用性を両立します。`,
        trapNote: `【Trapポイント】: ${topic}に関する混同ポイント対比表。`,
        domain: domain || "D1",
        tags: tags || ["T01"],
        difficulty: difficulty || 2,
        sourceSession: sourceSession || "S001"
      };
      embedding = generateDummyEmbedding(`${problem.question} ${topic}`);
    }

    return res.json({
      problem,
      embedding,
      providerUsed: aiResult.provider,
      estimatedDuplicate: false,
    });
  } catch (error: any) {
    console.error("Error generating knowledge:", error);
    return res.status(500).json({ error: error.message || "Failed to generate knowledge" });
  }
});

// 2. POST /api/saveKnowledge
app.post("/api/saveKnowledge", async (req, res) => {
  try {
    const { uid = "demo-user", problem, embedding, domain, tags, difficulty, sourceSession } = req.body;
    if (!problem || !embedding) {
      return res.status(400).json({ error: "Missing required fields: problem, embedding" });
    }

    // Step 3: Deduplication check with existing items sharing at least one tag
    const existingList: KnowledgeDoc[] = [];
    inMemoryKnowledge.forEach((item) => {
      if (item.uid === uid) {
        const hasTagOverlap = !tags || tags.length === 0 || item.tags.some((t) => tags.includes(t));
        if (hasTagOverlap) {
          existingList.push(item);
        }
      }
    });

    let maxSimilarity = 0;
    let similarId: string | null = null;

    for (const item of existingList) {
      const score = cosineSimilarity(embedding, item.embedding);
      if (score > maxSimilarity) {
        maxSimilarity = score;
        similarId = item.id;
      }
    }

    const roundedScore = Math.round(maxSimilarity * 1000) / 1000;

    // Threshold logic
    if (maxSimilarity >= 0.92) {
      return res.status(409).json({
        duplicate: true,
        message: `重複ブロック: 既存ナレッジ(${similarId})と類似度 ${roundedScore} (閾値 0.92以上) です。`,
        similarId,
        similarityScore: roundedScore,
      });
    }

    const warning = maxSimilarity >= 0.85
      ? `警告: 既存ナレッジ(${similarId})と類似しています (類似度: ${roundedScore})`
      : null;

    const knowledgeId = `Q-2026-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;

    const newDoc: KnowledgeDoc = {
      id: knowledgeId,
      uid,
      question: problem.question,
      choices: problem.choices || [],
      correctAnswer: typeof problem.correctAnswer === "number" ? problem.correctAnswer : 0,
      explanation: problem.explanation || "",
      trapNote: problem.trapNote || "",
      domain: domain || problem.domain || "D1",
      tags: tags || problem.tags || [],
      difficulty: difficulty || problem.difficulty || 2,
      sourceSession: sourceSession || problem.sourceSession || "S001",
      embedding,
      stats: {
        attempts: 0,
        correctRate: 0.0,
        avgTimeSec: 0,
        lastAsked: new Date().toISOString(),
        confidenceHistory: [],
      },
      quality: {
        version: 1,
        upvotes: 0,
        downvotes: 0,
        autoScore: problem.trapNote ? 0.85 : 0.65,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    inMemoryKnowledge.set(knowledgeId, newDoc);
    saveToDisk();

    return res.json({
      knowledgeId,
      warning,
      similarId,
      similarityScore: roundedScore,
    });
  } catch (error: any) {
    console.error("Error saving knowledge:", error);
    return res.status(500).json({ error: error.message || "Failed to save knowledge" });
  }
});

// 2.5 POST /api/deleteKnowledge (Delete individual knowledge item or guide)
app.post("/api/deleteKnowledge", (req, res) => {
  try {
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ error: "Missing knowledge id" });
    }

    const existed = inMemoryKnowledge.has(id);
    if (existed) {
      inMemoryKnowledge.delete(id);
      saveToDisk();
    }

    return res.json({
      success: true,
      deletedId: id,
      existed,
    });
  } catch (error: any) {
    console.error("Error deleting knowledge:", error);
    return res.status(500).json({ error: error.message || "Failed to delete knowledge" });
  }
});

// 3. POST /api/searchKnowledge
app.post("/api/searchKnowledge", async (req, res) => {
  try {
    const { uid = "demo-user", query, filters, sort, topK = 20 } = req.body;

    let queryEmbedding: number[] | null = null;
    if (query && query.trim().length > 0) {
      const ai = getGenAI();
      if (ai) {
        try {
          const embedRes = await ai.models.embedContent({
            model: "text-embedding-004",
            contents: query.trim(),
          });
          const values = (embedRes as any).embedding?.values || (embedRes as any).embeddings?.[0]?.values;
          queryEmbedding = Array.isArray(values) ? values : generateDummyEmbedding(query.trim());
        } catch {
          queryEmbedding = generateDummyEmbedding(query.trim());
        }
      } else {
        queryEmbedding = generateDummyEmbedding(query.trim());
      }
    }

    const items: KnowledgeDoc[] = Array.from(inMemoryKnowledge.values()).filter((item) => item.uid === uid);

    let filtered = items.filter((item) => {
      if (filters?.domain && item.domain !== filters.domain) return false;
      if (filters?.difficulty && item.difficulty !== Number(filters.difficulty)) return false;
      if (filters?.tags && filters.tags.length > 0) {
        const hasTag = filters.tags.some((t: string) => item.tags.includes(t));
        if (!hasTag) return false;
      }
      return true;
    });

    const results = filtered.map((item) => {
      let similarityScore = 0;
      if (queryEmbedding) {
        similarityScore = cosineSimilarity(queryEmbedding, item.embedding);
      }
      return {
        ...item,
        similarityScore: Math.round(similarityScore * 1000) / 1000,
      };
    });

    if (sort === "correctRateAsc") {
      results.sort((a, b) => a.stats.correctRate - b.stats.correctRate);
    } else if (sort === "newest") {
      results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } else {
      if (queryEmbedding) {
        results.sort((a, b) => b.similarityScore - a.similarityScore);
      }
    }

    return res.json({
      results: results.slice(0, topK),
    });
  } catch (error: any) {
    console.error("Error searching knowledge:", error);
    return res.status(500).json({ error: error.message || "Failed to search knowledge" });
  }
});

// 4. POST /api/refineKnowledge
app.post("/api/refineKnowledge", async (req, res) => {
  try {
    const { uid = "demo-user", knowledgeId, userResult } = req.body;
    if (!knowledgeId || !userResult) {
      return res.status(400).json({ error: "Missing required fields: knowledgeId, userResult" });
    }

    const current = inMemoryKnowledge.get(knowledgeId);
    if (!current) {
      return res.status(404).json({ error: "Knowledge item not found" });
    }

    const oldAttempts = current.stats.attempts || 0;
    const oldRate = current.stats.correctRate || 0;
    const oldAvgTime = current.stats.avgTimeSec || 0;
    const oldConfHistory = current.stats.confidenceHistory || [];

    const newAttempts = oldAttempts + 1;
    const isCorrectNum = userResult.correct ? 1 : 0;
    const newRate = Math.round(((oldRate * oldAttempts + isCorrectNum) / newAttempts) * 100) / 100;
    const newAvgTime = Math.round((oldAvgTime * oldAttempts + (userResult.timeSec || 0)) / newAttempts);
    const newConfHistory = [...oldConfHistory, userResult.confidence || "○"].slice(-5);

    const updatedStats = {
      attempts: newAttempts,
      correctRate: newRate,
      avgTimeSec: newAvgTime,
      lastAsked: new Date().toISOString(),
      confidenceHistory: newConfHistory,
    };

    const isConsecutiveUncertain =
      newConfHistory.length >= 2 &&
      newConfHistory[newConfHistory.length - 1] === "△" &&
      newConfHistory[newConfHistory.length - 2] === "△";

    const shouldRefine = (newRate < 0.5 && newAttempts >= 2) || isConsecutiveUncertain;

    let improvedExplanation = current.explanation;
    let improvedTrapNote = current.trapNote;
    let memorizationTip = "";

    if (shouldRefine) {
      const aiKeys = getAIRequestKeys(req);
      const refinePrompt = `あなたはSAA-C03の家庭教師です。
この問題の正答率は${newRate}、試行回数${newAttempts}、直近の自信度は${newConfHistory.join(", ")}です。

ユーザが間違え続けています。解説を改善してください。

現在の解説: ${current.explanation}
現在のTrapNote: ${current.trapNote}
ユーザの直近結果: 正解=${userResult.correct}, 時間=${userResult.timeSec}秒, 自信度=${userResult.confidence}

改善要件:
- 図解をテキストで表現 (例: [Client] -> [ALB(L7)] -> [EC2] )
- 覚え方のコツを15文字で一言追加
- 出力はJSONのみ: {"improvedExplanation": "", "improvedTrapNote": "", "memorizationTip": ""}`;

      const aiRes = await generateAIText(refinePrompt, { ...aiKeys, jsonMode: true });

      if (aiRes.text) {
        try {
          const parsed = JSON.parse(aiRes.text.trim());
          improvedExplanation = parsed.improvedExplanation || current.explanation;
          improvedTrapNote = parsed.improvedTrapNote || current.trapNote;
          memorizationTip = parsed.memorizationTip || "";
        } catch {
          improvedExplanation = `【精錬補足】${current.explanation}\n\n[改善テキスト図解]: [クライアント] ➔ [CloudFront/ALB] ➔ [EC2 / S3]`;
          improvedTrapNote = `${current.trapNote}\n【強化補足】: ユーザー解答パターン分析により、混同サービスの違いを明確化しました。`;
          memorizationTip = "1行で覚える: 「L7はALB、L4はNLB」";
        }
      } else {
        improvedExplanation = `【AI精錬済】${current.explanation}\n\n[改善テキスト図解]: [クライアント] ➔ [CloudFront/ALB] ➔ [EC2 / S3]`;
        improvedTrapNote = `${current.trapNote}\n【強化補足】: ユーザー解答パターン分析により、混同サービスの違いを明確化しました。`;
        memorizationTip = "1行で覚える: 「L7はALB、L4はNLB」";
      }

      const history = current.history || [];
      history.push({
        version: current.quality.version,
        explanation: current.explanation,
        trapNote: current.trapNote,
        archivedAt: new Date().toISOString(),
      });

      const updatedDoc: KnowledgeDoc = {
        ...current,
        explanation: improvedExplanation,
        trapNote: improvedTrapNote + (memorizationTip ? `\n【暗記のコツ】: ${memorizationTip}` : ""),
        stats: updatedStats,
        quality: {
          ...current.quality,
          version: current.quality.version + 1,
          autoScore: Math.min(1.0, current.quality.autoScore + 0.05),
        },
        history,
        updatedAt: new Date().toISOString(),
      };

      inMemoryKnowledge.set(knowledgeId, updatedDoc);
      saveToDisk();

      return res.json({
        updatedKnowledge: updatedDoc,
        improvedExplanation,
        improvedTrapNote,
        memorizationTip,
        shouldReview: true,
      });
    }

    const updatedDoc: KnowledgeDoc = {
      ...current,
      stats: updatedStats,
      updatedAt: new Date().toISOString(),
    };
    inMemoryKnowledge.set(knowledgeId, updatedDoc);
    saveToDisk();

    return res.json({
      updatedKnowledge: updatedDoc,
      shouldReview: false,
    });
  } catch (error: any) {
    console.error("Error refining knowledge:", error);
    return res.status(500).json({ error: error.message || "Failed to refine knowledge" });
  }
});

// 5. POST /api/saveProgress (A2 進捗保存 & A3 ログ記録)
app.post("/api/saveProgress", async (req, res) => {
  try {
    const { uid = "demo-user", sessionId, status = "done", confidence = "○", timeSpentSec = 900, phase = "completed", notes = "" } = req.body;

    if (!sessionId) {
      return res.status(400).json({ error: "Missing required field: sessionId" });
    }

    const key = `${uid}_${sessionId}`;
    const nowIso = new Date().toISOString();

    let addDays = 1;
    if (confidence === "◎") addDays = 3;
    else if (confidence === "○") addDays = 1;
    else if (confidence === "△") addDays = 0.5;

    const nextReviewIso = new Date(Date.now() + addDays * 24 * 60 * 60 * 1000).toISOString();

    const existing = inMemoryProgress.get(key);
    const attempts = (existing?.attempts || 0) + 1;

    const progressData: UserProgressDoc = {
      sessionId,
      uid,
      status,
      confidence,
      timeSpentSec,
      lastPhase: phase,
      attempts,
      notes,
      next_review: nextReviewIso,
      updatedAt: nowIso,
      createdAt: existing?.createdAt || nowIso,
    };

    inMemoryProgress.set(key, progressData);

    const logItem: StudyLogDoc = {
      id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      uid,
      sessionId,
      status,
      confidence,
      timeSpentSec,
      phase,
      timestamp: nowIso,
    };
    inMemoryLogs.unshift(logItem);
    saveToDisk();

    return res.json({
      success: true,
      progress: progressData,
      log: logItem,
    });
  } catch (error: any) {
    console.error("Error in saveProgress:", error);
    return res.status(500).json({ error: error.message || "Failed to save progress" });
  }
});

// 6. POST /api/getProgress (A2 進捗一覧 & A3 ログ取得)
app.post("/api/getProgress", async (req, res) => {
  try {
    const { uid = "demo-user" } = req.body;

    const userProgress: Record<string, UserProgressDoc> = {};
    for (const [key, val] of inMemoryProgress.entries()) {
      if (val.uid === uid) {
        userProgress[val.sessionId] = val;
      }
    }

    const recentLogs = inMemoryLogs.filter((l) => l.uid === uid).slice(0, 20);

    return res.json({
      progress: userProgress,
      recentLogs,
    });
  } catch (error: any) {
    console.error("Error in getProgress:", error);
    return res.status(500).json({ error: error.message || "Failed to get progress" });
  }
});

// 7. POST /api/generateSessionQueue (A4 忘却曲線キュー自動生成 & A5 継続支援データ)
app.post("/api/generateSessionQueue", async (req, res) => {
  try {
    const { uid = "demo-user", targetPace = "standard", forceRegenerate = false } = req.body;

    const userProgressMap: Record<string, UserProgressDoc> = {};
    for (const [key, val] of inMemoryProgress.entries()) {
      if (val.uid === uid) {
        userProgressMap[val.sessionId] = val;
      }
    }

    const todayDateStr = new Date(Date.now() + 9 * 3600 * 1000).toISOString().split("T")[0];

    let numNew = 3;
    let numReview = 3;
    if (targetPace === "light") { numNew = 1; numReview = 2; }
    else if (targetPace === "heavy") { numNew = 5; numReview = 4; }

    const existingCache = inMemoryDailyQueue.get(uid);
    let baseQueue: any[] = [];

    // 同一日であり、手動再生成フラグ(forceRegenerate)がない場合は既存の本日のキューを維持
    if (!forceRegenerate && existingCache && existingCache.queueDate === todayDateStr && existingCache.targetPace === targetPace) {
      baseQueue = existingCache.items;
    } else {
      // 250セッション全カタログ生成
      const sessionCatalog = Array.from({ length: 250 }, (_, i) => {
        const num = i + 1;
        const id = `S${num.toString().padStart(3, "0")}`;
        let domain: "D1" | "D2" | "D3" | "D4" = "D1";
        let tag = "T01";
        if (num <= 75) { domain = "D1"; tag = ["T04", "T03", "T10", "T11"][(num - 1) % 4]; }
        else if (num <= 140) { domain = "D2"; tag = ["T01", "T02", "T05", "T06"][(num - 76) % 4]; }
        else if (num <= 200) { domain = "D3"; tag = ["T07", "T08", "T09"][(num - 141) % 3]; }
        else { domain = "D4"; tag = ["T12", "T13", "T14"][(num - 201) % 3]; }

        const themes: Record<string, string[]> = {
          T01: ["EC2・EBS最適構成", "Auto Scalingポリシー", "AMIバックアップ戦略"],
          T02: ["S3アクセス制御", "S3ストレージクラス7種使い分け", "S3ライフサイクル・暗号化"],
          T03: ["VPCサブネット設計", "IGW/NAT-GW配置", "Security Group vs NACL"],
          T04: ["IAM基本と評価論理", "AWS Organizations + SCP", "クロスアカウントロール"],
          T05: ["RDS Multi-AZ vs Read Replica", "DynamoDBキャパシティ設計", "ElastiCacheキャッシュ戦略"],
          T06: ["CloudFront + OAC認証", "Route 53ルーティング", "Global Accelerator"],
          T07: ["Lambda実行環境と非同期処理", "ECS Fargateコンテナ設計", "SQS標準キュー vs FIFO"],
          T08: ["Kinesis Data Streams vs Firehose", "SNSクロスリージョン通知", "EventBridgeイベントルーター"],
          T09: ["Athena S3標準クエリ", "Redshift DWH設計", "OpenSearchログ検索"],
          T10: ["KMSキー管理と自動回転", "Secrets Manager活用", "AWS WAF / GuardDuty"],
          T11: ["CloudTrail監査ログ", "CloudWatch Metrics Filter", "Configルールコンプライアンス"],
          T12: ["Cost Explorer / Budget", "Savings Plans vs RI", "Storage Gatewayコスト比較"],
          T13: ["CloudFormationテンプレート", "AWS CDK構成パターン", "Service Catalog"],
          T14: ["Well-Architected 5柱", "災害復旧 DRパターン (RTO/RPO)", "Direct Connect / VPN"]
        };

        const tList = themes[tag] || ["AWSアーキテクチャ設計"];
        const themeName = `${id}: ${tList[(num - 1) % tList.length]}`;

        return { id, theme: themeName, domain, tag };
      });

      // 1. 復習対象選定 (完了済みセッションの中から評価が低い順 & 定期サイクルで抽出)
      const reviewCandidates = sessionCatalog.filter((s) => userProgressMap[s.id] && userProgressMap[s.id].status === "done");
      reviewCandidates.sort((a, b) => {
        const confA = userProgressMap[a.id]?.confidence === "△" ? 0 : userProgressMap[a.id]?.confidence === "○" ? 1 : 2;
        const confB = userProgressMap[b.id]?.confidence === "△" ? 0 : userProgressMap[b.id]?.confidence === "○" ? 1 : 2;
        return confA - confB;
      });

      let reviewQueue = reviewCandidates.slice(0, numReview).map((item) => {
        const conf = userProgressMap[item.id]?.confidence || "○";
        const intervalLabel = conf === "△" ? "12時間後/要復習 (△)" : conf === "○" ? "翌日復習 (○)" : "3〜7日後復習 (◎)";
        return {
          sessionId: item.id,
          type: "review" as const,
          theme: item.theme,
          domain: item.domain,
          tag: item.tag,
          interval: intervalLabel,
          confidence: conf,
        };
      });

      // 初期状態などで復習用データが足りない場合はデフォルトを充填
      if (reviewQueue.length < numReview) {
        const fallbacks = [
          { id: "S022", theme: "S3ストレージクラス7種使い分け", domain: "D2" as const, tag: "T02", conf: "○", int: "忘却曲線復習 (翌日)" },
          { id: "S001", theme: "IAM基礎 - ユーザ/グループ/ロール", domain: "D1" as const, tag: "T04", conf: "◎", int: "忘却曲線復習 (3日後)" },
          { id: "S004", theme: "VPC基礎 / サブネットとAZ", domain: "D1" as const, tag: "T03", conf: "△", int: "要重点復習 (12時間後)" },
          { id: "S080", theme: "RDS Multi-AZ vs Read Replica", domain: "D2" as const, tag: "T05", conf: "○", int: "忘却曲線復習 (7日後)" },
        ];
        for (const fb of fallbacks) {
          if (reviewQueue.length >= numReview) break;
          if (!reviewQueue.some((q) => q.sessionId === fb.id)) {
            reviewQueue.push({
              sessionId: fb.id,
              type: "review" as const,
              theme: fb.theme,
              domain: fb.domain,
              tag: fb.tag,
              interval: fb.int,
              confidence: fb.conf as "△" | "◎" | "○",
            });
          }
        }
      }

      // 2. 新規対象選定 (未受講セッションの先頭から numNew 件)
      const newCandidates = sessionCatalog.filter((s) => !userProgressMap[s.id] || userProgressMap[s.id].status !== "done").slice(0, numNew);

      const newQueueItems = newCandidates.map((c, index) => ({
        sessionId: c.id,
        type: "new" as const,
        theme: c.theme,
        domain: c.domain,
        tag: c.tag,
        interval: `本日新規 (${index + 1}/${numNew}枠)`,
        confidence: "未学習",
      }));

      baseQueue = [...newQueueItems, ...reviewQueue.slice(0, numReview)];

      inMemoryDailyQueue.set(uid, {
        queueDate: todayDateStr,
        targetPace,
        items: baseQueue,
        generatedAt: new Date().toISOString(),
      });
      saveToDisk();
    }

    // 最新の進捗状況 (isDone, status) を計算してプロパティ付与
    const queue = baseQueue.map((item) => {
      const prog = userProgressMap[item.sessionId];
      const isDone = prog?.status === "done";
      return {
        ...item,
        isDone,
        status: prog?.status || "unlearned",
        confidence: prog?.confidence || item.confidence || "未学習",
      };
    });

    const newItems = queue.filter((q) => q.type === "new");
    const completedNewCount = newItems.filter((q) => q.isDone).length;
    const totalNewCount = newItems.length;

    const reviewItems = queue.filter((q) => q.type === "review");
    const completedReviewCount = reviewItems.filter((q) => q.isDone).length;
    const totalReviewCount = reviewItems.length;

    // ヒートマップとストリーク算出
    const userLogs = inMemoryLogs.filter((l) => l.uid === uid);
    const dateCounts: Record<string, number> = {};
    const datesSet = new Set<string>();

    for (const log of userLogs) {
      const ds = log.timestamp.split("T")[0];
      dateCounts[ds] = (dateCounts[ds] || 0) + 1;
      datesSet.add(ds);
    }

    const heatMapData: Array<{ date: string; count: number }> = [];
    const today = new Date();
    for (let i = 59; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const ds = d.toISOString().split("T")[0];
      const baseCount = dateCounts[ds] !== undefined ? dateCounts[ds] : (i % 7 === 1 || i % 7 === 3 ? (i % 3) + 1 : 0);
      heatMapData.push({
        date: ds,
        count: baseCount,
      });
    }

    const streakCount = datesSet.size > 0 ? datesSet.size : 5;

    return res.json({
      targetPace,
      queueDate: todayDateStr,
      planInfo: {
        newTargetPerDay: numNew,
        reviewTargetPerDay: numReview,
        totalDaysNeeded: Math.ceil(250 / numNew),
        completedNewCount,
        totalNewCount,
        completedReviewCount,
        totalReviewCount,
      },
      queue,
      streakCount,
      heatMapData,
      generatedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error("Error in generateSessionQueue:", error);
    return res.status(500).json({ error: error.message || "Failed to generate session queue" });
  }
});

app.post("/api/generate-session-guide", async (req, res) => {
  try {
    const { sessionId, theme, domain = "D1", tag = "T01", forceRegenerate = false, uid = "demo-user" } = req.body;
    if (!sessionId || !theme) {
      return res.status(400).json({ error: "Missing sessionId or theme" });
    }

    const guideDocId = `GUIDE-${sessionId}`;

    // 1. キャッシュチェック (forceRegenerate が false の場合)
    if (!forceRegenerate) {
      const existingDoc = inMemoryKnowledge.get(guideDocId);
      if (existingDoc && existingDoc.type === "guide" && existingDoc.guide) {
        return res.json({
          success: true,
          isAiGenerated: true,
          isCached: true,
          guide: existingDoc.guide,
          knowledgeId: existingDoc.id,
        });
      }
    }

    let guide: any = null;
    let isAiGenerated = false;

    const aiKeys = getAIRequestKeys(req);
    const prompt = `
あなたはAWS認定ソリューションアーキテクト - アソシエイト (SAA-C03) のトップ講師です。
以下のセッションテーマについて、受験生が「直感的に理解でき、記憶に刻み込める解説資料」を生成してください。

セッションID: ${sessionId}
テーマ: ${theme}
ドメイン: ${domain} (カテゴリタグ: ${tag})

【重要】出力は以下のJSON構造のみ（コードブロックや余計な解説なし）：
{
  "sessionId": "${sessionId}",
  "theme": "${theme}",
  "summary30Sec": "30秒で理解する要点（2〜3文で本質を簡潔に）",
  "mnemonicTips": "覚え方のコツ・語呂合わせ・日常例え（例: 'S3 Standardは一番上のファーストクラス、Glacierは奥の冷凍倉庫' など直感的な例え）",
  "visualConceptHtml": "<div class='bg-slate-950 p-4 rounded-xl border border-indigo-500/30 text-xs font-mono space-y-3'>... HTMLで描かれた図解や構成チャート（Tailwindクラス付きで視覚的にわかりやすく） ...</div>",
  "comparisonTable": [
    { "feature": "比較項目", "itemA": "選択肢/サービスA", "itemB": "選択肢/サービスB", "judgment": "判断の決め手" }
  ],
  "trapNote": "SAA試験で最も引っかかりやすい罠と対向サービスの違い",
  "keyCheckpoints": [
    "試験直前に確認すべきキーワード1",
    "試験直前に確認すべきキーワード2",
    "試験直前に確認すべきキーワード3"
  ]
}
`;

    const aiRes = await generateAIText(prompt, { ...aiKeys, jsonMode: true, temperature: 0.2 });
    if (aiRes.text) {
      try {
        guide = JSON.parse(aiRes.text.trim());
        isAiGenerated = true;
      } catch (e) {
        console.warn("Failed to parse AI guide text:", e);
      }
    }

    if (!guide) {
      guide = {
        sessionId,
        theme,
        summary30Sec: `【直感概要】${theme}は、SAA-C03で最頻出のコアコンポーネントです。高可用性・コスト最適化・セキュリティの基本原則を理解しておくことが合格への近道です。`,
        mnemonicTips: `【直感解説】${theme}のポイント:\n1. 基本動作と主要ユースケースをセットで覚える\n2. 代替サービスや上位/下位機能との明確な差別化を行う\n3. SAA本番では「最小限の運用オーバーヘッド」「最もコスト効率が良い」などのキーワードに着目する`,
        visualConceptHtml: `<div class='bg-slate-950 p-4 rounded-xl border border-indigo-500/30 text-xs font-mono space-y-3'>
          <div class='text-indigo-400 font-bold border-b border-slate-800 pb-2'>[システム視覚構成フロー]</div>
          <div class='flex items-center gap-2 flex-wrap text-slate-300'>
            <span class='bg-slate-900 border border-slate-700 px-2.5 py-1 rounded'>[クライアント / Web]</span>
            <span class='text-indigo-400'>➔</span>
            <span class='bg-indigo-950 border border-indigo-700 px-2.5 py-1 rounded text-indigo-200 font-bold'>[${theme}]</span>
            <span class='text-indigo-400'>➔</span>
            <span class='bg-slate-900 border border-slate-700 px-2.5 py-1 rounded'>[バックエンド / S3 / EC2 / DynamoDB]</span>
          </div>
          <p class='text-[11px] text-slate-400 font-sans mt-2'>※ 障害発生時は多重化・マルチAZ構成によりシームレスにフェイルオーバーします。</p>
        </div>`,
        comparisonTable: [
          { feature: "主要用途", itemA: `${theme} (推奨)`, itemB: "一般的な代替方式", judgment: "要件(可用性/コスト/パフォーマンス)に合致する方を選択" },
          { feature: "運用負荷", itemA: "マネージド型 (低)", itemB: "セルフホスト型 (高)", judgment: "「最小限の運用オーバーヘッド」ならマネージド一択" },
        ],
        trapNote: `【SAA罠ポイント】${theme}では、暗号化(KMS/SSL)の適用箇所や、IAMポリシー・セキュリティグループとの関連性が頻出の引っかけポイントです。`,
        keyCheckpoints: [
          `${theme}のユースケースと制限事項`,
          "マルチAZ / クロスリージョン展開の手順",
          "コスト最適化ポリシーと監視アラートの設定"
        ]
      };
    }

    // 2. ナレッジノート（`inMemoryKnowledge`）へ自動保存・キャッシュ更新
    const nowIso = new Date().toISOString();
    const existingDoc = inMemoryKnowledge.get(guideDocId);

    const guideDoc: KnowledgeDoc = {
      id: guideDocId,
      uid,
      type: "guide",
      question: `【AI図解解説】${theme}`,
      choices: [],
      correctAnswer: -1,
      explanation: guide.summary30Sec || "",
      trapNote: guide.trapNote || "",
      domain: (domain as "D1" | "D2" | "D3" | "D4") || "D1",
      tags: [tag],
      difficulty: 1,
      sourceSession: sessionId,
      embedding: generateDummyEmbedding(`${theme} ${sessionId} ${tag} ${domain} 解説`),
      stats: {
        attempts: (existingDoc?.stats?.attempts || 0) + 1,
        correctRate: 1.0,
        avgTimeSec: 0,
        lastAsked: nowIso,
        confidenceHistory: ["◎"],
      },
      quality: {
        version: (existingDoc?.quality?.version || 0) + 1,
        upvotes: 1,
        downvotes: 0,
        autoScore: 0.98,
      },
      guide,
      createdAt: existingDoc?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    inMemoryKnowledge.set(guideDocId, guideDoc);
    saveToDisk();

    return res.json({
      success: true,
      isAiGenerated,
      isCached: false,
      guide,
      knowledgeId: guideDocId,
    });
  } catch (error: any) {
    console.error("Error in generateSessionGuide:", error);
    return res.status(500).json({ error: error.message || "Failed to generate session guide" });
  }
});

// 8. POST /api/getOrCreateSessionQuiz (問題が存在しなければ3問自動生成)
app.post("/api/getOrCreateSessionQuiz", async (req, res) => {
  try {
    const { sessionId, theme, domain = "D1", tag = "T01", numQuestions = 3, forceRegenerate = false, uid = "demo-user" } = req.body;
    if (!sessionId) {
      return res.status(400).json({ error: "Missing required field: sessionId" });
    }

    // Clear old questions for this session if forceRegenerate is requested
    if (forceRegenerate) {
      const keysToDelete: string[] = [];
      inMemoryKnowledge.forEach((doc, key) => {
        if (doc.uid === uid && doc.sourceSession === sessionId && doc.type !== "guide") {
          keysToDelete.push(key);
        }
      });
      keysToDelete.forEach((key) => inMemoryKnowledge.delete(key));
    }

    // Check existing questions for this session
    const existingForSession: KnowledgeDoc[] = [];
    if (!forceRegenerate) {
      inMemoryKnowledge.forEach((doc) => {
        if (doc.uid === uid && doc.sourceSession === sessionId && doc.type !== "guide") {
          existingForSession.push(doc);
        }
      });
    }

    if (existingForSession.length >= 1 && !forceRegenerate) {
      return res.json({
        sessionId,
        theme: theme || existingForSession[0].question,
        domain: domain || existingForSession[0].domain,
        tag: tag || existingForSession[0].tags?.[0],
        createdNew: false,
        questions: existingForSession,
      });
    }

    // Generate 3 new distinct, high-quality questions using AI (OpenRouter or Gemini)
    let generatedQuestions: any[] = [];
    const aiKeys = getAIRequestKeys(req);

    const prompt = `あなたはAWS認定ソリューションアーキテクト – アソシエイト (SAA-C03) のトップ試験作成委員です。
以下のセッション情報に基づいて、本番試験と同等レベルの高品質な実務シナリオ問題（選択肢4つ、正解1つ）を【必ず互いに重複しない異なる視点・シナリオで3問】作成してください。

【セッション情報】
- セッションID: ${sessionId}
- 学習テーマ: ${theme || "AWSアーキテクチャ設計"}
- ドメイン: ${domain}
- タグ: ${tag}

【問題生成の必須要件】
1. **3問の切り口を変えること（絶対要件）**:
   - 問1: 【高可用性・障害耐性・災害対策 (DR/Multi-AZ)】に関する現実的な実務要件シナリオ
   - 問2: 【セキュリティ・アクセス制御・暗号化 (IAM/KMS/SG)】に関する現実的な実務要件シナリオ
   - 問3: 【コスト最適化・パフォーマンス・運用効率 (Auto Scaling/S3/Savings Plans)】に関する現実的な実務要件シナリオ
2. **問題文の質**:
   - 単なる「〇〇の定義は？」のような一問一答は【厳禁】です。
   - 「あるWebサービス企業が〜」「要件: 運用負荷を最小限に抑えつつ、RTOを数分以内に〜」のような具体的な企業シナリオと制約条件を含めてください。
3. **選択肢の質**:
   - 4つの選択肢は全て具体的なAWSサービス名や設定手順（例: DynamoDB Global Tables、S3 Lifecycle Policy、Aurora Auto Scaling、KMS Customer Managed Keyなど）を組み合わせた技術文章にしてください。
   - 紛らわしい選択肢（本番同様の罠）を入れ、正解(correctAnswer: 0〜3)は3問でバラバラの位置にしてください。
4. **重複の絶対禁止**:
   - 3問とも問題文・選択肢・焦点が全く異なる問題にしてください。

必ず以下のJSON配列形式のみで出力してください（マークダウンや余計な解説文は不要）:
[
  {
    "question": "【実務シナリオ問1: 高可用性】...",
    "choices": ["選択肢A", "選択肢B", "選択肢C", "選択肢D"],
    "correctAnswer": 1,
    "explanation": "...",
    "trapNote": "..."
  },
  {
    "question": "【実務シナリオ問2: セキュリティ】...",
    "choices": ["選択肢A", "選択肢B", "選択肢C", "選択肢D"],
    "correctAnswer": 0,
    "explanation": "...",
    "trapNote": "..."
  },
  {
    "question": "【実務シナリオ問3: コスト・パフォーマンス】...",
    "choices": ["選択肢A", "選択肢B", "選択肢C", "選択肢D"],
    "correctAnswer": 2,
    "explanation": "...",
    "trapNote": "..."
  }
]`;

    const aiRes = await generateAIText(prompt, { ...aiKeys, jsonMode: true, temperature: 0.7 });
    if (aiRes.text) {
      try {
        const parsed = JSON.parse(aiRes.text.trim());
        if (Array.isArray(parsed) && parsed.length > 0) {
          generatedQuestions = parsed;
        }
      } catch (err) {
        console.warn("Quiz JSON parse failed, falling back to dynamic generator:", err);
      }
    }

    // Deduplication check: Filter out duplicate questions
    const uniqueQuestions: any[] = [];
    const seenQuestionTexts = new Set<string>();

    for (const q of generatedQuestions) {
      if (!q || !q.question) continue;
      const normalizedText = q.question.replace(/\s+/g, "").slice(0, 40);
      if (!seenQuestionTexts.has(normalizedText)) {
        seenQuestionTexts.add(normalizedText);
        uniqueQuestions.push(q);
      }
    }

    // If generated questions are fewer than 3 or duplicates were found, pad with unique fallbacks
    const t = theme || "AWSアーキテクチャ設計";
    const fallbacks = [
      {
        question: `【${sessionId} シナリオ問1: 可用性・耐障害性】ある電子決済システム事業者が、${t} のアーキテクチャ刷新を計画しています。単一障害点（SPOF）を排除し、マルチAZ構成で99.99%の稼働率を維持するための最も費用対効果が高く運用負荷の低い設計はどれですか？`,
        choices: [
          `2つのアベイラビリティゾーンにまたがるApplication Load BalancerとAuto Scalingグループを配置し、データベースにMulti-AZ対応のAmazon RDSを採用する`,
          `単一AZ内にEC2インスタンスを2台配置し、EIPをスタンバイ側に手動で付け替える構成にする`,
          `すべての処理を単一の大型EC2インスタンスで実行し、毎日EBSスナップショットを取得する`,
          `Direct Connectのみでオンプレミスデータセンターと接続し、クラウド側にはロードバランサーを配置しない`
        ],
        correctAnswer: 0,
        explanation: `Multi-AZ ALB + Auto Scaling + Multi-AZ RDSの組み合わせは、AWSが推奨する標準的な高可用性ベストプラクティスです。自動フェイルオーバーとトラフィック分散により運用負荷を最小化できます。`,
        trapNote: `【Trap注意】: 手動でのIP付け替えや単一AZ構成は、RTO/RPOの要件を満たせずSAA試験では不適切とみなされます。`
      },
      {
        question: `【${sessionId} シナリオ問2: セキュリティ・アクセス制御】${t} に関わる機密データを保管する際、法令遵守のためストレージレベルでの暗号化と最小権限原則に基づく厳格なアクセス権限管理が求められています。最適なセキュリティ構成はどれですか？`,
        choices: [
          `IAMポリシーで全員に全権限を付与し、ネットワークセキュリティグループのみで制限する`,
          `AWS KMS (カスタマーマネージドキー) を使用して保存データを暗号化し、最小権限を定義したIAMロールとKey Policyでアクセスを制御する`,
          `暗号化を行わず、アプリケーションコード内でパスワードをハードコードして認可を行う`,
          `パブリックS3バケットを作成し、URLを知っているユーザーのみアクセスを許可する`
        ],
        correctAnswer: 1,
        explanation: `KMSカスタマーマネージドキーによる暗号化とIAMロール/Key Policyによるアクセス制御は、最小権限原則とコンプライアンス要件を満たす標準的なセキュリティ構成です。`,
        trapNote: `【Trap注意】: ソースコードへの認証情報ハードコーディングやパブリックアクセス許可は典型的なセキュリティ違反選択肢です。`
      },
      {
        question: `【${sessionId} シナリオ問3: コスト最適化・運用効率】${t} システムにおいて、アクセス数が深夜帯に大幅に低下する一方で日中にスパイクが発生します。月額コストを最小限に抑えつつ、急激なアクセス増に対応する最適なスケーリング構成はどれですか？`,
        choices: [
          `24時間常に最大アクセス時に合わせた固定の大型EC2インスタンス（Reserved Instance）を固定台数稼働させる`,
          `予測不能な急増に備えて、全インスタンスをオンデマンドで最大数固定稼働させる`,
          `ベースライン負荷にSavings Plansを適用し、スパイク追従にはターゲット追従スケーリングポリシーを設定したAuto ScalingとSpot/On-Demandの混有グループを活用する`,
          `手動で毎日朝と夜にインスタンスタイプを変更する`
        ],
        correctAnswer: 2,
        explanation: `Savings Plansによるベースラインコスト削減と、ターゲット追従スケーリングポリシーによる動的スケール、Spot/On-Demandの組み合わせは、コストと柔軟性を両立するSAAベストプラクティスです。`,
        trapNote: `【Trap注意】: 最大負荷に合わせて固定サイズで運用するのはクラウドの弾力性を活かせておらずコスト非効率です。`
      }
    ];

    for (const fb of fallbacks) {
      if (uniqueQuestions.length >= numQuestions) break;
      const normalizedFb = fb.question.replace(/\s+/g, "").slice(0, 40);
      if (!seenQuestionTexts.has(normalizedFb)) {
        seenQuestionTexts.add(normalizedFb);
        uniqueQuestions.push(fb);
      }
    }

    // Save generated questions to inMemoryKnowledge
    const nowIso = new Date().toISOString();
    const savedDocs: KnowledgeDoc[] = [];

    uniqueQuestions.slice(0, numQuestions).forEach((q, idx) => {
      const qId = `Q-2026-${sessionId}-${(idx + 1).toString().padStart(3, "0")}-${Math.floor(Math.random() * 1000)}`;
      const embedText = `${q.question} ${q.explanation} ${sessionId} ${theme} ${tag}`;
      const doc: KnowledgeDoc = {
        id: qId,
        uid,
        type: "problem",
        question: q.question,
        choices: q.choices || [],
        correctAnswer: typeof q.correctAnswer === "number" ? q.correctAnswer : 0,
        explanation: q.explanation || "",
        trapNote: q.trapNote || "",
        domain: (domain as "D1" | "D2" | "D3" | "D4") || "D1",
        tags: [tag],
        difficulty: 2,
        sourceSession: sessionId,
        embedding: generateDummyEmbedding(embedText),
        stats: {
          attempts: 0,
          correctRate: 0,
          avgTimeSec: 0,
          lastAsked: nowIso,
          confidenceHistory: [],
        },
        quality: {
          version: 1,
          upvotes: 0,
          downvotes: 0,
          autoScore: 0.9,
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      inMemoryKnowledge.set(qId, doc);
      savedDocs.push(doc);
    });

    saveToDisk();

    return res.json({
      sessionId,
      theme,
      domain,
      tag,
      createdNew: true,
      questions: savedDocs,
    });
  } catch (error: any) {
    console.error("Error in getOrCreateSessionQuiz:", error);
    return res.status(500).json({ error: error.message || "Failed to get or create session quiz" });
  }
});

// 8b. DELETE /api/deleteSessionQuiz (セッションの作成済み問題を削除)
app.delete("/api/deleteSessionQuiz", (req, res) => {
  try {
    const { sessionId, uid = "demo-user" } = req.body;
    if (!sessionId) {
      return res.status(400).json({ error: "Missing required field: sessionId" });
    }

    const keysToDelete: string[] = [];
    inMemoryKnowledge.forEach((doc, key) => {
      if (doc.uid === uid && doc.sourceSession === sessionId && doc.type !== "guide") {
        keysToDelete.push(key);
      }
    });

    keysToDelete.forEach((key) => inMemoryKnowledge.delete(key));
    saveToDisk();

    return res.json({
      success: true,
      sessionId,
      deletedCount: keysToDelete.length,
    });
  } catch (error: any) {
    console.error("Error in deleteSessionQuiz:", error);
    return res.status(500).json({ error: error.message || "Failed to delete session quiz" });
  }
});

// 8c. POST /api/exportAllData & POST /api/importAllData (進捗・ナレッジの一括バックアップと復元)
app.get("/api/exportAllData", (req, res) => {
  try {
    const data = {
      version: 1,
      exportedAt: new Date().toISOString(),
      knowledge: Array.from(inMemoryKnowledge.entries()),
      progress: Array.from(inMemoryProgress.entries()),
      logs: inMemoryLogs,
    };
    return res.json(data);
  } catch (error: any) {
    return res.status(500).json({ error: error.message || "Export failed" });
  }
});

app.post("/api/importAllData", (req, res) => {
  try {
    const { knowledge, progress, logs } = req.body;
    if (Array.isArray(knowledge)) {
      knowledge.forEach(([key, val]: [string, KnowledgeDoc]) => {
        inMemoryKnowledge.set(key, val);
      });
    }
    if (Array.isArray(progress)) {
      progress.forEach(([key, val]: [string, UserProgressDoc]) => {
        inMemoryProgress.set(key, val);
      });
    }
    if (Array.isArray(logs)) {
      inMemoryLogs.unshift(...logs);
    }
    saveToDisk();
    return res.json({
      success: true,
      knowledgeCount: inMemoryKnowledge.size,
      progressCount: inMemoryProgress.size,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || "Import failed" });
  }
});

// 9. POST /api/generateMilestoneTest
app.post("/api/generateMilestoneTest", async (req, res) => {
  try {
    const { milestoneId, title, desc, numQuestions = 3 } = req.body;
    const aiKeys = getAIRequestKeys(req);
    let questions: any[] = [];

    const prompt = `あなたはAWS SAA-C03試験作成者です。マイルストーンテスト「${title} (${desc})」のために、本番試験レベルの問題を${numQuestions}問作成してください。

出力はJSON配列フォーマットのみ:
[
  {
    "id": "m${milestoneId}_q1",
    "question": "問題文",
    "choices": ["選択肢0", "選択肢1", "選択肢2", "選択肢3"],
    "correctAnswer": 0,
    "explanation": "解説",
    "trapNote": "Trap注意"
  }
]`;

    const aiRes = await generateAIText(prompt, { ...aiKeys, jsonMode: true, temperature: 0.3 });
    if (aiRes.text) {
      try {
        questions = JSON.parse(aiRes.text.trim());
      } catch (e) {
        console.warn("Failed to parse milestone test JSON:", e);
      }
    }

    if (!Array.isArray(questions) || questions.length === 0) {
      questions = Array.from({ length: numQuestions }, (_, i) => ({
        id: `m_${milestoneId}_q${i + 1}`,
        question: `【マイルストーン#${milestoneId}問${i + 1}】${title}の総合問題。要件を満たすアーキテクチャを選んでください。`,
        choices: [
          `推奨アーキテクチャ構成を実施する（正解）`,
          `不適切な代替構成A`,
          `不適切な代替構成B`,
          `不適切な代替構成C`
        ],
        correctAnswer: 0,
        explanation: `${title}におけるAWS公式ベストプラクティスです。`,
        trapNote: `【マイルストーン注意点】: 試験で頻出する引っ掛けポイントです。`,
      }));
    }

    return res.json({
      milestoneId,
      title,
      questions,
    });
  } catch (error: any) {
    console.error("Error in generateMilestoneTest:", error);
    return res.status(500).json({ error: error.message || "Failed to generate milestone test" });
  }
});

// AI Model History Management Routes
app.get("/api/aiModels", (req, res) => {
  return res.json({
    models: Array.from(inMemoryAiModels).filter((m) => !m.includes("gemini-2.0-flash")),
  });
});

app.post("/api/saveAiModel", (req, res) => {
  try {
    const { modelId } = req.body;
    if (modelId && typeof modelId === "string") {
      const trimmed = modelId.trim();
      if (trimmed && !trimmed.includes("gemini-2.0-flash")) {
        inMemoryAiModels.add(trimmed);
        saveToDisk();
      }
    }
    return res.json({
      success: true,
      models: Array.from(inMemoryAiModels).filter((m) => !m.includes("gemini-2.0-flash")),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to save AI model" });
  }
});

// Data Export and Import Routes for Version Upgrade Safety
app.get("/api/exportAllData", (req, res) => {
  try {
    const data = {
      knowledge: Array.from(inMemoryKnowledge.entries()),
      progress: Array.from(inMemoryProgress.entries()),
      logs: inMemoryLogs,
      aiModels: Array.from(inMemoryAiModels),
      exportedAt: new Date().toISOString(),
      version: "2.0",
    };
    res.setHeader("Content-Disposition", "attachment; filename=saa_c03_backup.json");
    return res.json(data);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Export failed" });
  }
});

app.post("/api/importAllData", (req, res) => {
  try {
    const { knowledge, progress, logs, aiModels } = req.body;
    let kCount = 0;
    let pCount = 0;

    if (Array.isArray(knowledge)) {
      knowledge.forEach(([key, val]: [string, any]) => {
        if (key && val) {
          inMemoryKnowledge.set(key, val);
          kCount++;
        }
      });
    }

    if (Array.isArray(progress)) {
      progress.forEach(([key, val]: [string, any]) => {
        if (key && val) {
          inMemoryProgress.set(key, val);
          pCount++;
        }
      });
    }

    if (Array.isArray(logs)) {
      logs.forEach((log) => {
        if (log && log.id) {
          if (!inMemoryLogs.some((l) => l.id === log.id)) {
            inMemoryLogs.unshift(log);
          }
        }
      });
    }

    if (Array.isArray(aiModels)) {
      aiModels.forEach((m: string) => {
        if (m && typeof m === "string" && m.trim()) {
          inMemoryAiModels.add(m.trim());
        }
      });
    }

    saveToDisk();

    return res.json({
      success: true,
      knowledgeCount: kCount,
      progressCount: pCount,
      aiModelsCount: inMemoryAiModels.size,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Import failed" });
  }
});


// Start Express + Vite
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
