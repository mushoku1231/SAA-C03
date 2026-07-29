/**
 * Embedding vectors and the rule for when two of them may be compared.
 *
 * The network call itself stays in server.ts (it needs the AI client); this
 * module holds the parts that are pure and therefore testable.
 */
import { cosineSimilarity } from "./similarity";

/**
 * Embedding model.
 *
 * `text-embedding-004` was retired: ListModels no longer offers it and
 * embedContent returns
 *   "models/text-embedding-004 is not found for API version v1beta"
 * The current models (`gemini-embedding-001`, `gemini-embedding-2`) were
 * verified to work from the deployed runtime.
 *
 * Overridable so a model change does not need a code change -- the kind is
 * recorded per document, so old vectors simply stop being compared rather than
 * becoming wrong.
 */
export const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL_ID || "gemini-embedding-001";

/**
 * Length of the locally generated stand-in vector.
 *
 * This is NOT the API model's dimension -- gemini-embedding-001 returns 3072.
 * The two never need to match: comparableSimilarity() refuses to compare
 * vectors of different kinds, so a dummy is only ever measured against another
 * dummy. Kept at 768 because a bigger stand-in would inflate the stored
 * documents for no benefit.
 */
export const DUMMY_EMBEDDING_DIMENSIONS = 768;

/**
 * Optional request for a smaller vector from the API.
 *
 * gemini-embedding-001 defaults to 3072 floats -- about 24KB per document as
 * JSON, four times what text-embedding-004 produced. Set
 * EMBEDDING_OUTPUT_DIMENSIONS to trade a little accuracy for storage; leave it
 * unset to take the model's default.
 */
export const EMBEDDING_OUTPUT_DIMENSIONS = process.env.EMBEDDING_OUTPUT_DIMENSIONS
  ? Number(process.env.EMBEDDING_OUTPUT_DIMENSIONS)
  : undefined;

/**
 * How a stored vector was produced. Vectors of different kinds live in
 * unrelated spaces, so a similarity between them is noise, not a weak signal.
 * A string rather than a union of literals because the model is configurable.
 */
export type EmbeddingKind = string;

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
  const vec = new Array(DUMMY_EMBEDDING_DIMENSIONS).fill(0);
  for (let i = 0; i < text.length; i++) {
    const charCode = text.charCodeAt(i);
    const idx = (charCode * (i + 1)) % DUMMY_EMBEDDING_DIMENSIONS;
    vec[idx] = Math.sin(charCode + i);
  }
  const norm = Math.sqrt(vec.reduce((sum, val) => sum + val * val, 0)) || 1;
  return vec.map((v) => v / norm);
}

/**
 * Documents written before `embeddingKind` existed all hold dummy vectors.
 *
 * Anything else is taken at face value: if the embedding model changes, old
 * documents keep their old kind and are simply no longer comparable, which is
 * the correct outcome -- a similarity across two different embedding spaces is
 * noise. Re-embed them with `npm run reembed` to bring them back into scope.
 */
export function embeddingKindOf(doc: { embeddingKind?: string }): EmbeddingKind {
  return doc.embeddingKind || "dummy";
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
