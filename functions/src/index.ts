/**
 * SAA-C03 ナレッジベース蓄積機能 - Cloud Functions for Firebase v2
 * 
 * ナレッジ蓄積の5ステップ:
 *   [Step 1] 生成 (generateKnowledge) ←★実装済
 *   [Step 2] Embedding化 (generateKnowledge) ←★実装済
 *   [Step 3] 重複チェック (saveKnowledge - Phase 2)
 *   [Step 4] 保存 (saveKnowledge) ←★実装済
 *   [Step 5] 精錬 (refineKnowledge)
 */

import { onRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { GoogleGenAI } from "@google/genai";

// Firebase Admin 初期化
if (getApps().length === 0) {
  initializeApp();
}
const db = getFirestore();

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  return new GoogleGenAI({ apiKey: apiKey || "" });
}

/**
 * 1. POST /generateKnowledge
 * 
 * [ナレッジ蓄積 - Step 1: 生成 & Step 2: Embedding化]
 * Input: { topic: string, domain: string, tags: string[], difficulty: number, sourceSession: string }
 * Process:
 *   - Gemini 2.0 Flash に指定プロンプトでSAA-C03形式のシナリオ問題(4択+解説+TrapNote)を出力させる
 *   - 生成テキスト(設問+解説+TrapNote)を text-embedding-004 (768次元) でベクトル化
 * Output: { problem, embedding } (※保存は行わず下書きとして返却)
 */
export const generateKnowledge = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    const { topic, domain, tags, difficulty, sourceSession } = req.body;

    if (!topic || !domain) {
      res.status(400).json({ error: "Missing required fields: topic, domain" });
      return;
    }

    const ai = getGenAIClient();

    // Step 1: Gemini 2.0 Flash による問題生成
    const prompt = `あなたはSAA-C03の試験作成者です。
トピック: ${topic}
ドメイン: ${domain}
難易度: ${difficulty || 2}
タグ: ${(tags || []).join(", ")}
出典セッション: ${sourceSession || "S001"}

本番形式のシナリオ問題を1問作成してください。

出力形式は必ずJSONのみ:
{
  "question": "設問文...",
  "choices": ["選択肢A", "選択肢B", "選択肢C", "選択肢D"],
  "correctAnswer": 0,
  "explanation": "なぜ正解か / 他がなぜ不正解かの詳細解説...",
  "trapNote": "TrapNoteには混同しやすいサービスとその違いを必ず含めてください"
}`;

    const geminiRes = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const responseText = geminiRes.text || "{}";
    const problem = JSON.parse(responseText.trim());

    // ドメイン・タグ・難易度の補完
    problem.domain = domain;
    problem.tags = tags || [];
    problem.difficulty = difficulty || 2;
    problem.sourceSession = sourceSession || "S001";

    // Step 2: text-embedding-004 によるベクトル化 (768次元)
    const embedText = `${problem.question}\n${problem.explanation}\n${problem.trapNote || ""}\nDomain:${domain}`;
    const embedRes = await ai.models.embedContent({
      model: "text-embedding-004",
      contents: embedText,
    });

    const values = (embedRes as any).embedding?.values || (embedRes as any).embeddings?.[0]?.values;

    if (!values || !Array.isArray(values)) {
      throw new Error("Failed to extract 768dim embedding vector from text-embedding-004 response.");
    }

    logger.info(`[generateKnowledge] Generated question and embedding (${values.length}dim) for topic: ${topic}`);

    res.status(200).json({
      problem,
      embedding: values,
    });
  } catch (error: any) {
    logger.error("Error in generateKnowledge:", error);
    res.status(500).json({ error: error.message || "Failed to generate knowledge" });
  }
});

/**
 * 2. POST /saveKnowledge
 * 
 * [ナレッジ蓄積 - Step 4: 保存]
 * Input: { problem, embedding, uid }
 * Process: 重複チェック未適用のシンプル保存版。Firestoreの `users/{uid}/knowledge/{knowledgeId}` に書き込む。
 */
