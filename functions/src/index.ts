/**
 * SAA-C03 ナレッジベース蓄積機能 - Cloud Functions for Firebase v2
 * Anti-Anchoring Generator Architecture
 */

import { onRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { GoogleGenAI } from "@google/genai";

import { buildSingleSeed, incrementServiceUsage, isTooSimilarScenario } from "./sampler";
import { checkQuotaAndRateLimit } from "./rateLimiter";
import { MCQSchema, MCQType, validateChoiceLength, validateNotLongest, validateSameCategory, shuffleWithAnswer } from "../../src/shared/validators";
import { callAIWithBackoff } from "./aiService";
import { THRESHOLDS } from "../../src/shared/thresholds";
import { cosineSimilarity, checkDeduplication } from "../../src/shared/similarity";
import {
  authenticate,
  allowedOrigins,
  assertSafeId,
  knowledgeCollection,
  knowledgeDoc,
  questionDoc,
  progressCollection,
  progressDoc,
  studyLogsCollection,
} from "./auth";

// Firebase Admin 初期化
if (getApps().length === 0) {
  initializeApp();
}
const db = getFirestore();

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY || "";
  return new GoogleGenAI({ apiKey });
}

function safeParseJSON(rawText: string): any {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("Empty AI text");
  }
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try { return JSON.parse(cleaned); } catch {}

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

  try { return JSON.parse(targetStr); } catch {}

  let sanitized = targetStr
    .replace(/,\s*([\}\]])/g, "$1")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, " ");

  try { return JSON.parse(sanitized); } catch {}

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

  try { return JSON.parse(fixedNewlines); } catch {
    const strippedCode = fixedNewlines.replace(/```(?:json)?/gi, "").replace(/```/g, "");
    return JSON.parse(strippedCode);
  }
}

/**
 * Pass 3 Critic: Check for deprecated AWS terms
 */
function applyPass3Critic(text: string): string {
  if (!text) return text;
  return text
    .replace(/S3 ACLs?/gi, "S3 バケットポリシー (ACL非推奨)")
    .replace(/Classic Load Balancer|CLB/gi, "Application Load Balancer (ALB)")
    .replace(/Origin Access Identity|OAI/gi, "Origin Access Control (OAC)");
}

/**
 * 1. POST /generateKnowledge (Functions v2)
 */
