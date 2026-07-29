/**
 * AI model identifiers, in one place.
 *
 * These were scattered across six locations with three different values, and
 * two of them did not exist on OpenRouter at all:
 *
 *   google/gemini-2.0-flash-001            <- 404. Was the default in
 *                                             getAIRequestKeys() and
 *                                             callOpenRouter().
 *   meta-llama/llama-3.3-70b-instruct:free <- 404. Was the last fallback.
 *
 * Because `checkAiStatus` tests the requested model strictly (no fallback),
 * the bad default made the connection check fail even with a valid key. The
 * symptom had been noticed before and worked around by five separate filters
 * that stripped the string "gemini-2.0-flash" from model lists -- treating the
 * output rather than the cause. Those filters are gone; the defaults below are
 * verified against https://openrouter.ai/api/v1/models.
 *
 * When a model stops existing, `checkAiStatus` now reports it by name instead
 * of failing opaquely.
 */

/**
 * Default OpenRouter model.
 * Free tier, 262k context, supports response_format (JSON mode) -- which
 * generateAIText relies on for every structured call.
 */
export const DEFAULT_OPENROUTER_MODEL = "google/gemma-4-31b-it:free";

/**
 * Tried in order when the requested model fails (rate limit, outage,
 * retirement). All verified to exist and to support JSON mode.
 */
export const OPENROUTER_FALLBACK_MODELS = [
  DEFAULT_OPENROUTER_MODEL,
  "google/gemma-4-26b-a4b-it:free",
  "openai/gpt-oss-20b:free",
];

/**
 * Gemini generation models, tried in order.
 *
 * NOTE: unverified. `text-embedding-004` returns 404 in the Google AI Studio
 * runtime, so this whole set of names is suspect there. Run GET
 * /api/diagnostics on the deployed app -- it calls ListModels and reports what
 * the key can actually use.
 */
export const GEMINI_FALLBACK_MODELS = ["gemini-2.0-flash", "gemini-2.0-flash-lite", "gemini-1.5-flash"];

/**
 * The embedding model and its dimension are defined in ./embedding.ts, next to
 * the code that produces and compares vectors -- keeping them apart would be
 * the same "defined in two places" mistake this file exists to fix.
 * Re-exported here so callers have one import for model configuration.
 *
 * NOTE: text-embedding-004 is confirmed to 404 under Google AI Studio:
 *   "models/text-embedding-004 is not found for API version v1beta, or is not
 *    supported for embedContent"
 * GET /api/diagnostics calls ListModels and reports what the key can use.
 */
export { EMBEDDING_MODEL as DEFAULT_EMBEDDING_MODEL, EMBEDDING_DIMENSIONS } from "./embedding";