export const saveKnowledge = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    const { problem, embedding, uid } = req.body;

    // 必須フィールドバリデーション
    if (!uid || !problem || !embedding) {
      res.status(400).json({ error: "Missing required fields: uid, problem, embedding" });
      return;
    }

    const tags: string[] = problem.tags || [];

    // [Step 3: 重複チェック]
    // 同一 uid かつ tags が1つでも重なる既存ナレッジを Firestore から取得
    let existingDocs: { id: string; tags?: string[]; embedding?: number[] }[] = [];
    const knowledgeRef = db.collection(`users/${uid}/knowledge`);

    if (tags.length > 0) {
      // Firestore の array-contains-any (最大30要素まで対応)
      const snapshot = await knowledgeRef.where("tags", "array-contains-any", tags.slice(0, 10)).get();
      existingDocs = snapshot.docs.map((doc) => ({
        id: doc.id,
        tags: doc.data().tags || [],
        embedding: doc.data().embedding || [],
      }));
    } else {
      // タグがない場合は全件取得 (上限50件)
      const snapshot = await knowledgeRef.limit(50).get();
      existingDocs = snapshot.docs.map((doc) => ({
        id: doc.id,
        tags: doc.data().tags || [],
        embedding: doc.data().embedding || [],
      }));
    }

    // 重複・類似度判定
    const dedupResult = checkDeduplication(embedding, existingDocs);

    // 類似度 0.92 以上の場合、重複エラーとして保存を中断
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

    // ドキュメントID生成 (例: Q-2026-XXXX)
    const knowledgeId = `Q-2026-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;
    const now = Timestamp.now();

    // 保存データの構築 (仕様書データモデル準拠)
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
      embedding: embedding, // 768次元ベクトル配列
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

    // [Step 4: 保存] Firestoreへ書き込み
    await db.collection(`users/${uid}/knowledge`).doc(knowledgeId).set(newKnowledge);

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
 * 
 * [ナレッジ検索 - Phase 2-2]
 * Input: { uid: string, query?: string, filters?: { domain?: string, tags?: string[], difficulty?: number }, topK?: number }
 * Process:
 *   - query を text-embedding-004 で 768次元ベクトル化
 *   - Firestore users/{uid}/knowledge コレクションからドキュメント取得
 *   - filters (domain, tags, difficulty) 適用
 *   - 各ナレッジの embedding とのコサイン類似度 similarityScore を計算し降順ソート
 * Output: { results: Knowledge[] with similarityScore }
 */
export const searchKnowledge = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    const { uid, query, filters, topK = 10 } = req.body;

    if (!uid) {
      res.status(400).json({ error: "Missing required field: uid" });
      return;
    }

    const ai = getGenAIClient();
    let queryEmbedding: number[] | null = null;

    // 1. クエリテキストが存在する場合は text-embedding-004 でベクトル化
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

    // 2. Firestore から該当ユーザーのナレッジコレクションを取得
    const snapshot = await db.collection(`users/${uid}/knowledge`).get();
    const items: any[] = [];

    snapshot.forEach((doc) => {
      items.push({ id: doc.id, ...doc.data() });
    });

    // 3. フィルタ適用 (domain, tags, difficulty)
    const filtered = items.filter((item) => {
      if (filters?.domain && item.domain !== filters.domain) {
        return false;
      }
      if (filters?.difficulty && item.difficulty !== Number(filters.difficulty)) {
        return false;
      }
      if (filters?.tags && Array.isArray(filters.tags) && filters.tags.length > 0) {
        const hasMatchingTag = filters.tags.some((t: string) => item.tags && item.tags.includes(t));
        if (!hasMatchingTag) return false;
      }
      return true;
    });

    // 4. ベクトル類似度スコアの算出 & ソート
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

    // クエリベクトルがある場合は類似度降順ソート
    if (queryEmbedding) {
      results.sort((a, b) => b.similarityScore - a.similarityScore);
    } else {
      // クエリがない場合は作成日時降順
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
 * 
 * [ナレッジ精錬 - Phase 3]
 * Input: { knowledgeId: string, uid: string, userResult: { correct: boolean, timeSec: number, confidence: "◎" | "○" | "△" } }
 * Process:
 *   - stats (attempts, correctRate, avgTimeSec, lastAsked) を更新
 *   - 正答率が低い場合 (correctRate < 0.5 かつ attempts >= 2)、Gemini 2.0 Flash で解説を自動改善
 *   - 旧バージョンの解説を history サブコレクションに退避
 *   - version++ して Firestore のメインドキュメントを更新
 * Output: { success: true, updatedKnowledge, improvedExplanation?: string }
 */
export const refineKnowledge = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    const { knowledgeId, uid, userResult } = req.body;

    if (!knowledgeId || !uid || !userResult) {
      res.status(400).json({ error: "Missing required fields: knowledgeId, uid, userResult" });
      return;
    }

    const docRef = db.doc(`users/${uid}/knowledge/${knowledgeId}`);
    const docSnap = await docRef.get();

    if (!docSnap.exists) {
      res.status(404).json({ error: `Knowledge with ID ${knowledgeId} not found` });
      return;
    }

    const data = docSnap.data() || {};
    const oldStats = data.stats || { attempts: 0, correctRate: 0.0, avgTimeSec: 0 };
    const oldQuality = data.quality || { version: 1, upvotes: 0, downvotes: 0 };

    // 1. stats の再計算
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

    // 2. 精錬条件: 正答率が 0.5 未満 かつ 試行回数 2 回以上 (または不合格回答時)
    const shouldRefine = correctRate < 0.5 && attempts >= 2;

    if (shouldRefine) {
      const ai = getGenAIClient();
      const prompt = `あなたはSAA-C03のAWS認定専門の講師です。
