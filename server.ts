// Must come first: the AI provider keys below are read from process.env at
// module scope. Without this, `npm run dev` (plain `tsx server.ts`) silently
// ignores .env while VS Code's launch config -- which sets envFile -- works,
// making the two ways of starting the server behave differently.
import "dotenv/config";

import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
// Shared with the React client so both sides agree on the day boundary.
import { toJstDateString, todayJst, recentJstDates } from "./src/shared/date";
// Single source of truth for the duplicate thresholds -- previously 0.92/0.85
// were inlined here while functions/ used 0.82/0.75.
import { THRESHOLDS } from "./src/shared/thresholds";
// Pure helpers live under src/shared/ so they can be unit-tested -- importing
// server.ts starts an HTTP listener at module load.
import { validateMCQ } from "./src/shared/mcq";
import { updateStats } from "./src/shared/stats";
import { computeHeatmapAndStreak } from "./src/shared/activity";
import { ALL_250_SESSIONS, getSession } from "./src/shared/curriculum";
import {
  OPENROUTER_EMBEDDING_CANDIDATES,
  checkOpenRouterModel,
  describeKey,
  listGeminiModels,
  probeEgress,
  probeEmbeddingModel,
  probeOpenRouterEmbedding,
} from "./src/shared/diagnostics";
import {
  DEFAULT_OPENROUTER_MODEL,
  OPENROUTER_FALLBACK_MODELS,
  GEMINI_FALLBACK_MODELS,
} from "./src/shared/models";
import {
  EMBEDDING_MODEL,
  EMBEDDING_OUTPUT_DIMENSIONS,
  GeneratedEmbedding,
  comparableSimilarity,
  generateDummyEmbedding,
} from "./src/shared/embedding";
// Every OpenRouter call goes through one throttle so the bulk "prepare today's
// material" job cannot trip the free tier's per-minute / per-day caps.
import {
  DailyBudgetExhaustedError,
  OPENROUTER_FREE_LIMITS,
  RateLimitedError,
  RequestThrottle,
  ThrottleState,
  intervalMsForRpm,
  isDailyLimitMessage,
  parseRetryAfterMs,
} from "./src/shared/rateLimit";
// Job shape shared with the client that polls it.
import { PrepJob, PrepTask } from "./src/shared/prepJob";
// Site-wide password gate (Node-only, so it lives outside src/).
import { FailureLimiter, decideAuth } from "./server/basicAuth";

const app = express();
// Managed hosts (Google AI Studio, Cloud Run, …) inject the port to listen on.
// Hard-coding 3000 works locally but makes the container unreachable there.
const PORT = Number(process.env.PORT) || 3000;

// Render などのホストはリバースプロキシ越しに届くので、送信元 IP は
// X-Forwarded-For の先頭を使う（失敗回数の数え分けに必要）。
app.set("trust proxy", 1);

// サイト全体（画面と /api の両方）を合言葉で守る。判定は server/basicAuth.ts。
// 合言葉は環境変数 APP_PASSWORD に入れる。コードにもリポジトリにも書かないこと。
const APP_PASSWORD = process.env.APP_PASSWORD;
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const authFailures = new FailureLimiter();
app.use((req, res, next) => {
  const client = req.ip || "unknown";
  if (authFailures.isLocked(client)) {
    res.setHeader("Retry-After", "900");
    return res.status(429).send("Too many failed attempts. Try again later.");
  }
  const decision = decideAuth(req.headers.authorization, APP_PASSWORD, IS_PRODUCTION);
  if (decision === "allow") {
    if (req.headers.authorization) authFailures.recordSuccess(client);
    return next();
  }
  if (decision === "misconfigured") {
    return res.status(503).send("APP_PASSWORD is not set. Set it in the host's environment variables.");
  }
  if (req.headers.authorization) authFailures.recordFailure(client);
  res.setHeader("WWW-Authenticate", 'Basic realm="SAA-C03", charset="UTF-8"');
  return res.status(401).send("Authentication required.");
});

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

const TMP_FILE = DB_FILE + ".tmp";
const BAK_FILE = DB_FILE + ".bak";

/**
 * Persist the in-memory stores to disk.
 *
 * Writes to a temp file first and then renames it over DB_FILE. rename(2) is
 * atomic within a filesystem, so a crash mid-write leaves either the previous
 * file or the new one intact -- never a truncated JSON. The previous file is
 * kept one generation deep as DB_FILE.bak.
 */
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
    fs.writeFileSync(TMP_FILE, JSON.stringify(data, null, 2), "utf-8");
    if (fs.existsSync(DB_FILE)) {
      fs.copyFileSync(DB_FILE, BAK_FILE);
    }
    fs.renameSync(TMP_FILE, DB_FILE);
  } catch (err) {
    console.error("Failed to persist data to disk:", err);
  }
}

type LoadResult =
  | { status: "loaded" }
  | { status: "empty" }
  | { status: "corrupt"; error: unknown };

/**
 * Restore the in-memory stores from disk.
 *
 * The three outcomes are kept distinct on purpose: "empty" (no file yet) is the
 * only one where seeding is safe. A parse failure must NOT be reported as
 * "empty", or the caller would seed and immediately overwrite the damaged file,
 * destroying any chance of manual recovery.
 */
