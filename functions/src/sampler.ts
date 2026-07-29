import fs from "fs";
import path from "path";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { GoogleGenAI } from "@google/genai";
import { THRESHOLDS } from "../../src/shared/thresholds";
import { cosineSimilarity } from "../../src/shared/similarity";
import { knowledgeCollection } from "./auth";

interface BankData {
  industries: string[];
  triggers: string[];
  constraints: string[];
  services: string[];
  patterns: string[];
}

let cachedBank: BankData | null = null;

export function loadBank(): BankData {
  if (cachedBank) return cachedBank;

  const bankPath = path.join(__dirname, "seeds", "bank.json");
  if (fs.existsSync(bankPath)) {
    try {
      cachedBank = JSON.parse(fs.readFileSync(bankPath, "utf-8"));
      return cachedBank!;
    } catch (err) {
      console.error("Failed to load bank.json:", err);
    }
  }

  // Fallback defaults if bank.json cannot be read
  cachedBank = {
    industries: ["EC・オンライン通販", "フィンテック・ネット銀行", "ヘルスケア・医療データ分析", "ソーシャルゲーム"],
    triggers: ["アクセス急増による負荷", "RTO 5分/RPO 1分の要件", "オンプレミスからAWSへの移行"],
    constraints: ["運用オーバーヘッド最小化", "コスト最安構成", "マルチリージョンActive-Active"],
    services: ["Amazon Aurora", "Amazon S3", "AWS Lambda", "Amazon DynamoDB", "Amazon ECS", "AWS Transit Gateway"],
    patterns: ["静的Web + CloudFront + S3", "サーバーレス API", "マルチAZ EC2 + ALB + RDS"],
  };
  return cachedBank!;
}

/**
 * Retrieves the least-used AWS service from Firestore subcollection meta/serviceStats/{serviceId}
 */
export async function getLeastUsedService(db: any): Promise<string> {
  const bank = loadBank();
  try {
    const statsSnapshot = await db.collection("meta").doc("serviceStats").collection("services").get();
    const statsMap: Record<string, number> = {};
    
    statsSnapshot.forEach((doc: any) => {
      statsMap[doc.id] = doc.data().count || 0;
    });

    // Find candidate services from bank with lowest count
    let minCount = Infinity;
    let candidates: string[] = [];

    for (const service of bank.services) {
      const sanitizedId = service.replace(/[^a-zA-Z0-9_-]/g, "_");
      const count = statsMap[sanitizedId] ?? 0;
      if (count < minCount) {
        minCount = count;
        candidates = [service];
      } else if (count === minCount) {
        candidates.push(service);
      }
    }

    if (candidates.length > 0) {
      // Pick random among least-used candidates
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      return chosen;
    }
  } catch (err) {
    console.error("Error fetching least-used service stats:", err);
  }

  // Fallback random service
  return bank.services[Math.floor(Math.random() * bank.services.length)];
}

/**
 * Increment serviceUsage count in Firestore meta/serviceStats/{serviceId} using transaction & FieldValue.increment(1)
 */
export async function incrementServiceUsage(db: any, serviceName: string): Promise<void> {
  if (!serviceName) return;
  const sanitizedId = serviceName.replace(/[^a-zA-Z0-9_-]/g, "_");
  const docRef = db.collection("meta").doc("serviceStats").collection("services").doc(sanitizedId);

  try {
    await db.runTransaction(async (transaction: any) => {
      const doc = await transaction.get(docRef);
      if (!doc.exists) {
        transaction.set(docRef, { name: serviceName, count: 1 });
      } else {
        transaction.update(docRef, { count: FieldValue.increment(1) });
      }
    });
  } catch (err) {
    console.error(`Failed to increment service usage for ${serviceName}:`, err);
  }
}

/**
 * Builds a single seed string sampling ONE item per category
 */
export async function buildSingleSeed(db: any): Promise<{ seedText: string; requiredService: string }> {
  const bank = loadBank();
  const leastUsedService = await getLeastUsedService(db);

  const industry = bank.industries[Math.floor(Math.random() * bank.industries.length)];
  const trigger = bank.triggers[Math.floor(Math.random() * bank.triggers.length)];
  const constraint = bank.constraints[Math.floor(Math.random() * bank.constraints.length)];
  const randNonce = Math.floor(Math.random() * 1000000);

  const seedText = `業界ヒント:${industry} / きっかけ:${trigger} / 制約ヒント:${constraint} / 技術:${leastUsedService} / nonce:${randNonce}`;

  return {
    seedText,
    requiredService: leastUsedService,
  };
}

/**
 * Checks similarity of a new scenario embedding against existing scenarios in Firestore
 */
export async function isTooSimilarScenario(
  ai: GoogleGenAI,
  db: any,
  uid: string,
  scenarioText: string
): Promise<{ isSimilar: boolean; maxScore: number }> {
  try {
    const embedRes = await ai.models.embedContent({
      model: "text-embedding-004",
      contents: scenarioText,
    });
    const values = (embedRes as any).embedding?.values || (embedRes as any).embeddings?.[0]?.values;
    if (!Array.isArray(values)) {
      return { isSimilar: false, maxScore: 0 };
    }

    // Segment-based rather than a template literal: a uid containing "/"
    // would otherwise address a different collection entirely.
    const snapshot = await knowledgeCollection(db, uid).get();
    let maxScore = 0;

    snapshot.forEach((doc: any) => {
      const data = doc.data();
      if (data.embedding && Array.isArray(data.embedding)) {
        const sim = cosineSimilarity(values, data.embedding);
        if (sim > maxScore) {
          maxScore = sim;
        }
      }
    });

    return {
      isSimilar: maxScore >= THRESHOLDS.SIMILARITY_BLOCK,
      maxScore: Math.round(maxScore * 1000) / 1000,
    };
  } catch (err) {
    console.error("Error in isTooSimilarScenario:", err);
    return { isSimilar: false, maxScore: 0 };
  }
}