以下の問題において、学習者の正答率が低くなっています。
この問題の正答率は ${(correctRate * 100).toFixed(0)}% です。学習者は信頼度「${userResult.confidence || "△"}」で「${userResult.correct ? "正解" : "不正解"}」と回答しました。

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

          // 3. 旧解説を history サブコレクションに退避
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

    // 4. ドキュメント更新データの構築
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

    logger.info(`[refineKnowledge] Refined knowledge ${knowledgeId}. New Version: ${newVersion}, Refined: ${Boolean(improvedExplanation)}`);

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
 * 5. POST /saveProgress (A2 進捗保存 & A3 ログ記録)
 * Input: { uid: string, sessionId: string, status: "done" | "△" | "incomplete", confidence?: "◎" | "○" | "△", timeSpentSec?: number, phase?: string, notes?: string }
 */
export const saveProgress = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    const { uid, sessionId, status = "done", confidence = "○", timeSpentSec = 900, phase = "completed", notes = "" } = req.body;

    if (!uid || !sessionId) {
      res.status(400).json({ error: "Missing required fields: uid, sessionId" });
      return;
    }

    const now = Timestamp.now();
    let addDays = 1;
    if (confidence === "◎") addDays = 3;
    else if (confidence === "○") addDays = 1;
    else if (confidence === "△") addDays = 0.5;

    const nextReviewTime = new Date(Date.now() + addDays * 24 * 60 * 60 * 1000);
    const nextReviewTimestamp = Timestamp.fromDate(nextReviewTime);

    const progressRef = db.doc(`users/${uid}/progress/${sessionId}`);
    const existingSnap = await progressRef.get();
    const existingData = existingSnap.exists ? existingSnap.data() : {};

    const attempts = ((existingData?.attempts || 0) + 1);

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

    // study_logs に書き込み (A3)
    await db.collection(`users/${uid}/study_logs`).add({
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
 * 6. POST /getProgress (A2 進捗全件取得)
 */
export const getProgress = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    const { uid } = req.body;
    if (!uid) {
      res.status(400).json({ error: "Missing required field: uid" });
      return;
    }

    const progressSnap = await db.collection(`users/${uid}/progress`).get();
    const progressList: Record<string, any> = {};

    progressSnap.forEach((doc) => {
      progressList[doc.id] = doc.data();
    });

    const logsSnap = await db.collection(`users/${uid}/study_logs`).orderBy("timestamp", "desc").limit(20).get();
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
 * 7. POST /generateSessionQueue (A4 忘却曲線キュー自動生成 & A5 継続支援データ)
 */
export const generateSessionQueue = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    const { uid, targetPace = "standard" } = req.body;
    if (!uid) {
      res.status(400).json({ error: "Missing required field: uid" });
      return;
    }

    const progressSnap = await db.collection(`users/${uid}/progress`).get();
    const progressMap: Record<string, any> = {};
    progressSnap.forEach((doc) => {
      progressMap[doc.id] = doc.data();
    });

    // SAA 250セッション全カタログ生成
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

    let numNew = 3;
    let numReview = 3;
    if (targetPace === "light") { numNew = 1; numReview = 2; }
    else if (targetPace === "heavy") { numNew = 5; numReview = 4; }

    const reviewCandidates = sessionCatalog.filter((s) => progressMap[s.id] && progressMap[s.id].status === "done");
    reviewCandidates.sort((a, b) => {
      const confA = progressMap[a.id]?.confidence === "△" ? 0 : progressMap[a.id]?.confidence === "○" ? 1 : 2;
      const confB = progressMap[b.id]?.confidence === "△" ? 0 : progressMap[b.id]?.confidence === "○" ? 1 : 2;
      return confA - confB;
    });

    let reviewQueue = reviewCandidates.slice(0, numReview).map((item) => {
      const conf = progressMap[item.id]?.confidence || "○";
      const intervalLabel = conf === "△" ? "12時間後/要復習 (△)" : conf === "○" ? "翌日復習 (○)" : "3〜7日後復習 (◎)";
      return {
        sessionId: item.id,
        type: "review",
        theme: item.theme,
        domain: item.domain,
        tag: item.tag,
        interval: intervalLabel,
        confidence: conf,
      };
    });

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
            type: "review",
            theme: fb.theme,
            domain: fb.domain,
            tag: fb.tag,
            interval: fb.int,
            confidence: fb.conf,
          });
        }
      }
    }

    const newCandidates = sessionCatalog.filter((s) => !progressMap[s.id] || progressMap[s.id].status !== "done").slice(0, numNew);

    const newQueueItems = newCandidates.map((c, index) => ({
      sessionId: c.id,
      type: "new",
      theme: c.theme,
      domain: c.domain,
      tag: c.tag,
      interval: `本日新規 (${index + 1}/${numNew}枠)`,
      confidence: "未学習",
    }));

    const queue = [...newQueueItems, ...reviewQueue.slice(0, numReview)];

    const logsSnap = await db.collection(`users/${uid}/study_logs`).orderBy("timestamp", "desc").get();
    const dateCounts: Record<string, number> = {};
    const datesSet = new Set<string>();

    logsSnap.forEach((doc) => {
      const log = doc.data();
      if (log.timestamp) {
        const d = log.timestamp.toDate ? log.timestamp.toDate() : new Date(log.timestamp);
        const dateStr = d.toISOString().split("T")[0];
        dateCounts[dateStr] = (dateCounts[dateStr] || 0) + 1;
        datesSet.add(dateStr);
      }
    });

    const heatMapData: Array<{ date: string; count: number }> = [];
    const today = new Date();
    for (let i = 59; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const ds = d.toISOString().split("T")[0];
      const baseCount = dateCounts[ds] !== undefined ? dateCounts[ds] : 0;
      heatMapData.push({
        date: ds,
        count: baseCount,
      });
    }

    const streakCount = datesSet.size > 0 ? datesSet.size : 1;

    res.json({
      targetPace,
      planInfo: {
        newTargetPerDay: numNew,
        reviewTargetPerDay: numReview,
        totalDaysNeeded: Math.ceil(250 / numNew),
      },
      queue,
      streakCount,
      heatMapData,
      generatedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    logger.error("Error in generateSessionQueue:", error);
    res.status(500).json({ error: error.message || "Failed to generate session queue" });
  }
});

