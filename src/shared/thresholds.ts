/**
 * Tuning constants shared by the Express server, the client and the Cloud
 * Functions implementation.
 *
 * These lived in `functions/src/config/thresholds.ts` while `server.ts` -- the
 * code that actually runs -- carried its own inline copies, and the two
 * disagreed: 0.82/0.75 there versus 0.92/0.85 here. README and the run skill
 * both documented 0.92/0.85, so the deployed-but-unused implementation was the
 * outlier. Unified on the documented values; this file is now the only place
 * they are defined.
 */
export const THRESHOLDS = {
  /** Cosine similarity at or above which a save is refused as a duplicate. */
  SIMILARITY_BLOCK: 0.92,
  /** Cosine similarity at or above which a save succeeds but is flagged. */
  SIMILARITY_WARN: 0.85,

  /** Target length band for a generated answer choice, in words. */
  CHOICE_WORDS_MIN: 28,
  CHOICE_WORDS_MAX: 35,
  /** Minimum average Jaccard overlap between choices, so they stay on-topic. */
  JACCARD_CATEGORY_MIN: 0.5,

  MAX_GENERATION_RETRIES: 3,
  DAILY_QUOTA_LIMIT: 10,
  MINUTE_QUOTA_LIMIT: 5,
} as const;
