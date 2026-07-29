/**
 * Embedding vectors and the rule for when two of them may be compared.
 *
 * The network call itself stays in server.ts (it needs the AI client); this
 * module holds the parts that are pure and therefore testable.
 */
import { cosineSimilarity } from "./similarity";

/**
 * NOTE: this module is imported by the browser bundle. It must not read
 * `process.env` -- `process` does not exist there, and Vite does not tree-shake
 * in dev, so a single reference throws ReferenceError and the whole app fails
 * to load. test/browser-safety.test.ts enforces this.
 */

/**
 * Embedding model.
 *
 * `text-embedding-004` was retired: ListModels no longer offers it and
 * embedContent returns
 *   "models/text-embedding-004 is not found for API version v1beta"
 *
 * `gemini-embedding-001` was measured against the live API from the deployed
 * runtime: 3072 dimensions by default, ~319ms. The free OpenRouter embedding
 * models were measured too and lost on every axis (2048 dims, ~16KB per
 * document, 576-804ms, plus a separate OpenAI-compatible request shape).
 */
export const EMBEDDING_MODEL = "gemini-embedding-001";

/**
 * Vector length requested from the API.
 *
 * The model defaults to 3072 floats -- about 24KB per document once
 * serialised. It honours `outputDimensionality: 768` (verified against the
 * live API), which cuts that to about 6KB for a marginal accuracy cost, so
 * that is what we ask for.
 *
 * Note that below the native 3072 the returned vector is not unit-normalised.
 * That is fine here because cosineSimilarity() divides by both magnitudes, so
 * the score is scale-invariant -- but a switch to raw dot product would need
 * normalisation added first.
 */
export const EMBEDDING_OUTPUT_DIMENSIONS = 768;

/**
 * Length of the locally generated stand-in vector.
 *
 * Deliberately a separate constant from EMBEDDING_OUTPUT_DIMENSIONS even
 * though both are currently 768. They answer different questions ("how big a
 * vector do we ask the API for" vs "how big a vector do we fabricate offline"),
 * and changing the API dimension must not silently change the dummy: every
 * dummy vector carries the kind "dummy", so old and new ones would be compared
 * against each other at mismatched lengths.
 */
export const DUMMY_EMBEDDING_DIMENSIONS = 768;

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
