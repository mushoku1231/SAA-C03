/**
 * Vector similarity and the duplicate-detection rule.
 *
 * Extracted from `functions/src/index.ts`, which was both the home of these
 * pure helpers and the Cloud Functions entry point -- so importing them (as the
 * unit test did) evaluated the whole production module, and `sampler.ts`
 * importing `cosineSimilarity` back from `index.ts` formed an import cycle.
 */
import { THRESHOLDS } from "./thresholds";

export function cosineSimilarity(vecA: number[], vecB: number[]): number {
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

export interface DeduplicationResult {
  duplicate: boolean;
  warning: string | null;
  similarId: string | null;
  similarityScore: number;
  /** How many candidates were actually scored (see the caller's kind filter). */
  comparedCount: number;
}

/**
 * Score a new vector against existing ones and apply the duplicate thresholds.
 *
 * Callers are responsible for passing only comparable vectors: a similarity
 * between embeddings produced by different generators is noise, not a weak
 * signal. See `comparableSimilarity` in server.ts.
 */
export function checkDeduplication(
  newEmbedding: number[],
  existingItems: { id: string; embedding?: number[] }[]
): DeduplicationResult {
  let maxScore = 0;
  let similarId: string | null = null;
  let comparedCount = 0;

  for (const item of existingItems) {
    if (item.embedding && Array.isArray(item.embedding) && item.embedding.length > 0) {
      comparedCount++;
      const score = cosineSimilarity(newEmbedding, item.embedding);
      if (score > maxScore) {
        maxScore = score;
        similarId = item.id;
      }
    }
  }

  const similarityScore = Math.round(maxScore * 1000) / 1000;

  if (maxScore >= THRESHOLDS.SIMILARITY_BLOCK) {
    return {
      duplicate: true,
      warning: `重複ブロック: 既存ナレッジ(${similarId})と類似度 ${similarityScore} (閾値 ${THRESHOLDS.SIMILARITY_BLOCK}以上) です。`,
      similarId,
      similarityScore,
      comparedCount,
    };
  }
  if (maxScore >= THRESHOLDS.SIMILARITY_WARN) {
    return {
      duplicate: false,
      warning: `警告: 既存ナレッジ(${similarId})と類似しています (類似度: ${similarityScore})`,
      similarId,
      similarityScore,
      comparedCount,
    };
  }
  return {
    duplicate: false,
    warning: null,
    similarId: null,
    similarityScore,
    comparedCount,
  };
}
