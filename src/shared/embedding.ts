/**
 * Embedding vectors and the rule for when two of them may be compared.
 *
 * The network call itself stays in server.ts (it needs the AI client); this
 * module holds the parts that are pure and therefore testable.
 */
import { cosineSimilarity } from "./similarity";

export const EMBEDDING_MODEL = "text-embedding-004";
export const EMBEDDING_DIMENSIONS = 768;

/**
 * How a stored vector was produced. Vectors of different kinds live in
 * unrelated spaces, so a similarity between them is noise, not a weak signal.
 */
export type EmbeddingKind = typeof EMBEDDING_MODEL | "dummy";

export interface GeneratedEmbedding {
  values: number[];
  kind: EmbeddingKind;
}

/**
 * Deterministic stand-in used when no embedding API is configured.
 *
 * It is a positional hash, not a semantic encoder: identical text yields an
 * identical vector (so exact duplicates score 1.0), but paraphrases score near
 * zero. That is the honest limit of duplicate detection without an API key.
 */
export function generateDummyEmbedding(text: string): number[] {
  const vec = new Array(EMBEDDING_DIMENSIONS).fill(0);
  for (let i = 0; i < text.length; i++) {
    const charCode = text.charCodeAt(i);
    const idx = (charCode * (i + 1)) % EMBEDDING_DIMENSIONS;
    vec[idx] = Math.sin(charCode + i);
  }
  const norm = Math.sqrt(vec.reduce((sum, val) => sum + val * val, 0)) || 1;
  return vec.map((v) => v / norm);
}

/** Documents written before `embeddingKind` existed all hold dummy vectors. */
export function embeddingKindOf(doc: { embeddingKind?: string }): EmbeddingKind {
  return doc.embeddingKind === EMBEDDING_MODEL ? EMBEDDING_MODEL : "dummy";
}

/**
 * Cosine similarity, or null when the two vectors are not comparable.
 *
 * Returning null rather than 0 matters: 0 reads as "checked and unrelated",
 * null as "cannot be checked". Mixed kinds occur legitimately -- documents
 * saved before an API key was configured sit alongside newer ones.
 */
export function comparableSimilarity(
  query: GeneratedEmbedding,
  doc: { embedding: number[]; embeddingKind?: string }
): number | null {
  if (embeddingKindOf(doc) !== query.kind) return null;
  return cosineSimilarity(query.values, doc.embedding);
}