/**
 * 8. POST /generateMilestoneTest (B3 中間テスト Gemini全問未出題生成)
 */
export const generateMilestoneTest = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    const { milestoneId = 1, title = "#1 基礎固めテスト", desc = "D1基礎 / S3・IAM・VPCの土台完成度確認", numQuestions = 3 } = req.body;

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      try {
        const ai = new GoogleGenAI({ apiKey });
        const prompt = `
あなたはAWS SAA-C03試験の専門作成者です。
中間テスト「${title} (${desc})」のための未出題な新問題セットを${numQuestions}問作成してください。

各問題は本番形式のシナリオ問題とし、以下のJSON配列形式で出力してください:
[
  {
    "id": "M${milestoneId}-Q1",
    "question": "問題文 (シナリオ付き)",
    "choices": ["選択肢0", "選択肢1", "選択肢2", "選択肢3"],
    "correctAnswer": 0,
    "explanation": "解説",
    "trapNote": "SAAで混同しやすいTrapポイント"
  }
]
JSON以外のテキストやMarkdown装飾は含めず、純粋なJSONのみを出力してください。
`;
        const response = await ai.models.generateContent({
          model: "gemini-3.6-flash",
          contents: prompt,
        });

        const rawText = response.text || "";
        const jsonMatch = rawText.match(/\[\s*\{.*\}\s*\]/s);
        if (jsonMatch) {
          const questions = JSON.parse(jsonMatch[0]);
          res.status(200).json({ success: true, milestoneId, title, questions, isAiGenerated: true });
          return;
        }
      } catch (geminiErr) {
        logger.warn("Gemini API call failed for milestone test, falling back to static set:", geminiErr);
      }
    }

    const fallbackQuestions = [
      {
        id: `M${milestoneId}-Q1`,
        question: `[中間テスト ${title}] 企業がAWS環境でIAMポリシーを設定しています。SCPでs3:DeleteBucketがDenyに設定されており、IAMロールではAllowされています。このロールがBucket削除を試みた場合、どうなりますか？`,
        choices: [
          "SCPが優先され、拒否される (Deny)",
          "IAMロールのAllowが優先され、許可される",
          "MFAを有効化していれば許可される",
          "ルートユーザーの許可があれば削除できる"
        ],
        correctAnswer: 0,
        explanation: "AWSのアクセス許可評価論理において、明示的なDeny (SCPやIAMポリシー) はすべてのAllowより絶対的に優先されます。",
        trapNote: "SCP (Service Control Policy) は組織内の境界を定義するため、どんなに強いIAM AllowがあってもSCP Denyを上書きすることはできません。"
      },
      {
        id: `M${milestoneId}-Q2`,
        question: `[中間テスト ${title}] 静的WebサイトをS3バケットでホストし、CloudFront経由でのみアクセスを許可したいです。セキュリティのベストプラクティスはどれですか？`,
        choices: [
          "OAC (Origin Access Control) を設定し、S3バケットポリシーでCloudFrontサービスプリンシパルのみ許可する",
          "S3バケットをパブリック公開し、IP制限をバケットポリシーでかける",
          "IAMユーザーのアクセスキーをCloudFrontに埋め込む",
          "Egress Only インターネットゲートウェイをアタッチする"
        ],
        correctAnswer: 0,
        explanation: "CloudFrontからS3バケットへの限定アクセスには、最新のベストプラクティスであるOAC (Origin Access Control) が推奨されます。OAIの上位互換です。",
        trapNote: "OAI (Origin Access Identity) は旧方式であり、KMS暗号化S3バケットへの対応やSSE-KMSサポートにおいてOACが必須となります。"
      }
    ];

    res.status(200).json({ success: true, milestoneId, title, questions: fallbackQuestions, isAiGenerated: false });
  } catch (error: any) {
    logger.error("Error in generateMilestoneTest:", error);
    res.status(500).json({ error: error.message || "Failed to generate milestone test" });
  }
});