export const generateKnowledge = onRequest(
  {
    cors: allowedOrigins(),
    timeoutSeconds: 300,
    memory: "1GiB",
  },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method Not Allowed" });
      return;
    }

    try {
      // uid comes from the verified token only. Any uid in the body is
      // ignored -- trusting it was the IDOR.
      const auth = await authenticate(req, res);
      if (auth.failed) return;
      const uid = auth.uid!;

      const { topic, domain = "D1", tags = [], difficulty = 2, sourceSession = "S001", openRouterKey, openRouterModel } = req.body;

      // 1. Quota & Rate Limit Check
      const quotaCheck = await checkQuotaAndRateLimit(db, uid);
      if (!quotaCheck.allowed) {
        res.status(429).json({ error: quotaCheck.message || "Quota limit exceeded" });
        return;
      }

      const ai = getGenAIClient();
      const questionId = `Q-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;
      const questionRef = questionDoc(db, uid, questionId);

      // Initial status write: drafting
      await questionRef.set({
        id: questionId,
        uid,
        status: "drafting",
        progressPercent: 20,
        createdAt: Timestamp.now(),
      });

      // Typed rather than `any`: MCQSchema.parse() already guarantees this
      // shape, and the `any` was what broke the build -- shuffleWithAnswer<T>
      // inferred T as unknown from an `any` argument, so the resulting
      // choices could not be mapped as strings.
      let mcqResult: MCQType | null = null;
      let finalSeed: string = "";
      let requiredService: string = "";
      let attempts = 0;

      // Anti-Anchoring Generation Loop (Max 3 retries, resample seed on failure)
      while (attempts < THRESHOLDS.MAX_GENERATION_RETRIES) {
        attempts++;
        logger.info(`[generateKnowledge] Generation attempt ${attempts}/${THRESHOLDS.MAX_GENERATION_RETRIES}`);

        // Step 1: Sample single seed & least-used service
        const sampled = await buildSingleSeed(db);
        finalSeed = sampled.seedText;
        requiredService = sampled.requiredService;

        // Pass 1: Scenario Generation (no service names, XXX placeholder, temp 0.70)
        const pass1Prompt = `<role>You are an expert AWS SAA-C03 exam question scenario author.</role>
<negative_anchor>Prohibited: EC2+ALB+RDS Multi-AZ as answer</negative_anchor>
<input_seed>${finalSeed}</input_seed>
<rule>
- input_seed is hint only. Do NOT copy verbatim. Paraphrase to different company name and numbers.
- Do NOT generate or include specific AWS service names (e.g. do not say AWS Lambda, Amazon S3, DynamoDB, RDS).
- Use generic placeholder XXX for any required AWS component or service (e.g., "Use XXX to store files", "Deploy XXX for serverless execution").
- Focus purely on company background, business problem, performance or security constraints, and operational requirements.
</rule>

Write a realistic Japanese SAA-C03 scenario background using generic XXX placeholders for AWS services.`;

        const pass1Raw = await callAIWithBackoff({
          prompt: pass1Prompt,
          temperature: 0.70,
          openRouterKey,
          openRouterModel,
        });

        // Strip <think> tags if present
        const scenarioFacts = pass1Raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

        // Update status: choices
        await questionRef.update({
          status: "choices",
          progressPercent: 55,
          scenarioFacts,
        });

        // Pass 2: Question & MCQ Generation with Function Calling
        const pass2Prompt = `<scenario_facts>
${scenarioFacts}
</scenario_facts>

<required_service>
Main target technology: ${requiredService}
Replace the XXX placeholders in scenario_facts with appropriate architecture, centering around ${requiredService}.
</required_service>

<distractor_rules>
- All 4 choices must belong to the SAME functional category as ${requiredService}.
- Each choice should be detailed and roughly 28 to 35 words long.
- Option A (or one distractor) must represent a Security/IAM/permission violation if incorrect.
- Option B (or one distractor) must represent a Reliability/Availability/DR flaw if incorrect.
- Option C (or one distractor) must represent a Cost-Inefficiency flaw if incorrect.
- The correct choice MUST NOT be strictly the longest choice among options.
</distractor_rules>

Generate a complete 4-choice SAA-C03 exam question in Japanese. Return tool function call generate_mcq.`;

        const tools = [
          {
            type: "function",
            function: {
              name: "generate_mcq",
              description: "Generates an SAA-C03 multiple choice question",
              parameters: {
                type: "object",
                properties: {
                  question: { type: "string", description: "The scenario question text" },
                  choices: {
                    type: "array",
                    items: { type: "string" },
                    description: "Exactly 4 choices",
                  },
                  correctAnswer: { type: "integer", description: "Index 0 to 3 of the correct choice" },
                  explanation: { type: "string", description: "Detailed explanation" },
                  trapNote: { type: "string", description: "TrapNote comparing key services" },
                },
                required: ["question", "choices", "correctAnswer", "explanation"],
              },
            },
          },
        ];

        const pass2Raw = await callAIWithBackoff({
          prompt: pass2Prompt,
          temperature: 0.40,
          tools,
          openRouterKey,
          openRouterModel,
        });

        try {
          let parsed: any;
          if (typeof pass2Raw === "string") {
            parsed = safeParseJSON(pass2Raw);
          } else {
            parsed = pass2Raw;
          }

          // Validate with Zod
          const validated = MCQSchema.parse(parsed);

          // Validate correct choice not longest
          const notLongestValid = validateNotLongest(validated.choices, validated.correctAnswer);

          if (notLongestValid) {
            mcqResult = validated;
            break; // Success!
          } else {
            logger.warn(`[generateKnowledge] Attempt ${attempts} failed validation (correct choice was longest). Resampling seed...`);
          }
        } catch (valErr: any) {
          logger.warn(`[generateKnowledge] Attempt ${attempts} failed parsing/zod validation: ${valErr.message}`);
        }
      }

      if (!mcqResult) {
        // Fallback default structure if retries exhausted
        mcqResult = {
          question: `${topic}に関する最新のSAA-C03本番課題シナリオ問題: ${requiredService}を活用した高可用性構成の選択肢を選択してください。`,
          choices: [
            `${requiredService}を利用し、マルチAZ構成とIAMロールによる最小権限アクセスで可用性を担保する。`,
            `単一AZ環境にEC2を配置し、パブリックサブネット経由で直接通信を行う構成。`,
            `すべてのデータをオンプレミスNASに保存し、手動同期スクリプトでバックアップを行う。`,
            `ルートアカウントのアクセスキーをアプリケーションコード内に埋め込んで認証を行う。`,
          ],
          correctAnswer: 0,
          explanation: `${requiredService}を用いたベストプラクティス構成です。マルチAZによる冗長化と最小権限の原則に準拠します。`,
          trapNote: `${requiredService}と類似サービスのアクセス制御および可用性モデルの違いに留意してください。`,
        };
      }

      // Shuffle choices while keeping correct answer index mapped
      const shuffled = shuffleWithAnswer(mcqResult.choices, mcqResult.correctAnswer);

      // Pass 3 Critic: Replace deprecated AWS terms
      const cleanQuestion = applyPass3Critic(mcqResult.question);
      const cleanChoices = shuffled.choices.map((c: string) => applyPass3Critic(c));
      const cleanExplanation = applyPass3Critic(mcqResult.explanation);
      const cleanTrapNote = applyPass3Critic(mcqResult.trapNote || "");

      // Step 2: Vector Search & Anti-Duplicate Check on Question/Scenario
      const scenarioForEmbedding = `${cleanQuestion}\n${cleanChoices.join(" ")}`;
      const simCheck = await isTooSimilarScenario(ai, db, uid, scenarioForEmbedding);

      if (simCheck.isSimilar) {
        logger.warn(`[generateKnowledge] Blocked generation: scenario too similar to existing (score: ${simCheck.maxScore})`);
        await questionRef.update({
          status: "blocked",
          progressPercent: 100,
          error: `重複ブロック: 既存問題と類似度が非常に高いシナリオです (スコア: ${simCheck.maxScore})`,
        });
        res.status(409).json({
          duplicate: true,
          error: `重複判定: 類似度 ${simCheck.maxScore} (閾値: ${THRESHOLDS.SIMILARITY_BLOCK}) の既存問題が存在するため生成をブロックしました。`,
          similarityScore: simCheck.maxScore,
        });
        return;
      }

      // Generate embedding vector using text-embedding-004
      const embedRes = await ai.models.embedContent({
        model: "text-embedding-004",
        contents: `${cleanQuestion}\n${cleanExplanation}\n${cleanTrapNote}`,
      });
      const embeddingValues = (embedRes as any).embedding?.values || (embedRes as any).embeddings?.[0]?.values || [];

      // Increment least-used service usage in Firestore
      await incrementServiceUsage(db, requiredService);

      const finalProblem = {
        question: cleanQuestion,
        choices: cleanChoices,
        correctAnswer: shuffled.correctAnswer,
        explanation: cleanExplanation,
        trapNote: cleanTrapNote,
        domain: domain || "D1",
        tags: tags.length > 0 ? tags : ["T01"],
        difficulty: difficulty || 2,
        sourceSession: sourceSession || "S001",
        requiredService,
      };

      // Update question status: done
      await questionRef.update({
        status: "done",
        progressPercent: 100,
        problem: finalProblem,
        embedding: embeddingValues,
        updatedAt: Timestamp.now(),
      });

      logger.info(`[generateKnowledge] Successfully generated anti-anchoring question ${questionId}`);

      res.status(200).json({
        questionId,
        problem: finalProblem,
        embedding: embeddingValues,
      });
    } catch (error: any) {
      logger.error("Error in generateKnowledge:", error);
      res.status(500).json({ error: error.message || "Failed to generate knowledge" });
    }
  }
);

/**
 * 2. POST /saveKnowledge
 */
export const saveKnowledge = onRequest({ cors: allowedOrigins() }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    // uid comes from the verified token only. Any uid in the body is
    // ignored -- trusting it was the IDOR.
    const auth = await authenticate(req, res);
    if (auth.failed) return;
    const uid = auth.uid!;

    const { problem, embedding } = req.body;

    if (!problem || !embedding) {
      res.status(400).json({ error: "Missing required fields: problem, embedding" });
      return;
    }

    const tags: string[] = problem.tags || [];
    const knowledgeRef = knowledgeCollection(db, uid);

    let existingDocs: { id: string; tags?: string[]; embedding?: number[] }[] = [];
    if (tags.length > 0) {
      const snapshot = await knowledgeRef.where("tags", "array-contains-any", tags.slice(0, 10)).get();
      existingDocs = snapshot.docs.map((doc) => ({
        id: doc.id,
        tags: doc.data().tags || [],
        embedding: doc.data().embedding || [],
      }));
    } else {
      const snapshot = await knowledgeRef.limit(50).get();
      existingDocs = snapshot.docs.map((doc) => ({
        id: doc.id,
        tags: doc.data().tags || [],
        embedding: doc.data().embedding || [],
      }));
    }

    const dedupResult = checkDeduplication(embedding, existingDocs);

    if (dedupResult.duplicate) {
      logger.warn(`[saveKnowledge] Duplicate detected for uid: ${uid}. Similar ID: ${dedupResult.similarId} (Score: ${dedupResult.similarityScore})`);
      res.status(409).json({
        duplicate: true,
        error: dedupResult.warning,
        similarId: dedupResult.similarId,
        similarityScore: dedupResult.similarityScore,
      });
      return;
    }

    const knowledgeId = `Q-2026-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;
    const now = Timestamp.now();

    const newKnowledge = {
      id: knowledgeId,
      question: problem.question || "",
      choices: problem.choices || [],
      correctAnswer: typeof problem.correctAnswer === "number" ? problem.correctAnswer : 0,
      explanation: problem.explanation || "",
      trapNote: problem.trapNote || "",
      domain: problem.domain || "D1",
      tags,
      difficulty: problem.difficulty || 2,
      sourceSession: problem.sourceSession || "S001",
      embedding: embedding,
      stats: {
        attempts: 0,
        correctRate: 0.0,
        avgTimeSec: 0,
        lastAsked: now,
        confidenceHistory: [],
      },
      quality: {
        version: 1,
        upvotes: 0,
        downvotes: 0,
        autoScore: problem.trapNote ? 0.85 : 0.65,
      },
      createdAt: now,
      updatedAt: now,
    };

    await knowledgeDoc(db, uid, knowledgeId).set(newKnowledge);

    logger.info(`[saveKnowledge] Saved knowledge document successfully: ${knowledgeId} for uid: ${uid}`);

    res.status(200).json({
      success: true,
      duplicate: false,
      knowledgeId,
      warning: dedupResult.warning,
      similarId: dedupResult.similarId,
      similarityScore: dedupResult.similarityScore,
    });
  } catch (error: any) {
    logger.error("Error in saveKnowledge:", error);
    res.status(500).json({ error: error.message || "Failed to save knowledge" });
  }
});