function loadFromDisk(): LoadResult {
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
          if (m && typeof m === "string" && m.trim()) {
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
      return { status: "loaded" };
    }
    return { status: "empty" };
  } catch (err) {
    return { status: "corrupt", error: err };
  }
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
  /**
   * Which generator produced `embedding`. Absent on documents written before
   * this was tracked, which are all dummy vectors -- see embeddingKindOf().
   */
  embeddingKind?: string;
  stats: {
    attempts: number;
    /**
     * Raw numerators. `correctRate` / `avgTimeSec` below are derived from these
     * for display and sorting; the running update always reads these integers,
     * never the rounded values, so repeated attempts cannot drift.
     * Optional because documents written before this change lack them -- see
     * readStatsNumerators().
     */
    correctCount?: number;
    totalTimeSec?: number;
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
    // AI生成に失敗した定型フォールバックかどうか（クイズ生成の土台に使うかの判定に利用）
    isAiGenerated?: boolean;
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
        correctCount: 1,
        totalTimeSec: 168,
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
        correctCount: 2,
        totalTimeSec: 275,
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
        correctCount: 5,
        totalTimeSec: 168,
        // 5/6 = 0.8333...; the stored rate is the rounded display value while
        // correctCount above stays exact.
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

// Load data from disk on boot. Seeding is only ever safe when there is no file
// at all -- a corrupt file is refused rather than overwritten, so the operator
// can inspect it (and DB_FILE.bak) before anything is lost.
const loadResult = loadFromDisk();
if (loadResult.status === "corrupt") {
  console.error(`\n[FATAL] ${DB_FILE} could not be parsed. Refusing to start so the file is not overwritten.`);
  console.error(loadResult.error);
  console.error(`\nRecovery: inspect ${DB_FILE}, or restore the previous generation from ${BAK_FILE}.`);
  console.error(`If you intend to start fresh, move the file aside manually and restart.\n`);
  process.exit(1);
}
if (loadResult.status === "empty") {
  // Off by default. The seed documents belong to "demo-user", so the real user
  // never sees them -- they only pad the store and skew the aggregate counters
  // on the manage screen. A first run should start genuinely empty, matching
  // the heatmap/streak behaviour. Set SEED_DEMO_DATA=1 to get them back for
  // development.
  if (process.env.SEED_DEMO_DATA === "1") {
    console.log("SEED_DEMO_DATA=1: seeding demo knowledge items.");
    seedInitialData();
  }
  saveToDisk();
}

// Safety net: the stores are written after every mutation, but flush once more
// on shutdown so an in-flight change is not lost to Ctrl-C.
let shuttingDown = false;
function flushAndExit(signal: NodeJS.Signals) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nReceived ${signal}, flushing data to disk...`);
  saveToDisk();
  process.exit(0);
}
process.on("SIGINT", flushAndExit);
process.on("SIGTERM", flushAndExit);

async function getEmbedding(text: string): Promise<GeneratedEmbedding> {
  const ai = getGenAI();
  if (ai) {
    try {
      const res = await ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: text,
        // Ask for the reduced dimension: the model's native 3072 floats cost
        // ~24KB per document as JSON, 768 costs ~6KB.
        config: { outputDimensionality: EMBEDDING_OUTPUT_DIMENSIONS },
      });
      const values = (res as any).embedding?.values || (res as any).embeddings?.[0]?.values;
      if (Array.isArray(values) && values.length > 0) {
        return { values, kind: EMBEDDING_MODEL };
      }
      console.warn("Embedding response had no values; falling back to the local vector.");
    } catch (err) {
      console.warn("Embedding request failed; falling back to the local vector:", err);
    }
  }
  return { values: generateDummyEmbedding(text), kind: "dummy" };
}



function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

// ---- OpenRouter 利用枠の管理 ----

/**
 * The request counter lives in its own small file rather than in
 * knowledge_db.json: it is written on every AI request, and the knowledge DB is
 * ~1MB of embeddings. It is also deliberately outside export/import -- restoring
 * a backup must not hand back a spent day's allowance.
 */
const AI_USAGE_FILE = path.join(DATA_DIR, "ai_usage.json");

function saveAiUsage(state: ThrottleState) {
  try {
    ensureDataDir();
    fs.writeFileSync(AI_USAGE_FILE, JSON.stringify(state), "utf-8");
  } catch (err) {
    // A lost counter costs a few extra 429s, never data. Not worth failing on.
    console.warn("Failed to persist AI usage counter:", err);
  }
}

function loadAiUsage(): ThrottleState | null {
  try {
    if (!fs.existsSync(AI_USAGE_FILE)) return null;
    return JSON.parse(fs.readFileSync(AI_USAGE_FILE, "utf-8"));
  } catch (err) {
    console.warn("Failed to read AI usage counter; starting from zero:", err);
    return null;
  }
}

const OPENROUTER_RPM = Number(process.env.OPENROUTER_RPM) || OPENROUTER_FREE_LIMITS.requestsPerMinute;
// 50/day is the free-tier default; an account with 10+ purchased credits gets
// 1000/day. Set OPENROUTER_DAILY_LIMIT if yours does.
const OPENROUTER_DAILY_LIMIT =
  Number(process.env.OPENROUTER_DAILY_LIMIT) || OPENROUTER_FREE_LIMITS.requestsPerDay;

const openRouterThrottle = new RequestThrottle({
  minIntervalMs: intervalMsForRpm(OPENROUTER_RPM),
  dailyLimit: OPENROUTER_DAILY_LIMIT,
  onStateChange: saveAiUsage,
});
openRouterThrottle.hydrate(loadAiUsage());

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
    DEFAULT_OPENROUTER_MODEL;
  return { openRouterKey, openRouterModel };
}

/**
 * The one place this process talks to OpenRouter's chat API.
 *
 * The request is queued on openRouterThrottle, so callers cannot bypass the
 * per-minute spacing or the per-day budget by adding another call site. A 429
 * is translated into RateLimitedError carrying the provider's own wait hint;
 * generateAIText decides what to do with it.
 */
async function callOpenRouter(
  prompt: string,
  apiKey: string,
  model: string = DEFAULT_OPENROUTER_MODEL,
  jsonMode = true,
  temperature = 0.3
): Promise<string> {
  return openRouterThrottle.run(async () => {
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

    if (response.status === 429) {
      const errText = await response.text();
      const retryAfterMs = parseRetryAfterMs(response.headers, Date.now(), 20_000);
      const isDaily = isDailyLimitMessage(errText);
      // Push back every queued call, not just this one: the limit is per key.
      openRouterThrottle.noteRateLimited(retryAfterMs);
      if (isDaily) {
        // The provider's day counter can be ahead of ours (same key used
        // elsewhere, or a lower cap than configured). Believe the provider.
        openRouterThrottle.markDailyExhausted();
      }
      throw new RateLimitedError(
        `OpenRouter rate limited (429): ${errText}`,
        retryAfterMs,
        isDaily
      );
    }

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
  });
}

/** How many times a single generation retries the same model after a 429. */
const OPENROUTER_RATE_LIMIT_RETRIES = 2;

async function generateAIText(
  prompt: string,
  options: AICompletionOptions = {}
): Promise<{
  text: string | null;
  provider: "openrouter" | "gemini" | "none";
  modelUsed?: string;
  /**
   * Set when OpenRouter was skipped or abandoned because the day's request
   * allowance is gone. The bulk job stops instead of grinding through the rest
   * of the queue collecting 429s.
   */
  limitReached?: boolean;
}> {
  const openRouterKey = options.openRouterKey ? options.openRouterKey.trim() : (process.env.OPENROUTER_API_KEY ? process.env.OPENROUTER_API_KEY.trim() : "");
  const openRouterModel = options.openRouterModel ? options.openRouterModel.trim() : (process.env.OPENROUTER_MODEL ? process.env.OPENROUTER_MODEL.trim() : DEFAULT_OPENROUTER_MODEL);

  // Requested model first, then the verified fallbacks (rate limit, outage,
  // or the model having been retired).
  const openRouterModelsToTry = [openRouterModel, ...OPENROUTER_FALLBACK_MODELS].filter(
    (m, idx, self) => m && self.indexOf(m) === idx
  );

  // 1. Try OpenRouter if API Key is provided
  let limitReached = false;
  if (openRouterKey) {
    // Labelled so a spent day budget breaks out of BOTH loops. Walking the
    // remaining `:free` models would be pointless -- OpenRouter counts free
    // requests per account, not per model, so every one of them fails the same
    // way while burning another request from tomorrow's allowance.
    outer: for (const modelCandidate of openRouterModelsToTry) {
      for (let attempt = 0; attempt <= OPENROUTER_RATE_LIMIT_RETRIES; attempt++) {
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
          if (err instanceof DailyBudgetExhaustedError) {
            console.warn(`[AI] ${err.message}. Skipping OpenRouter.`);
            limitReached = true;
            break outer;
          }
          if (err instanceof RateLimitedError) {
            if (err.isDaily) {
              console.warn("[AI] OpenRouter reports the daily free-model limit is reached.");
              limitReached = true;
              break outer;
            }
            if (attempt < OPENROUTER_RATE_LIMIT_RETRIES) {
              // The throttle already holds the queue back until retryAfterMs,
              // so retrying the same model just re-enters that queue.
              console.warn(
                `[AI] Rate limited on ${modelCandidate}; retrying after ${Math.round(
                  err.retryAfterMs / 1000
                )}s (attempt ${attempt + 1}/${OPENROUTER_RATE_LIMIT_RETRIES}).`
              );
              continue;
            }
            console.warn(`[AI] Still rate limited on ${modelCandidate} after retries.`);
            break; // try the next model
          }
          console.warn(`OpenRouter model (${modelCandidate}) failed:`, err.message || err);
          break; // a non-rate-limit failure will not be fixed by retrying
        }
      }
    }
  }

  // 2. Try Gemini API directly
  const ai = getGenAI();
  if (ai) {
    const geminiModelsToTry = GEMINI_FALLBACK_MODELS;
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

  return { text: null, provider: "none", limitReached };
}

function safeParseJSON(rawText: string): any {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("Empty AI text");
  }

  // 1. Strip thinking tags <think>...</think>
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // 2. Strip markdown code block fences
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

  // 3. Direct parse attempt
  try {
    return JSON.parse(cleaned);
  } catch {
    // continue to repair
  }

  // 4. Extract target JSON structure ([ ... ] or { ... })
  const firstArray = cleaned.indexOf("[");
  const lastArray = cleaned.lastIndexOf("]");
  const firstObj = cleaned.indexOf("{");
  const lastObj = cleaned.lastIndexOf("}");

  let targetStr = cleaned;

  if (firstArray !== -1 && lastArray !== -1 && lastArray > firstArray) {
    if (firstObj === -1 || firstArray < firstObj) {
      targetStr = cleaned.slice(firstArray, lastArray + 1);
    } else if (lastObj > firstObj) {
      targetStr = cleaned.slice(firstObj, lastObj + 1);
    }
  } else if (firstObj !== -1 && lastObj !== -1 && lastObj > firstObj) {
    targetStr = cleaned.slice(firstObj, lastObj + 1);
  }

  try {
    return JSON.parse(targetStr);
  } catch {
    // continue
  }

  // 5. Sanitize trailing commas and control characters
  let sanitized = targetStr
    .replace(/,\s*([\}\]])/g, "$1")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, " ");

  try {
    return JSON.parse(sanitized);
  } catch {
    // continue
  }

  // 6. Escape raw unescaped newlines/carriagereturns inside string values
  let fixedNewlines = "";
  let inString = false;
  let isEscaped = false;

  for (let i = 0; i < sanitized.length; i++) {
    const char = sanitized[i];
    if (char === '"' && !isEscaped) {
      inString = !inString;
      fixedNewlines += char;
    } else if (inString && (char === '\n' || char === '\r')) {
      fixedNewlines += char === '\n' ? '\\n' : '\\r';
    } else {
      fixedNewlines += char;
    }

    if (char === '\\' && !isEscaped) {
      isEscaped = true;
    } else {
      isEscaped = false;
    }
  }

  try {
    return JSON.parse(fixedNewlines);
  } catch {
    // Last attempt: remove any inner code fence residuals
    const strippedCode = fixedNewlines.replace(/```(?:json)?/gi, "").replace(/```/g, "");
    return JSON.parse(strippedCode);
  }
}

// API Routes

// 0. POST /api/checkAiStatus (Test connection to OpenRouter or Gemini)
/**
 * GET /api/diagnostics
 *
 * Reports what this runtime can actually do. Added because the deployed
 * environment (Google AI Studio) differs from local in ways we could not
 * determine by reading docs: text-embedding-004 404s and OpenRouter does not
 * answer. Open this URL on the deployed app to get the facts.
 *
 * Returns no secret values -- only whether keys are set and their length.
 */
app.get("/api/diagnostics", async (req, res) => {
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();

  const report: any = {
    runtime: {
      node: process.version,
      platform: `${process.platform}/${process.arch}`,
      nodeEnv: process.env.NODE_ENV || "(unset)",
      port: process.env.PORT || "(unset -- server.ts falls back to 3000)",
    },
    // Only whether each key is set. The key prefix, the names of every
    // KEY/TOKEN/SECRET variable on the host and the server's file paths used to
    // be listed here; none of that should leave the server.
    keys: {
      GEMINI_API_KEY: describeKey(process.env.GEMINI_API_KEY),
      OPENROUTER_API_KEY: describeKey(process.env.OPENROUTER_API_KEY),
      OPENROUTER_MODEL: process.env.OPENROUTER_MODEL || "(unset)",
      GOOGLE_API_KEY: describeKey(process.env.GOOGLE_API_KEY),
      APP_PASSWORD: process.env.APP_PASSWORD?.trim() ? "set" : "unset",
    },
    storage: {
      exists: fs.existsSync(DB_FILE),
      sizeBytes: fs.existsSync(DB_FILE) ? fs.statSync(DB_FILE).size : 0,
      note: "A managed host has an ephemeral filesystem: this resets on redeploy.",
    },
  };

  report.egress = await probeEgress();

  if (geminiKey) {
    try {
      const models = await listGeminiModels(geminiKey);
      report.geminiModels = {
        embeddingCapable: models.embedding,
        generationCapable: models.generation,
        totalListed: models.all.length,
      };
      // Probe the model the code currently hard-codes, plus whatever the API
      // says is actually available.
      const candidates = [EMBEDDING_MODEL, ...models.embedding.slice(0, 3)].filter(
        (m, i, self) => m && self.indexOf(m) === i
      );
      report.embeddingProbes = [];
      for (const m of candidates) {
        report.embeddingProbes.push(await probeEmbeddingModel(geminiKey, m));
      }
      // Does the chosen model honour a smaller vector? At 3072 floats a
      // document is ~24KB of JSON; at 768 it is ~6KB. Worth knowing before
      // committing to a storage size.
      const primary = models.embedding[0];
      if (primary) {
        report.dimensionOptions = [];
        for (const d of [768, 1536]) {
          report.dimensionOptions.push(await probeEmbeddingModel(geminiKey, primary, d));
        }
      }
    } catch (err) {
      report.geminiModels = { error: err instanceof Error ? err.message : String(err) };
    }
  } else {
    report.geminiModels = { error: "GEMINI_API_KEY is not set in this environment" };
  }

  // OpenRouter's free embedding models, if a key is available. Their vector
  // size is not published anywhere, so measuring is the only way to compare
  // them against gemini-embedding-001 (3072 dims, ~24KB per document).
  const orKey = (getAIRequestKeys(req).openRouterKey || "").trim();
  if (orKey) {
    report.openRouterEmbeddingProbes = [];
    for (const m of OPENROUTER_EMBEDDING_CANDIDATES) {
      report.openRouterEmbeddingProbes.push(await probeOpenRouterEmbedding(orKey, m));
    }
  } else {
    report.openRouterEmbeddingProbes =
      "OPENROUTER_API_KEY が未設定のため未計測。AI設定でキーを保存してから再実行すると、無料埋め込みモデルの次元数を測定します。";
  }

  res.setHeader("Cache-Control", "no-store");
  return res.json(report);
});

app.post("/api/checkAiStatus", async (req, res) => {
  try {
    const aiKeys = getAIRequestKeys(req);
    const hasOpenRouter = Boolean(aiKeys.openRouterKey);
    const hasGemini = Boolean(process.env.GEMINI_API_KEY);

    if (aiKeys.openRouterKey) {
      const targetModel = aiKeys.openRouterModel || "google/gemma-4-31b-it:free";
      try {
        console.log(`[AI Status Check] Testing OpenRouter model strictly: ${targetModel}`);
        const testText = await callOpenRouter(
          `Respond with json: {"status": "ok", "message": "Connection successful"}`,
          aiKeys.openRouterKey,
          targetModel,
          true
        );
        return res.json({ ok: true, provider: "openrouter", model: targetModel, text: testText });
      } catch (err: any) {
        // A raw 404 from OpenRouter does not say whether the key is wrong or
        // the model simply does not exist. Check the public catalogue so the
        // message names the actual problem.
        const check = await checkOpenRouterModel(targetModel);
        const error = check.exists
          ? err.message
          : `モデル "${targetModel}" は OpenRouter に存在しません。` +
            (check.suggestions.length
              ? ` 利用可能な無料モデル(JSON対応): ${check.suggestions.join(", ")}`
              : "");
        return res.status(400).json({
          ok: false,
          provider: "openrouter",
          model: targetModel,
          modelExists: check.exists,
          suggestions: check.suggestions,
          error,
        });
      }
    } else if (hasGemini) {
      const result = await generateAIText("Hello", { ...aiKeys, jsonMode: false });
      return res.json({ ok: Boolean(result.text), provider: result.provider });
    }

    return res.json({ ok: true, provider: "demo" });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 1. POST /api/generateKnowledge (Anti-Anchoring 2-Pass Generation)
app.post("/api/generateKnowledge", async (req, res) => {
  try {
    const { topic, domain = "D1", tags = [], difficulty = 2, sourceSession = "S001", uid = "user-saa-main" } = req.body;
    if (!topic || !domain) {
      return res.status(400).json({ error: "Missing required fields: topic, domain" });
    }

    const aiKeys = getAIRequestKeys(req);

    // Step 0 & 1: Sample single seed & target service
    const sampleIndustry = "オンライン決済・フィンテック";
    const sampleTrigger = "アクセス急増による504タイムアウト発生と10,000 TPS要求";
    const sampleConstraint = "運用オーバーヘッド最小化かつRTO 5分/RPO 1分";
    const sampleTech = "Amazon DynamoDB";
    const nonce = Math.floor(Math.random() * 1000000);

    const singleSeed = `業界ヒント:${sampleIndustry} / きっかけ:${sampleTrigger} / 制約ヒント:${sampleConstraint} / 技術:${sampleTech} / nonce:${nonce}`;

    // Pass 1: Scenario Generation (Placeholder XXX, No specific service names)
    const pass1Prompt = `<role>You are an expert AWS SAA-C03 exam scenario author.</role>
<negative_anchor>Prohibited: EC2+ALB+RDS Multi-AZ as answer</negative_anchor>
<input_seed>${singleSeed}</input_seed>
<rule>
- input_seed is hint only. Do NOT copy verbatim. Paraphrase to different company name and numbers.
- Do NOT generate or include specific AWS service names (e.g. do not say AWS Lambda, Amazon S3, DynamoDB, RDS).
- Use generic placeholder XXX for any required AWS component or service.
- Focus purely on company background, business problem, performance or security constraints, and operational requirements.
</rule>

Write a realistic Japanese SAA-C03 scenario background using generic XXX placeholders for AWS services.`;

    const pass1Result = await generateAIText(pass1Prompt, { ...aiKeys, jsonMode: false, temperature: 0.7 });
    let scenarioFacts = (pass1Result.text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

    if (!scenarioFacts) {
      scenarioFacts = `ある大阪のB2B企業では、急激なユーザー増加に伴いトランザクション処理の遅延が問題となっています。ピーク時に10,000 TPSの書き込みスループットを処理しつつ、単一障害点(SPOF)を排除した自動スケーリング構成(XXX)への刷新が必要です。`;
    }

    // Pass 2: Question & MCQ Generation (Injecting required_service)
    const pass2Prompt = `<scenario_facts>
${scenarioFacts}
</scenario_facts>

<required_service>
Main target technology: ${sampleTech}
Replace XXX placeholders in scenario_facts with appropriate architecture, centering around ${sampleTech}.
</required_service>

<distractor_rules>
- All 4 choices must belong to the SAME functional category as ${sampleTech}.
- Each choice should be detailed and roughly 28 to 35 words long.
- Option A (or one distractor) must represent a Security/IAM violation if incorrect.
- Option B (or one distractor) must represent a Reliability/DR flaw if incorrect.
- Option C (or one distractor) must represent a Cost-Inefficiency flaw if incorrect.
- The correct choice MUST NOT be strictly the longest choice among options.
</distractor_rules>

Output JSON only: {"question": "", "choices": ["", "", "", ""], "correctAnswer": 0, "explanation": "", "trapNote": ""}`;

    const pass2Result = await generateAIText(pass2Prompt, { ...aiKeys, jsonMode: true, temperature: 0.4 });

    let problem: any = null;
    let embedding: number[] = [];

    if (pass2Result.text) {
      try {
        problem = safeParseJSON(pass2Result.text);
      } catch (parseErr) {
        console.warn("Failed to parse AI output in generateKnowledge:", parseErr);
        problem = null;
      }
    }

    // A structurally invalid question is treated the same as no question at
    // all, so it falls through to the well-formed fallback below instead of
    // being handed to the client for saving.
    if (problem) {
      const mcq = validateMCQ(problem);
      if (!mcq.ok) {
        console.warn(`Discarding malformed AI question in generateKnowledge: ${mcq.reason}`);
        problem = null;
      }
    }

    if (!problem) {
      problem = {
        question: `【演習生成】${topic}に関するSAA-C03シナリオ問題。${domain}要件を満たすアーキテクチャ設計を求めています。`,
        choices: [
          `最適解: ${sampleTech}を利用し要件を満たす`,
          `誤答A: セキュリティ要件を満たさない構成`,
          `誤答B: 可用性が低い構成`,
          `誤答C: コストが高すぎる構成`
        ],
        correctAnswer: 0,
        explanation: `${topic}における最適なAWSベストプラクティスに基づいた解説です。`,
        trapNote: `【Trapポイント】: ${sampleTech}に関する混同ポイント。`,
      };
    }

    problem.domain = domain || "D1";
    problem.tags = tags || ["T01"];
    problem.difficulty = difficulty || 2;
    problem.sourceSession = sourceSession || "S001";
    problem.requiredService = sampleTech;

    const embedText = `${problem.question}\n${problem.explanation}\n${problem.trapNote}\nDomain:${domain}`;
    const generated = await getEmbedding(embedText);
    embedding = generated.values;

    return res.json({
      problem,
      embedding,
      // Round-tripped through the client and back into saveKnowledge so the
      // stored vector is labelled with how it was actually produced.
      embeddingKind: generated.kind,
      providerUsed: pass2Result.provider,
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
    const { uid = "demo-user", problem, embedding, embeddingKind, domain, tags, difficulty, sourceSession } = req.body;
    if (!problem || !embedding) {
      return res.status(400).json({ error: "Missing required fields: problem, embedding" });
    }
    // Older clients omit embeddingKind; those vectors came from the dummy path.
    const incoming: GeneratedEmbedding = {
      values: embedding,
      kind: embeddingKind === EMBEDDING_MODEL ? EMBEDDING_MODEL : "dummy",
    };

    // Refuse to persist a question whose recorded answer cannot be trusted.
    const validation = validateMCQ(problem);
    if (!validation.ok) {
      return res.status(400).json({ error: `問題の形式が不正なため保存できません: ${validation.reason}` });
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
    let comparedCount = 0;

    for (const item of existingList) {
      // Items embedded a different way are skipped rather than scored -- see
      // comparableSimilarity().
      const score = comparableSimilarity(incoming, item);
      if (score === null) continue;
      comparedCount++;
      if (score > maxSimilarity) {
        maxSimilarity = score;
        similarId = item.id;
      }
    }
    if (comparedCount < existingList.length) {
      console.warn(
        `Dedup for ${uid}: compared ${comparedCount}/${existingList.length} items ` +
          `(the rest were embedded with a different generator).`
      );
    }

    const roundedScore = Math.round(maxSimilarity * 1000) / 1000;

    // Thresholds come from src/shared/thresholds.ts so the server, the client
    // and functions/ cannot drift apart again.
    if (maxSimilarity >= THRESHOLDS.SIMILARITY_BLOCK) {
      return res.status(409).json({
        duplicate: true,
        message: `重複ブロック: 既存ナレッジ(${similarId})と類似度 ${roundedScore} (閾値 ${THRESHOLDS.SIMILARITY_BLOCK}以上) です。`,
        similarId,
        similarityScore: roundedScore,
      });
    }

    const warning = maxSimilarity >= THRESHOLDS.SIMILARITY_WARN
      ? `警告: 既存ナレッジ(${similarId})と類似しています (類似度: ${roundedScore})`
      : null;

    const knowledgeId = `Q-2026-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;

    const newDoc: KnowledgeDoc = {
      id: knowledgeId,
      uid,
      question: validation.value!.question,
      choices: validation.value!.choices,
      correctAnswer: validation.value!.correctAnswer,
      explanation: problem.explanation || "",
      trapNote: problem.trapNote || "",
      domain: domain || problem.domain || "D1",
      tags: tags || problem.tags || [],
      difficulty: difficulty || problem.difficulty || 2,
      sourceSession: sourceSession || problem.sourceSession || "S001",
      embedding,
      embeddingKind: incoming.kind,
      stats: {
        attempts: 0,
        correctCount: 0,
        totalTimeSec: 0,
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

    // Same generator the documents were embedded with -- see getEmbedding().
    let queryEmbedding: GeneratedEmbedding | null = null;
    if (query && query.trim().length > 0) {
      queryEmbedding = await getEmbedding(query.trim());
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

    // null means "not comparable" (the item was embedded with a different
    // generator), which is distinct from a genuine score of 0.
    const results = filtered.map((item) => {
      const score = queryEmbedding ? comparableSimilarity(queryEmbedding, item) : null;
      return {
        ...item,
        similarityScore: score === null ? null : Math.round(score * 1000) / 1000,
      };
    });

    if (sort === "correctRateAsc") {
      results.sort((a, b) => a.stats.correctRate - b.stats.correctRate);
    } else if (sort === "newest") {
      results.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } else if (queryEmbedding) {
      // Unscored items sort last rather than as if they scored zero.
      results.sort((a, b) => (b.similarityScore ?? -1) - (a.similarityScore ?? -1));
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

    const updatedStats = updateStats(current.stats, userResult);
    const newAttempts = updatedStats.attempts;
    const newRate = updatedStats.correctRate;
    const newConfHistory = updatedStats.confidenceHistory;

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
          const parsed = safeParseJSON(aiRes.text);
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

interface DailyQueueItem {
  sessionId: string;
  type: "new" | "review";
  theme: string;
  domain: string;
  tag: string;
  interval: string;
  confidence: string;
  isDone: boolean;
  status: string;
}

/**
 * 本日のキュー本体。/api/generateSessionQueue と、まとめて事前生成する
 * バックグラウンドジョブが共有する。
 *
 * The job must prepare material for exactly the sessions the learner will be
 * shown, so it reads the queue from here rather than re-deriving "today's
 * sessions" -- the kind of second definition that has drifted before.
 */
function resolveDailyQueue(
  uid: string,
  targetPace: string,
  forceRegenerate: boolean
): { queue: DailyQueueItem[]; numNew: number; numReview: number; queueDate: string } {
  {
    const userProgressMap: Record<string, UserProgressDoc> = {};
    for (const [key, val] of inMemoryProgress.entries()) {
      if (val.uid === uid) {
        userProgressMap[val.sessionId] = val;
      }
    }

    const todayDateStr = todayJst();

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
      // The catalog comes from src/shared/curriculum.ts, which the client also
      // uses. This block used to build its own with a 3-theme rotation while
      // the client used 5, so the queue and the curriculum browser disagreed
      // about what a session covers from S005 onward.
      const sessionCatalog = ALL_250_SESSIONS;

      // 1. 復習対象選定 (完了済みセッションの中から評価が低い順 & 定期サイクルで抽出)
      const reviewCandidates = sessionCatalog.filter((s) => userProgressMap[s.id] && userProgressMap[s.id].status === "done");
      reviewCandidates.sort((a, b) => {
        const confA = userProgressMap[a.id]?.confidence === "△" ? 0 : userProgressMap[a.id]?.confidence === "○" ? 1 : 2;
        const confB = userProgressMap[b.id]?.confidence === "△" ? 0 : userProgressMap[b.id]?.confidence === "○" ? 1 : 2;
        return confA - confB;
      });

      const reviewQueue = reviewCandidates.slice(0, numReview).map((item) => {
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

      // There is deliberately no padding here. A hard-coded list (S022, S001,
      // S004, S080) used to top the review queue up to numReview, which
      // presented never-studied sessions as "review, confidence ○" and
      // persisted that claim into the saved queue. Its metadata was invented
      // too -- it called S022 D2/T02 while the catalog generates it as D1/T03.
      // With nothing studied yet the review queue is simply empty.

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
    const queue: DailyQueueItem[] = baseQueue.map((item) => {
      const prog = userProgressMap[item.sessionId];
      const isDone = prog?.status === "done";
      return {
        ...item,
        isDone,
        status: prog?.status || "unlearned",
        confidence: prog?.confidence || item.confidence || "未学習",
      };
    });

    return { queue, numNew, numReview, queueDate: todayDateStr };
  }
}

// 7. POST /api/generateSessionQueue (A4 忘却曲線キュー自動生成 & A5 継続支援データ)
app.post("/api/generateSessionQueue", async (req, res) => {
  try {
    const { uid = "demo-user", targetPace = "standard", forceRegenerate = false } = req.body;

    const { queue, numNew, numReview, queueDate } = resolveDailyQueue(uid, targetPace, forceRegenerate);

    const newItems = queue.filter((q) => q.type === "new");
    const completedNewCount = newItems.filter((q) => q.isDone).length;
    const totalNewCount = newItems.length;

    const reviewItems = queue.filter((q) => q.type === "review");
    const completedReviewCount = reviewItems.filter((q) => q.isDone).length;
    const totalReviewCount = reviewItems.length;

    // ヒートマップとストリーク算出 (実ログのみ。ダミー補完は行わない)
    // Log timestamps are UTC ISO strings, so they must be converted rather than
    // sliced -- slicing put 00:00-09:00 JST activity on the previous day.
    const HEATMAP_DAYS = 60;
    const userLogs = inMemoryLogs.filter((l) => l.uid === uid);
    const logDates = userLogs.map((l) => toJstDateString(l.timestamp));
    const windowDates = recentJstDates(HEATMAP_DAYS);

    const { heatMapData, streakCount } = computeHeatmapAndStreak(logDates, windowDates);

    return res.json({
      targetPace,
      queueDate,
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

// セッション解説（ガイド）の生成・キャッシュ本体。
// ルートハンドラと、クイズ生成時の「重要内容」取得の両方から使う。
async function ensureSessionGuide(params: {
  sessionId: string;
  theme: string;
  domain?: string;
  tag?: string;
  uid?: string;
  forceRegenerate?: boolean;
  aiKeys: { openRouterKey: string; openRouterModel: string };
}): Promise<{
  guide: any;
  isAiGenerated: boolean;
  isCached: boolean;
  knowledgeId: string;
  /** True when generation was blocked by the AI request budget, not by content. */
  limitReached?: boolean;
}> {
  const { sessionId, theme, domain = "D1", tag = "T01", uid = "demo-user", forceRegenerate = false, aiKeys } = params;
  {
    const guideDocId = `GUIDE-${sessionId}`;

    // 1. キャッシュチェック (forceRegenerate が false の場合)
    // A stored fallback guide counts as a miss, so a transient AI outage does
    // not pin this session to the boilerplate forever. Because
    // buildGuideContext() returns "" for a fallback, a cached one would leave
    // every future quiz for this session generated with no source material --
    // and nothing would ever retry it.
    if (!forceRegenerate) {
      const cachedDoc = inMemoryKnowledge.get(guideDocId);
      if (cachedDoc && cachedDoc.type === "guide" && cachedDoc.guide && !isFallbackGuide(cachedDoc.guide)) {
        return {
          guide: cachedDoc.guide,
          isAiGenerated: cachedDoc.guide.isAiGenerated !== false,
          isCached: true,
          knowledgeId: cachedDoc.id,
        };
      }
    }

    let guide: any = null;
    let isAiGenerated = false;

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
        guide = safeParseJSON(aiRes.text);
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

    // 定型フォールバックのガイドは汎用文言（可用性/KMS/コスト）を含むため、
    // クイズ生成の土台に使わないようフラグを残す。
    guide.isAiGenerated = isAiGenerated;

    // 2. ナレッジノート（`inMemoryKnowledge`）へ自動保存・キャッシュ更新
    // Only real AI output is persisted. The fallback is still returned so the
    // user sees something, but storing it would make the degradation permanent
    // (see the cache check above).
    if (!isAiGenerated) {
      console.warn(`Guide for ${sessionId} fell back to boilerplate; not caching so it can be retried.`);
      return {
        guide,
        isAiGenerated: false,
        isCached: false,
        knowledgeId: guideDocId,
        limitReached: aiRes.limitReached,
      };
    }

    const nowIso = new Date().toISOString();
    const existingDoc = inMemoryKnowledge.get(guideDocId);
    const guideEmbedding = await getEmbedding(`${theme} ${sessionId} ${tag} ${domain} 解説`);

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
      embedding: guideEmbedding.values,
      embeddingKind: guideEmbedding.kind,
      // A guide is not answered, so these counters just track regenerations;
      // correctCount tracks attempts to keep the derived rate at 1.0.
      stats: {
        attempts: (existingDoc?.stats?.attempts || 0) + 1,
        correctCount: (existingDoc?.stats?.attempts || 0) + 1,
        totalTimeSec: 0,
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

    return { guide, isAiGenerated, isCached: false, knowledgeId: guideDocId };
  }
}

app.post("/api/generate-session-guide", async (req, res) => {
  try {
    const { sessionId, theme, domain = "D1", tag = "T01", forceRegenerate = false, uid = "demo-user" } = req.body;
    if (!sessionId) {
      return res.status(400).json({ error: "Missing sessionId" });
    }
    // theme is optional now: the shared catalog knows what each session covers.
    const resolvedTheme = theme || getSession(sessionId)?.theme;
    if (!resolvedTheme) {
      return res.status(400).json({ error: `Unknown sessionId "${sessionId}" and no theme supplied` });
    }

    const result = await ensureSessionGuide({
      sessionId,
      theme: resolvedTheme,
      domain,
      tag,
      uid,
      forceRegenerate,
      aiKeys: getAIRequestKeys(req),
    });

    return res.json({
      success: true,
      isAiGenerated: result.isAiGenerated,
      isCached: result.isCached,
      guide: result.guide,
      knowledgeId: result.knowledgeId,
    });
  } catch (error: any) {
    console.error("Error in generateSessionGuide:", error);
    return res.status(500).json({ error: error.message || "Failed to generate session guide" });
  }
});

// ---- セッションクイズ生成ヘルパー ----

// "[S001] IAMポリシー評価論理(明示的Deny優先) (Step 2)" → "IAMポリシー評価論理(明示的Deny優先)"
// セッションIDやStep番号は出題内容に無関係なノイズなので落とす。
function extractCoreTheme(theme: string): string {
  return (theme || "")
    .replace(/^\s*\[[^\]]*\]\s*/, "")
    .replace(/\s*[（(]\s*Step\s*\d+\s*[)）]\s*$/i, "")
    .trim();
}

// テーマ照合に使えない汎用語（これらが一致しても「テーマを扱った」ことにはならない）
const GENERIC_THEME_WORDS = new Set([
  "基本", "基礎", "設計", "構成", "設定", "管理", "比較", "特徴", "選定", "戦略",
  "最適", "最適化", "対策", "検証", "統合", "処理", "制限", "手順", "自動", "標準",
  "作成", "運用", "方式", "機能", "利用", "適用", "確認", "全体", "以内", "パターン",
]);

// コアテーマから「この問題は本当にテーマを扱っているか」を判定するためのキーワードを取り出す。
// 英字トークン(サービス名/略語)が最も信頼できる指標なので、あればそれを優先する。
function extractThemeKeywords(coreTheme: string): { primary: string[]; secondary: string[] } {
  const latin = (coreTheme.match(/[A-Za-z][A-Za-z0-9.\-]{1,}/g) || [])
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !/^(vs|the|and|for|step)$/i.test(t));
  const katakana = (coreTheme.match(/[ァ-ヶー]{3,}/g) || []).filter((t) => !GENERIC_THEME_WORDS.has(t));
  const kanji = (coreTheme.match(/[一-龠]{2,}/g) || []).filter((t) => !GENERIC_THEME_WORDS.has(t));
  const secondary = Array.from(new Set([...katakana, ...kanji]));
  return { primary: Array.from(new Set(latin)), secondary };
}

// 生成された問題がテーマから逸脱していないかを判定する。
// 英字キーワードがあるテーマではそれが本文に出てこない問題を弾き、
// 無いテーマではカタカナ/漢字キーワードで代替判定する。
function isOnThemeQuestion(q: any, kw: { primary: string[]; secondary: string[] }): boolean {
  const text = `${q?.question || ""} ${(q?.choices || []).join(" ")} ${q?.explanation || ""} ${q?.focus || ""}`;
  if (!text.trim()) return false;
  const lower = text.toLowerCase();
  if (kw.primary.length > 0) {
    if (kw.primary.some((k) => lower.includes(k.toLowerCase()))) return true;
    // 英字キーワードが無くても、カタカナ/漢字キーワードで明確にテーマを扱っていればOK
    return kw.secondary.some((k) => text.includes(k));
  }
  if (kw.secondary.length > 0) return kw.secondary.some((k) => text.includes(k));
  return true; // キーワードを抽出できないテーマでは判定しない
}

// AI生成に失敗したときの定型ガイド（可用性/KMS/コストの決まり文句を含む）は
// 出題の土台にすると必ず同じパターンの問題になるため、素材として使わない。
function isFallbackGuide(guide: any): boolean {
  if (!guide) return true;
  if (guide.isAiGenerated === false) return true;
  return typeof guide.summary30Sec === "string" && guide.summary30Sec.startsWith("【直感概要】");
}

function clip(text: any, max: number): string {
  const s = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

// セッションの解説資料（ガイド）から、出題の土台となる論点だけを抜き出す。
function buildGuideContext(guide: any): string {
  if (isFallbackGuide(guide)) return "";
  const parts: string[] = [];
  if (guide.summary30Sec) parts.push(`■ このセッションの要点\n${clip(guide.summary30Sec, 400)}`);
  if (Array.isArray(guide.keyCheckpoints) && guide.keyCheckpoints.length > 0) {
    parts.push(
      `■ 試験前チェックポイント（重要論点）\n` +
        guide.keyCheckpoints.slice(0, 6).map((c: any, i: number) => `${i + 1}. ${clip(c, 200)}`).join("\n")
    );
  }
  if (Array.isArray(guide.comparisonTable) && guide.comparisonTable.length > 0) {
    parts.push(
      `■ 比較・判断の決め手\n` +
        guide.comparisonTable
          .slice(0, 6)
          .map((r: any) => `・${clip(r?.feature, 60)}: ${clip(r?.itemA, 80)} / ${clip(r?.itemB, 80)} → ${clip(r?.judgment, 120)}`)
          .join("\n")
    );
  }
  if (guide.trapNote) parts.push(`■ 罠ポイント\n${clip(guide.trapNote, 400)}`);
  return parts.join("\n\n");
}

// セッション3問クイズの取得・生成本体。
// ルートハンドラと、まとめて事前生成するバックグラウンドジョブの両方から使う。
async function ensureSessionQuiz(params: {
  sessionId: string;
  theme?: string;
  domain?: string;
  tag?: string;
  numQuestions?: number;
  forceRegenerate?: boolean;
  uid?: string;
  aiKeys: { openRouterKey: string; openRouterModel: string };
}): Promise<{
  sessionId: string;
  theme?: string;
  domain: string;
  tag: string;
  createdNew: boolean;
  questions: KnowledgeDoc[];
  /**
   * How many of `questions` actually came from the AI. The rest are the
   * boilerplate fallbacks, which exist so the screen is never empty but are not
   * study material worth reporting as prepared.
   */
  aiGeneratedCount?: number;
  /** True when generation was blocked by the AI request budget, not by content. */
  limitReached?: boolean;
}> {
  {
    const {
      sessionId,
      theme,
      domain = "D1",
      tag = "T01",
      numQuestions = 3,
      forceRegenerate = false,
      uid = "demo-user",
      aiKeys,
    } = params;

    // Clear old questions for this session if forceRegenerate is requested
    // （作り直し時は、直前に出した問題を「避けるべき出題」としてAIに伝えるため控えておく）
    const previousQuestionNotes: string[] = [];
    if (forceRegenerate) {
      const keysToDelete: string[] = [];
      inMemoryKnowledge.forEach((doc, key) => {
        if (doc.uid === uid && doc.sourceSession === sessionId && doc.type !== "guide") {
          keysToDelete.push(key);
          if (doc.question) previousQuestionNotes.push(clip(doc.question, 80));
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
      return {
        sessionId,
        theme: theme || existingForSession[0].question,
        domain: domain || existingForSession[0].domain,
        tag: tag || existingForSession[0].tags?.[0] || "T01",
        createdNew: false,
        questions: existingForSession,
      };
    }

    // Generate new distinct, high-quality questions using AI (OpenRouter or Gemini)
    // Fall back to the canonical theme for this session rather than a generic
    // string -- "AWSアーキテクチャ設計" as a prompt subject produces questions
    // about nothing in particular.
    const rawTheme = theme || getSession(sessionId)?.theme || "AWSアーキテクチャ設計";
    const coreTheme = extractCoreTheme(rawTheme) || rawTheme;
    const themeKw = extractThemeKeywords(coreTheme);

    // このセッションの解説資料（＝重要内容）を出題の土台にする。
    // 土台が無いまま生成させると、AIは可用性/KMS暗号化/コスト最適化という
    // 汎用3点セットに落ちてしまうため、未生成なら先にガイドを作ってから出題する。
    let guideContext = "";
    let limitReached = false;
    try {
      const guideResult = await ensureSessionGuide({ sessionId, theme: rawTheme, domain, tag, uid, aiKeys });
      guideContext = buildGuideContext(guideResult.guide);
      limitReached = limitReached || !!guideResult.limitReached;
    } catch (err) {
      console.warn("Failed to prepare session guide for quiz grounding:", err);
    }

    const n = numQuestions;
    const buildQuizPrompt = (rejectedNotes: string[]) => `あなたはAWS認定ソリューションアーキテクト – アソシエイト (SAA-C03) のトップ試験作成委員です。
以下のセッションの「重要内容」から、本番試験と同等レベルの実務シナリオ問題（選択肢4つ、正解1つ）を【互いに重複しない異なる論点で${n}問】作成してください。

【セッション情報】
- セッションID: ${sessionId}
- 学習テーマ（出題範囲そのもの）: ${coreTheme}
- ドメイン: ${domain} / タグ: ${tag}

【出題の土台 = このセッションの重要内容】
${guideContext || `（解説資料が未生成です。「${coreTheme}」そのものの核心的な仕様・判断基準・混同しやすい対向機能から出題してください。）`}

【必須要件】
1. **出題範囲の固定（絶対要件）**:
   - ${n}問すべて「${coreTheme}」そのものを主題にしてください。上の「重要内容」に書かれている論点から出題するのが原則です。
   - 「重要内容」に書かれていない話題を主題にしてはいけません。
2. **論点の割り当て（同一パターンの禁止）**:
   - ${n}問はそれぞれ別々の論点を担当してください（例: 仕様・挙動の理解／設定・運用上の判断／混同しやすい対向機能との比較選定／障害・エッジケース時の挙動）。
   - 各問の "focus" に、その問が扱う論点を15文字程度で書いてください。${n}問の "focus" は必ず異なる内容にしてください。
3. **禁止パターン（最重要・違反したら作り直し）**:
   - 「マルチAZ/可用性設計」「KMSによる暗号化・キー管理」「コスト最適化(RI/Savings Plans/ストレージクラス)」を問題の主題にすることは、「${coreTheme}」がまさにその話題である場合を除き【厳禁】です。
   - ${n}問が「可用性の問題／セキュリティ(暗号化)の問題／コストの問題」の3点セットになるのは典型的な失敗です。絶対に避けてください。
   - これらの観点は、テーマの論点を問うための背景条件として触れるのは構いませんが、正解の分かれ目にしてはいけません。
4. **問題文の質**:
   - 「〇〇とは何か」のような一問一答は【厳禁】。具体的な企業シナリオと制約条件（要件・規模・運用体制など）を含めてください。
5. **選択肢の質**:
   - 4つとも「${coreTheme}」に関係する具体的なAWSサービス名・設定・手順の技術文章にしてください。明らかに不適切なダミーではなく、本番同様の紛らわしい誤答にしてください。
   - 正解(correctAnswer: 0〜3)の位置は${n}問でバラバラにしてください。
${previousQuestionNotes.length > 0 ? `\n【このセッションで既に出題済み（作り直し要求のため、同じ論点・同じ切り口は禁止）】\n${previousQuestionNotes.slice(0, 6).map((p) => `- ${p}`).join("\n")}\n` : ""}${rejectedNotes.length > 0 ? `\n【前回の生成で却下された問題（同じ轍を踏まないこと）】\n${rejectedNotes.map((r) => `- ${r}`).join("\n")}\n上記はテーマ「${coreTheme}」から逸脱している、または重複していたため却下されました。今回は必ず「${coreTheme}」自体を主題にしてください。\n` : ""}
必ず以下のJSON配列形式のみで出力してください（マークダウンや余計な解説文は不要）:
[
  {
    "question": "【実務シナリオ問1】...",
    "choices": ["選択肢A", "選択肢B", "選択肢C", "選択肢D"],
    "correctAnswer": 1,
    "focus": "この問が問う論点",
    "explanation": "なぜ正解か / なぜ他が不正解か",
    "trapNote": "..."
  }
]
（上記の形式で${n}問ぶんの要素を持つ配列を返してください）`;

    // 重複・テーマ逸脱を弾きながら、必要なら1回だけ作り直させる
    const uniqueQuestions: any[] = [];
    const seenQuestionTexts = new Set<string>();
    const seenFocuses = new Set<string>();
    const rejectedNotes: string[] = [];

    for (let attempt = 0; attempt < 2 && uniqueQuestions.length < n; attempt++) {
      let generatedQuestions: any[] = [];
      const aiRes = await generateAIText(buildQuizPrompt(rejectedNotes), {
        ...aiKeys,
        jsonMode: true,
        temperature: 0.7,
      });
      limitReached = limitReached || !!aiRes.limitReached;
      if (!aiRes.text) break; // AI利用不可 → フォールバックへ
      try {
        const parsed = safeParseJSON(aiRes.text);
        if (Array.isArray(parsed)) generatedQuestions = parsed;
        else if (Array.isArray(parsed?.questions)) generatedQuestions = parsed.questions;
      } catch (err) {
        console.warn("Quiz JSON parse failed, falling back to dynamic generator:", err);
        break;
      }

      for (const q of generatedQuestions) {
        if (!q || !q.question) continue;
        // Structural check first: a question with a bad answer index can never
        // be salvaged by the theme/duplicate filters below.
        const mcq = validateMCQ(q);
        if (!mcq.ok) {
          rejectedNotes.push(`形式不正(${mcq.reason}): ${clip(q.question, 50)}`);
          continue;
        }
        const normalizedText = q.question.replace(/\s+/g, "").slice(0, 40);
        if (seenQuestionTexts.has(normalizedText)) {
          rejectedNotes.push(`重複: ${clip(q.question, 60)}`);
          continue;
        }
        const normalizedFocus = (q.focus || "").replace(/\s+/g, "");
        if (normalizedFocus && seenFocuses.has(normalizedFocus)) {
          rejectedNotes.push(`論点が他問と同じ(${clip(q.focus, 30)}): ${clip(q.question, 50)}`);
          continue;
        }
        if (!isOnThemeQuestion(q, themeKw)) {
          rejectedNotes.push(`テーマ「${coreTheme}」から逸脱: ${clip(q.question, 60)}`);
          continue;
        }
        seenQuestionTexts.add(normalizedText);
        if (normalizedFocus) seenFocuses.add(normalizedFocus);
        uniqueQuestions.push(q);
        if (uniqueQuestions.length >= n) break;
      }

      if (rejectedNotes.length === 0) break; // 却下ゼロならリトライ不要
    }

    // If generated questions are fewer than numQuestions, pad with unique fallbacks
    const t = coreTheme;
    // AI生成に失敗した場合の最終フォールバック。特定の固定トピック(可用性/KMS/コスト等)に
    // 決め打ちせず、必ず学習テーマ(${t})自体を主題にする（テーマと無関係な話題を混ぜない）。
    const fallbacks = [
      {
        question: `【${sessionId} 基礎確認】${t} について、AWS公式ドキュメントのベストプラクティスに最も合致する説明・使い方はどれですか？`,
        choices: [
          `${t} の想定ユースケースと制約事項を踏まえ、AWSが推奨する標準的な構成・設定で利用する`,
          `${t} とは無関係な代替サービスに置き換え、要件を無視して構築する`,
          `${t} について要件を確認せず、コストのみを最優先して構成する`,
          `${t} の設定をデフォルトのまま変更せず放置する`
        ],
        correctAnswer: 0,
        explanation: `${t} を扱う際は、AWS公式ドキュメントが示すベストプラクティス（想定ユースケースへの適合、制約事項の理解）に基づいて構成することが重要です。`,
        trapNote: `【Trap注意】: 要件を確認しない構成やデフォルト放置は、SAA試験では不正解の選択肢として頻出します。`
      },
      {
        question: `【${sessionId} 実務シナリオ】ある企業が ${t} を含むアーキテクチャを検討しています。運用負荷を抑えつつ本番要件を満たすには、どのアプローチが適切ですか？`,
        choices: [
          `${t} の設計原則に沿って、マネージド機能や自動化を最大限活用する構成にする`,
          `${t} に関わる作業をすべて手動運用とし、自動化や監視を行わない`,
          `${t} の設定変更を記録・検証せず頻繁に行う`,
          `${t} に関連するAWSサービスを要件に関係なく無効化する`
        ],
        correctAnswer: 0,
        explanation: `${t} を扱う実務シナリオでは、マネージド機能や自動化を活用して運用負荷を下げることがAWSベストプラクティスに合致します。`,
        trapNote: `【Trap注意】: 手動運用や監視・検証の欠如は、運用効率・信頼性の観点で不適切とみなされます。`
      },
      {
        question: `【${sessionId} 比較検討】${t} と混同されやすい代替の設定・サービスがある場合、SAA試験ではどのような判断基準で最適解を選ぶべきですか？`,
        choices: [
          `${t} 固有の仕様・制約と、対向する機能との差分を洗い出し、シナリオの要件に合致する方を選定する`,
          `名前や見た目が似ている選択肢を機械的に選ぶ`,
          `${t} の仕様を確認せず、最も高機能なオプションを常に選ぶ`,
          `過去に使ったことがあるという理由だけで要件に関係なく選ぶ`
        ],
        correctAnswer: 0,
        explanation: `SAA試験では、${t} と対向機能の仕様差（できること・できないこと・制約）を把握し、シナリオの要件に照らして選ぶことが求められます。`,
        trapNote: `【Trap注意】: 表面的な類似性や過去の利用実績のみに基づく選定は典型的な誤答パターンです。`
      }
    ];

    // 何問がAI生成で、何問が定型フォールバックかを分けて持つ。
    // Padding below is boilerplate that mentions no real service behaviour, so
    // reporting it as "3 questions prepared" would tell the learner material
    // exists when it does not.
    const aiGeneratedCount = Math.min(uniqueQuestions.length, numQuestions);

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

    // for...of rather than forEach: getEmbedding() is async, and a callback
    // could not await it.
    const pending = uniqueQuestions.slice(0, numQuestions);
    for (let idx = 0; idx < pending.length; idx++) {
      const q = pending[idx];
      // Everything reaching here has already passed validateMCQ (AI output was
      // gated in the generation loop, fallbacks are well-formed by
      // construction). Re-checking keeps a future edit to either path from
      // silently reintroducing an unanswerable question.
      const mcq = validateMCQ(q);
      if (!mcq.ok) {
        console.warn(`Skipping malformed question for ${sessionId}: ${mcq.reason}`);
        continue;
      }
      const qId = `Q-2026-${sessionId}-${(idx + 1).toString().padStart(3, "0")}-${Math.floor(Math.random() * 1000)}`;
      const embedText = `${q.question} ${q.explanation} ${sessionId} ${theme} ${tag}`;
      const qEmbedding = await getEmbedding(embedText);
      const doc: KnowledgeDoc = {
        id: qId,
        uid,
        type: "problem",
        question: mcq.value!.question,
        choices: mcq.value!.choices,
        correctAnswer: mcq.value!.correctAnswer,
        explanation: q.explanation || "",
        trapNote: q.trapNote || "",
        domain: (domain as "D1" | "D2" | "D3" | "D4") || "D1",
        tags: [tag],
        difficulty: 2,
        sourceSession: sessionId,
        embedding: qEmbedding.values,
        embeddingKind: qEmbedding.kind,
        stats: {
          attempts: 0,
          correctCount: 0,
          totalTimeSec: 0,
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
    }

    saveToDisk();

    return {
      sessionId,
      theme,
      domain,
      tag,
      createdNew: true,
      questions: savedDocs,
      aiGeneratedCount,
      limitReached,
    };
  }
}

// 8. POST /api/getOrCreateSessionQuiz (問題が存在しなければ3問自動生成)
app.post("/api/getOrCreateSessionQuiz", async (req, res) => {
  try {
    const { sessionId, theme, domain = "D1", tag = "T01", numQuestions = 3, forceRegenerate = false, uid = "demo-user" } = req.body;
    if (!sessionId) {
      return res.status(400).json({ error: "Missing required field: sessionId" });
    }

    const result = await ensureSessionQuiz({
      sessionId,
      theme,
      domain,
      tag,
      numQuestions,
      forceRegenerate,
      uid,
      aiKeys: getAIRequestKeys(req),
    });

    return res.json(result);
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

// ---- 8c. 今日の学習・問題のまとめて事前生成（バックグラウンドジョブ） ----

/**
 * 「今日の分をまとめて作る」ボタンの実体。
 *
 * The work is the same ensureSessionGuide() / ensureSessionQuiz() the study
 * screen calls on demand -- this only front-loads it so the 15-minute cycle
 * never waits on the AI. Two properties matter:
 *
 *   - It runs server-side and detached from the request. Closing the tab or
 *     reloading does not stop it; the client polls for state.
 *   - It spends AI requests through openRouterThrottle like everything else,
 *     and stops the moment the day's allowance is gone rather than collecting
 *     429s for the rest of the queue.
 *
 * Anything already generated is reported as "skipped" without an AI call, so
 * pressing the button twice costs nothing.
 */
// One job per user at a time. Deliberately in memory only: a half-finished job
// is not state worth restoring, and everything it produced is already persisted
// as knowledge documents.
const prepJobs: Map<string, PrepJob> = new Map();
const prepCancelRequests: Set<string> = new Set();

/** Whether a usable (AI-generated, non-boilerplate) guide is already cached. */
function hasUsableGuide(sessionId: string): boolean {
  const doc = inMemoryKnowledge.get(`GUIDE-${sessionId}`);
  return !!(doc && doc.type === "guide" && doc.guide && !isFallbackGuide(doc.guide));
}

/** How many questions already exist for a session. */
function countSessionQuestions(uid: string, sessionId: string): number {
  let count = 0;
  inMemoryKnowledge.forEach((doc) => {
    if (doc.uid === uid && doc.sourceSession === sessionId && doc.type !== "guide") count++;
  });
  return count;
}

/**
 * Build the task list for today.
 *
 * Review items only need the guide (the recall phase shows its keyCheckpoints);
 * new items need the guide and the 3-question quiz. Sessions already completed
 * today are left out -- the learner will not be shown them again.
 */
function buildPrepTasks(queue: DailyQueueItem[]): PrepTask[] {
  const pending = queue.filter((item) => !(item.isDone || item.status === "done"));
  const reviews = pending.filter((item) => item.type === "review");
  const news = pending.filter((item) => item.type === "new");

  const tasks: PrepTask[] = [];
  // Ordered the way the learner will meet them: review recall first, then each
  // new session's material.
  for (const item of reviews) {
    tasks.push({ sessionId: item.sessionId, theme: item.theme, kind: "guide", status: "pending" });
  }
  for (const item of news) {
    tasks.push({ sessionId: item.sessionId, theme: item.theme, kind: "guide", status: "pending" });
    tasks.push({ sessionId: item.sessionId, theme: item.theme, kind: "quiz", status: "pending" });
  }
  return tasks;
}

/**
 * Worst-case AI requests for a task list, so the client can warn before
 * starting. A cached guide or an existing quiz costs nothing; quiz generation
 * may take a second pass when the first one is rejected for drifting off theme.
 */
function estimatePrepRequests(tasks: PrepTask[], uid: string): number {
  let total = 0;
  for (const task of tasks) {
    if (task.kind === "guide") {
      if (!hasUsableGuide(task.sessionId)) total += 1;
    } else if (countSessionQuestions(uid, task.sessionId) < 1) {
      total += 2;
    }
  }
  return total;
}

async function runPrepJob(job: PrepJob, aiKeys: { openRouterKey: string; openRouterModel: string }) {
  for (const task of job.tasks) {
    if (prepCancelRequests.has(job.uid)) {
      job.status = "canceled";
      job.message = "中断しました。生成済みの分はそのまま使えます。";
      break;
    }

    task.status = "running";
    try {
      if (task.kind === "guide") {
        const alreadyCached = hasUsableGuide(task.sessionId);
        const meta = getSession(task.sessionId);
        const result = await ensureSessionGuide({
          sessionId: task.sessionId,
          theme: task.theme || meta?.theme || task.sessionId,
          domain: meta?.domain,
          tag: meta?.tag,
          uid: job.uid,
          aiKeys,
        });
        if (result.limitReached) {
          job.limitReached = true;
        }
        if (result.isCached || alreadyCached) {
          task.status = "skipped";
          task.detail = "生成済みの解説を利用";
        } else if (result.isAiGenerated) {
          task.status = "done";
          task.detail = "解説を生成しました";
        } else {
          task.status = "failed";
          task.detail = result.limitReached
            ? "AI利用枠を使い切ったため未生成"
            : "AI生成に失敗しました（学習時に再試行されます）";
        }
      } else {
        const existingCount = countSessionQuestions(job.uid, task.sessionId);
        const meta = getSession(task.sessionId);
        const result = await ensureSessionQuiz({
          sessionId: task.sessionId,
          theme: task.theme || meta?.theme,
          domain: meta?.domain,
          tag: meta?.tag,
          numQuestions: 3,
          uid: job.uid,
          aiKeys,
        });
        if (result.limitReached) {
          job.limitReached = true;
        }
        const aiCount = result.aiGeneratedCount ?? result.questions.length;
        if (!result.createdNew) {
          task.status = "skipped";
          task.detail = `作成済みの ${existingCount} 問を利用`;
        } else if (aiCount === 0) {
          // 定型フォールバックしか無い状態を「作成できた」と報告しない。
          task.status = "failed";
          task.detail = result.limitReached
            ? "AI利用枠を使い切ったため未生成（定型問題で仮置き）"
            : "AI生成に失敗しました（定型問題で仮置き）";
        } else {
          task.status = "done";
          task.detail =
            aiCount < result.questions.length
              ? `${aiCount} 問を作成（残り ${result.questions.length - aiCount} 問は定型）`
              : `${aiCount} 問を作成しました`;
        }
      }
    } catch (err: any) {
      if (err instanceof DailyBudgetExhaustedError) {
        job.limitReached = true;
      }
      task.status = "failed";
      task.detail = err?.message || String(err);
      console.warn(`[PrepJob ${job.id}] ${task.kind} for ${task.sessionId} failed:`, err);
    }

    if (job.limitReached) {
      // Every remaining task would fail the same way. Stop and say so rather
      // than filling the report with identical errors.
      const budget = openRouterThrottle.snapshot();
      job.status = "failed";
      job.message =
        `本日のAI利用枠を使い切ったため中断しました（${budget.used}/${budget.dailyLimit}件）。` +
        `${new Date(budget.resetAtMs).toLocaleString("ja-JP")} 以降に再開できます。`;
      break;
    }
  }

  if (job.status === "running") {
    job.status = "completed";
    const generated = job.tasks.filter((t) => t.status === "done").length;
    const skipped = job.tasks.filter((t) => t.status === "skipped").length;
    const failed = job.tasks.filter((t) => t.status === "failed").length;
    job.message = `完了: 新規生成 ${generated} 件 / 生成済み ${skipped} 件${failed > 0 ? ` / 失敗 ${failed} 件` : ""}`;
  }

  job.finishedAt = new Date().toISOString();
  prepCancelRequests.delete(job.uid);
  console.log(`[PrepJob ${job.id}] ${job.status}: ${job.message || ""}`);
}

function prepJobResponse(job: PrepJob | null) {
  return {
    job,
    budget: openRouterThrottle.snapshot(),
  };
}

// POST /api/prepareDailyContent (今日のキュー分の解説・問題をまとめて先に作る)
app.post("/api/prepareDailyContent", (req, res) => {
  try {
    const { uid = "demo-user", targetPace = "standard" } = req.body;

    const running = prepJobs.get(uid);
    if (running && running.status === "running") {
      // Not an error: the button was pressed again while the job is working, or
      // in a second tab. Hand back the job in progress.
      return res.status(200).json({ ...prepJobResponse(running), alreadyRunning: true });
    }

    // forceRegenerate:false -- the job prepares material for the queue the
    // learner already has, it does not re-pick today's sessions.
    const { queue, queueDate } = resolveDailyQueue(uid, targetPace, false);
    const tasks = buildPrepTasks(queue);

    if (tasks.length === 0) {
      return res.status(200).json({
        ...prepJobResponse(null),
        message: "本日の未消化セッションがありません。",
      });
    }

    const job: PrepJob = {
      id: `PREP-${Date.now()}`,
      uid,
      queueDate,
      status: "running",
      startedAt: new Date().toISOString(),
      estimatedRequests: estimatePrepRequests(tasks, uid),
      tasks,
    };
    prepJobs.set(uid, job);
    prepCancelRequests.delete(uid);

    // Detached on purpose: the response returns now and the work continues in
    // the background. Failures are recorded on the job, which the client polls.
    const aiKeys = getAIRequestKeys(req);
    void runPrepJob(job, aiKeys).catch((err) => {
      job.status = "failed";
      job.message = err?.message || String(err);
      job.finishedAt = new Date().toISOString();
      console.error(`[PrepJob ${job.id}] crashed:`, err);
    });

    return res.status(202).json(prepJobResponse(job));
  } catch (error: any) {
    console.error("Error in prepareDailyContent:", error);
    return res.status(500).json({ error: error.message || "Failed to start daily content preparation" });
  }
});

// GET /api/prepareDailyContentStatus (進行状況のポーリング)
app.get("/api/prepareDailyContentStatus", (req, res) => {
  const uid = (req.query.uid as string) || "demo-user";
  return res.json(prepJobResponse(prepJobs.get(uid) || null));
});

// POST /api/cancelPrepareDailyContent (実行中ジョブの中断要求)
app.post("/api/cancelPrepareDailyContent", (req, res) => {
  const { uid = "demo-user" } = req.body || {};
  const job = prepJobs.get(uid);
  if (!job || job.status !== "running") {
    return res.json({ ...prepJobResponse(job || null), canceled: false });
  }
  // Checked between tasks: a request already in flight is paid for either way,
  // so letting it finish wastes nothing.
  prepCancelRequests.add(uid);
  return res.json({ ...prepJobResponse(job), canceled: true });
});

// NOTE: /api/exportAllData and /api/importAllData used to be defined here as
// well. Express matches the first registration, so this earlier pair shadowed
// the fuller implementations further down -- including the log de-duplication
// that keeps a re-import from doubling every study log. Only the later pair
// remains; do not re-add a second registration for these paths.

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
        questions = safeParseJSON(aiRes.text);
      } catch (e) {
        console.warn("Failed to parse milestone test JSON:", e);
      }
    }

    // The milestone test is answered immediately in the browser, so a bad
    // answer index here grades the learner against a question that has no
    // correct choice. Drop malformed entries and fall back if nothing survives.
    if (Array.isArray(questions)) {
      questions = questions.filter((q: any) => {
        const mcq = validateMCQ(q);
        if (!mcq.ok) {
          console.warn(`Dropping malformed milestone question (#${milestoneId}): ${mcq.reason}`);
        }
        return mcq.ok;
      });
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
    models: Array.from(inMemoryAiModels),
  });
});

app.post("/api/saveAiModel", (req, res) => {
  try {
    const { modelId } = req.body;
    if (modelId && typeof modelId === "string") {
      const trimmed = modelId.trim();
      if (trimmed) {
        inMemoryAiModels.add(trimmed);
        saveToDisk();
      }
    }
    return res.json({
      success: true,
      models: Array.from(inMemoryAiModels),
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

// Import writes straight into the persistent stores, so the payload shape is
// checked before anything is touched. Without this, a malformed entry (e.g. a
// bare string where a [key, value] pair is expected) throws mid-loop and leaves
// the stores half-updated.
const ImportEntryTuple = z.tuple([z.string().min(1), z.looseObject({})]);
const ImportPayloadSchema = z.looseObject({
  knowledge: z.array(ImportEntryTuple).max(50000).optional(),
  progress: z.array(ImportEntryTuple).max(50000).optional(),
  logs: z.array(z.looseObject({ id: z.string().min(1) })).max(200000).optional(),
  aiModels: z.array(z.string()).max(500).optional(),
});

app.post("/api/importAllData", (req, res) => {
  try {
    const parsed = ImportPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({
        error: "Invalid backup payload",
        detail: first ? `${first.path.join(".") || "(root)"}: ${first.message}` : undefined,
      });
    }
    const { knowledge, progress, logs, aiModels } = parsed.data;
    let kCount = 0;
    let pCount = 0;

    if (Array.isArray(knowledge)) {
      knowledge.forEach(([key, val]) => {
        inMemoryKnowledge.set(key, val as unknown as KnowledgeDoc);
        kCount++;
      });
    }

    if (Array.isArray(progress)) {
      progress.forEach(([key, val]) => {
        inMemoryProgress.set(key, val as unknown as UserProgressDoc);
        pCount++;
      });
    }

    if (Array.isArray(logs)) {
      logs.forEach((log) => {
        // Skip ids already present so re-importing a backup cannot double the
        // study history (and with it the heatmap and streak counts).
        if (!inMemoryLogs.some((l) => l.id === log.id)) {
          inMemoryLogs.unshift(log as unknown as StudyLogDoc);
        }
      });
    }

    if (Array.isArray(aiModels)) {
      aiModels.forEach((m) => {
        if (m.trim()) {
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