/**
 * 9. POST /generateSessionGuide (感覚的に理解しやすい解説資料生成)
 */
export const generateSessionGuide = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  try {
    const { sessionId, theme, domain = "D1", tag = "T01" } = req.body;
    if (!sessionId || !theme) {
      res.status(400).json({ error: "Missing required fields: sessionId or theme" });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      try {
        const ai = new GoogleGenAI({ apiKey });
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

        const response = await ai.models.generateContent({
          model: "gemini-3.6-flash",
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            temperature: 0.2,
          },
        });

        if (response.text) {
          const guide = JSON.parse(response.text);
          res.status(200).json({ success: true, isAiGenerated: true, guide });
          return;
        }
      } catch (aiErr) {
        logger.warn("Gemini generation failed for session guide, using fallback:", aiErr);
      }
    }

    const buildTagFallback = (sId: string, th: string, tg: string) => {
      let mnemonic = `💡 覚え方のコツ: 「${th}」は『要求要件（可用性・速度・コスト）に応じたベストなAWSサービスの役割分担』が鍵！`;
      let visualHtml = `<div class="bg-slate-950 p-4 rounded-xl border border-indigo-500/30 text-xs space-y-3 font-mono">
        <div class="flex items-center justify-between text-indigo-400 font-bold border-b border-slate-800 pb-2">
          <span>[Client / Input]</span> ➔ <span>[${th.split(" ")[0] || "AWS Service"}]</span>
        </div>
        <div class="bg-slate-900 p-2.5 rounded border border-slate-800 text-emerald-400 text-center font-sans font-bold">
          テーマ: ${th} (${sId})
        </div>
        <div class="text-center text-amber-400 font-bold">⬇ SAA重要構成アーキテクチャ ⬇</div>
        <div class="bg-slate-900 p-2 rounded border border-amber-500/30 text-amber-300 text-center">
          マネージドサービスによる自動スケーリング・高可用性構成
        </div>
      </div>`;

      let compTable = [
        { feature: "要件特性", itemA: "標準・高可用性要件", itemB: "低コスト・アーカイブ要件", judgment: "要請されるSLAとリアルタイム性で判断" },
        { feature: "運用負荷", itemA: "マネージド(フル管理)", itemB: "アンマネージド(自前構築)", judgment: "「運用オーバーヘッド最小化」ならマネージド一択" },
      ];

      if (tg === "T02") {
        mnemonic = `💡 覚え方のコツ: 「Standardはファーストクラス、Glacierは奥の冷凍倉庫」。アクセス頻度と取り出し時間で選ぶ！`;
        visualHtml = `<div class="bg-slate-950 p-4 rounded-xl border border-amber-500/30 text-xs space-y-3 font-mono">
          <div class="text-amber-400 font-bold border-b border-slate-800 pb-2">[S3 Storage Classes Hierarchy]</div>
          <div class="grid grid-cols-3 gap-2 text-center text-[10px]">
            <div class="bg-slate-900 p-2 rounded border border-emerald-500/40 text-emerald-400">Standard (即時)</div>
            <div class="bg-slate-900 p-2 rounded border border-amber-500/40 text-amber-300">Intelligent-Tiering (自動)</div>
            <div class="bg-slate-900 p-2 rounded border border-blue-500/40 text-blue-300">Glacier Deep Archive (12h)</div>
          </div>
        </div>`;
        compTable = [
          { feature: "アクセス頻度", itemA: "頻繁 (Standard)", itemB: "不定期 (Intelligent-Tiering)", judgment: "パターン不明ならIntelligent-Tiering" },
          { feature: "取り出し時間", itemA: "ミリ秒 (Standard/IA)", itemB: "数時間〜12時間 (Glacier Deep)", judgment: "即時復元不要ならGlacier Deep Archive" }
        ];
      } else if (tg === "T04") {
        mnemonic = `💡 覚え方のコツ: 「Userは個人、Groupは部署、Roleは仮面（切り替え）」。明示的Denyは絶対命令！`;
        visualHtml = `<div class="bg-slate-950 p-4 rounded-xl border border-indigo-500/30 text-xs space-y-2 font-mono">
          <div class="text-indigo-400 font-bold border-b border-slate-800 pb-1">[IAM & Policy Evaluation]</div>
          <div class="flex items-center justify-between text-slate-300 bg-slate-900 p-2 rounded border border-slate-800">
            <span>SCP (最上位)</span> ➔ <span>Identity/Resource Policy</span> ➔ <span>判定結果</span>
          </div>
          <div class="text-rose-400 text-center font-bold">⚠️ 明示的Denyが1つでもあると即拒否！</div>
        </div>`;
      } else if (tg === "T03") {
        mnemonic = `💡 覚え方のコツ: 「SGはステートフル（行き許可で帰りも自動）、NACLはステートレス（帰りも手動許可が必要）」。`;
        compTable = [
          { feature: "状態保持", itemA: "Security Group (Stateful)", itemB: "NACL (Stateless)", judgment: "戻り通信の自動許可ならSG" },
          { feature: "適用対象", itemA: "ENI / EC2インスタンス単位", itemB: "Subnet サブネット単位", judgment: "サブネット全体の遮断ならNACL" }
        ];
      }

      return {
        sessionId: sId,
        theme: th,
        summary30Sec: `${th}（${sId}）の要点: AWSのアーキテクチャ設計原則に基づき、要件に応じた最適なコンポーネント配置・アクセス権限制御・冗長化を行います。`,
        mnemonicTips: mnemonic,
        visualConceptHtml: visualHtml,
        comparisonTable: compTable,
        trapNote: `【${sId}の罠ポイント】問題文中の「最も運用負荷が低い」「最もコスト効率が良い」などの制約ワードを見落とさないように注意してください。`,
        keyCheckpoints: [
          `${th} の基本要件と前提条件`,
          `マネージドサービスの活用と可用性設計`,
          `SAA試験での定着パターンと対向サービスの判別`
        ]
      };
    };

    const fallbackGuide = buildTagFallback(sessionId, theme, tag);

    res.status(200).json({ success: true, isAiGenerated: false, guide: fallbackGuide });
  } catch (error: any) {
    logger.error("Error in generateSessionGuide:", error);
    res.status(500).json({ error: error.message || "Failed to generate session guide" });
  }
});