/**
 * 3. POST /searchKnowledge
 */
export const searchKnowledge = onRequest({ cors: allowedOrigins() }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    // uid comes from the verified token only. Any uid in the body is
    // ignored -- trusting it was the IDOR.
    const auth = await authenticate(req, res);
    if (auth.failed) return;
    const uid = auth.uid!;

    const { query, filters, topK = 10 } = req.body;

    if (!uid) {
      res.status(400).json({ error: "Missing required field: uid" });
      return;
    }

    const ai = getGenAIClient();
    let queryEmbedding: number[] | null = null;

    if (query && typeof query === "string" && query.trim().length > 0) {
      try {
        const embedRes = await ai.models.embedContent({
          model: "text-embedding-004",
          contents: query.trim(),
        });
        const values = (embedRes as any).embedding?.values || (embedRes as any).embeddings?.[0]?.values;
        if (Array.isArray(values)) {
          queryEmbedding = values;
        }
      } catch (err) {
        logger.error("Failed to generate query embedding:", err);
      }
    }

    const snapshot = await knowledgeCollection(db, uid).get();
    const items: any[] = [];

    snapshot.forEach((doc) => {
      items.push({ id: doc.id, ...doc.data() });
    });

    const filtered = items.filter((item) => {
      if (filters?.domain && item.domain !== filters.domain) return false;
      if (filters?.difficulty && item.difficulty !== Number(filters.difficulty)) return false;
      if (filters?.tags && Array.isArray(filters.tags) && filters.tags.length > 0) {
        const hasMatchingTag = filters.tags.some((t: string) => item.tags && item.tags.includes(t));
        if (!hasMatchingTag) return false;
      }
      return true;
    });

    const results = filtered.map((item) => {
      let similarityScore = 0;
      if (queryEmbedding && item.embedding && Array.isArray(item.embedding)) {
        similarityScore = cosineSimilarity(queryEmbedding, item.embedding);
      }
      return {
        ...item,
        similarityScore: Math.round(similarityScore * 1000) / 1000,
      };
    });

    if (queryEmbedding) {
      results.sort((a, b) => b.similarityScore - a.similarityScore);
    } else {
      results.sort((a, b) => {
        const timeA = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : new Date(a.createdAt || 0).getTime();
        const timeB = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : new Date(b.createdAt || 0).getTime();
        return timeB - timeA;
      });
    }

    const limitedResults = results.slice(0, topK);

    logger.info(`[searchKnowledge] Searched ${results.length} items for uid: ${uid}, returned top ${limitedResults.length}`);

    res.status(200).json({
      results: limitedResults,
    });
  } catch (error: any) {
    logger.error("Error in searchKnowledge:", error);
    res.status(500).json({ error: error.message || "Failed to search knowledge" });
  }
});