// ----------------------------------------------------------------------
// ユーティリティ ( Phase 2 での重複チェック等で使用 )
// ----------------------------------------------------------------------

export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < Math.min(vecA.length, vecB.length); i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function checkDeduplication(
  newEmbedding: number[],
  existingItems: { id: string; embedding?: number[] }[]
) {
  let maxScore = 0;
  let similarId: string | null = null;

  for (const item of existingItems) {
    if (item.embedding && Array.isArray(item.embedding) && item.embedding.length > 0) {
      const score = cosineSimilarity(newEmbedding, item.embedding);
      if (score > maxScore) {
        maxScore = score;
        similarId = item.id;
      }
    }
  }

  const scoreRounded = Math.round(maxScore * 1000) / 1000;

  if (maxScore >= 0.92) {
    return {
      duplicate: true,
      warning: "重複エラー: 類似度0.92以上の同傾向問題が既に存在します",
      similarId,
      similarityScore: scoreRounded,
    };
  } else if (maxScore >= 0.85) {
    return {
      duplicate: false,
      warning: "類似問題が存在します (類似度: " + scoreRounded + ")",
      similarId,
      similarityScore: scoreRounded,
    };
  } else {
    return {
      duplicate: false,
      warning: null,
      similarId: null,
      similarityScore: scoreRounded,
    };
  }
}