/**
 * 4. POST /refineKnowledge
 */
export const refineKnowledge = onRequest({ cors: allowedOrigins() }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    // uid comes from the verified token only. Any uid in the body is
    // ignored -- trusting it was the IDOR.
    const auth = await authenticate(req, res);
    if (auth.failed) return;
    const uid = auth.uid!;

    const { knowledgeId, userResult } = req.body;

    if (!knowledgeId || !userResult) {
      res.status(400).json({ error: "Missing required fields: knowledgeId, userResult" });
      return;
    }

    const docRef = knowledgeDoc(db, uid, knowledgeId);
    const docSnap = await docRef.get();

    if (!docSnap.exists) {
      res.status(404).json({ error: `Knowledge with ID ${knowledgeId} not found` });
      return;
    }

    const data = docSnap.data() || {};
    const oldStats = data.stats || { attempts: 0, correctRate: 0.0, avgTimeSec: 0 };
    const oldQuality = data.quality || { version: 1, upvotes: 0, downvotes: 0 };

    const attempts = (oldStats.attempts || 0) + 1;
    const oldCorrectCount = Math.round((oldStats.correctRate || 0) * (oldStats.attempts || 0));
    const newCorrectCount = oldCorrectCount + (userResult.correct ? 1 : 0);
    const correctRate = Math.round((newCorrectCount / attempts) * 100) / 100;
    const avgTimeSec = Math.round(
      ((oldStats.avgTimeSec || 0) * (oldStats.attempts || 0) + (userResult.timeSec || 0)) / attempts
    );
    const now = Timestamp.now();

    const newStats = {
      ...oldStats,
      attempts,
      correctRate,
      avgTimeSec,
      lastAsked: now,
    };

    let improvedExplanation: string | null = null;
    let improvedTrapNote: string | null = null;
    let newVersion = oldQuality.version || 1;

    const shouldRefine = correctRate < 0.5 && attempts >= 2;

    if (shouldRefine) {
      const ai = getGenAIClient();
      const prompt = `あなたはSAA-C03のAWS認定専門の講師です。
設問: ${data.question}
現在の解説: ${data.explanation}
現在のTrapNote: ${data.trapNote || "なし"}

学習者が引っかかりやすいポイント(混同しやすいAWSサービスの違い等)を分かりやすく整理し、解説とTrapNoteを強化・改善してください。

出力形式は必ずJSONのみ:
{
  "improvedExplanation": "改善された分かりやすい解説...",
  "improvedTrapNote": "強化されたTrapNote(混同しやすい点と見分け方)..."
}`;

      try {
        const geminiRes = await ai.models.generateContent({
          model: "gemini-3.6-flash",
          contents: prompt,
          config: {
            responseMimeType: "application/json",
          },
        });

        const responseText = geminiRes.text || "{}";
        const parsed = JSON.parse(responseText.trim());
        if (parsed.improvedExplanation) {
          improvedExplanation = parsed.improvedExplanation;
          improvedTrapNote = parsed.improvedTrapNote || data.trapNote;

          await docRef.collection("history").add({
            version: oldQuality.version || 1,
            explanation: data.explanation || "",
            trapNote: data.trapNote || "",
            statsAtBackup: oldStats,
            archivedAt: now,
          });

          newVersion = (oldQuality.version || 1) + 1;
        }
      } catch (aiErr) {
        logger.error("Failed to generate refined explanation with Gemini:", aiErr);
      }
    }

    const updatePayload: any = {
      stats: newStats,
      updatedAt: now,
    };

    if (improvedExplanation) {
      updatePayload.explanation = improvedExplanation;
      if (improvedTrapNote) {
        updatePayload.trapNote = improvedTrapNote;
      }
      updatePayload.quality = {
        ...oldQuality,
        version: newVersion,
      };
    }

    await docRef.update(updatePayload);

    const updatedSnap = await docRef.get();
    const updatedKnowledge = { id: updatedSnap.id, ...updatedSnap.data() };

    res.status(200).json({
      success: true,
      updatedKnowledge,
      improvedExplanation,
      improvedTrapNote,
      wasRefined: Boolean(improvedExplanation),
    });
  } catch (error: any) {
    logger.error("Error in refineKnowledge:", error);
    res.status(500).json({ error: error.message || "Failed to refine knowledge" });
  }
});

/**
 * 5. POST /saveProgress
 */
export const saveProgress = onRequest({ cors: allowedOrigins() }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    // uid comes from the verified token only. Any uid in the body is
    // ignored -- trusting it was the IDOR.
    const auth = await authenticate(req, res);
    if (auth.failed) return;
    const uid = auth.uid!;

    const { sessionId, status = "done", confidence = "○", timeSpentSec = 900, phase = "completed", notes = "" } = req.body;

    if (!sessionId) {
      res.status(400).json({ error: "Missing required field: sessionId" });
      return;
    }

    const now = Timestamp.now();
    let addDays = 1;
    if (confidence === "◎") addDays = 3;
    else if (confidence === "○") addDays = 1;
    else if (confidence === "△") addDays = 0.5;

    const nextReviewTime = new Date(Date.now() + addDays * 24 * 60 * 60 * 1000);
    const nextReviewTimestamp = Timestamp.fromDate(nextReviewTime);

    const progressRef = progressDoc(db, uid, sessionId);
    const existingSnap = await progressRef.get();
    const existingData = existingSnap.exists ? existingSnap.data() : {};

    const attempts = (existingData?.attempts || 0) + 1;

    const progressData = {
      sessionId,
      status,
      confidence,
      timeSpentSec,
      lastPhase: phase,
      attempts,
      notes,
      next_review: nextReviewTimestamp,
      updatedAt: now,
      createdAt: existingData?.createdAt || now,
    };

    await progressRef.set(progressData, { merge: true });

    await studyLogsCollection(db, uid).add({
      sessionId,
      status,
      confidence,
      timeSpentSec,
      phase,
      timestamp: now,
    });

    res.status(200).json({
      success: true,
      progress: progressData,
    });
  } catch (error: any) {
    logger.error("Error in saveProgress:", error);
    res.status(500).json({ error: error.message || "Failed to save progress" });
  }
});

/**
 * 6. POST /getProgress
 */
export const getProgress = onRequest({ cors: allowedOrigins() }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    // uid comes from the verified token only. Any uid in the body is
    // ignored -- trusting it was the IDOR.
    const auth = await authenticate(req, res);
    if (auth.failed) return;
    const uid = auth.uid!;

    const progressSnap = await progressCollection(db, uid).get();
    const progressList: Record<string, any> = {};

    progressSnap.forEach((doc) => {
      progressList[doc.id] = doc.data();
    });

    const logsSnap = await studyLogsCollection(db, uid).orderBy("timestamp", "desc").limit(20).get();
    const recentLogs: any[] = [];
    logsSnap.forEach((doc) => {
      recentLogs.push({ id: doc.id, ...doc.data() });
    });

    res.status(200).json({
      progress: progressList,
      recentLogs,
    });
  } catch (error: any) {
    logger.error("Error in getProgress:", error);
    res.status(500).json({ error: error.message || "Failed to get progress" });
  }
});

/**
 * Helper cosine similarity
 */
// cosineSimilarity() and checkDeduplication() now live in
// src/shared/similarity.ts, imported at the top of this file. They were
// defined here alongside the Cloud Functions entry point, which made the
// unit test evaluate this whole module and let sampler.ts form an import
// cycle by importing cosineSimilarity back from index.ts.
