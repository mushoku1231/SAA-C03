/**
 * Runtime environment probe.
 *
 * Written because the deployed environment (Google AI Studio) behaves
 * differently from local in ways that are not documented anywhere we can read:
 * `text-embedding-004` returns 404 for embedContent, and OpenRouter does not
 * respond. Rather than guessing, this asks the environment directly.
 *
 * Deliberately reports no secret values -- only whether a variable is set and
 * what its shape looks like.
 */

export interface ProbeResult {
  name: string;
  ok: boolean;
  detail: string;
  ms: number;
}

async function timed(name: string, fn: () => Promise<string>): Promise<ProbeResult> {
  const started = Date.now();
  try {
    const detail = await fn();
    return { name, ok: true, detail, ms: Date.now() - started };
  } catch (err) {
    return {
      name,
      ok: false,
      detail: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      ms: Date.now() - started,
    };
  }
}

/**
 * Describe a secret without revealing it: only whether it is set.
 * The length and first characters used to be included, which narrows a key
 * down for anyone who can read the diagnostics report.
 */
export function describeKey(value: string | undefined): string {
  if (!value) return "unset";
  return value.trim() ? "set" : "empty";
}

/**
 * Ask the Gemini REST API which models exist and which methods they support.
 *
 * The 404 we get for text-embedding-004 says literally "Call
 * ModelService.ListModels to see the list of available models and their
 * supported methods" -- so we do exactly that instead of guessing at names.
 */
export async function listGeminiModels(apiKey: string): Promise<{
  all: Array<{ name: string; methods: string[] }>;
  embedding: string[];
  generation: string[];
}> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=200`
  );
  if (!res.ok) {
    throw new Error(`ListModels failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  const body: any = await res.json();
  const all = (body.models || []).map((m: any) => ({
    name: String(m.name || "").replace(/^models\//, ""),
    methods: m.supportedGenerationMethods || [],
  }));
  return {
    all,
    embedding: all.filter((m: any) => m.methods.includes("embedContent")).map((m: any) => m.name),
    generation: all.filter((m: any) => m.methods.includes("generateContent")).map((m: any) => m.name),
  };
}

/**
 * Can this environment reach the open internet, or only Google?
 *
 * Three probes so the answer is unambiguous:
 *  - a Google host that should always work (control)
 *  - openrouter.ai without a key (a 401 still proves the network path works)
 *  - an unrelated host (distinguishes "OpenRouter is blocked" from "all
 *    non-Google egress is blocked")
 */
export async function probeEgress(): Promise<ProbeResult[]> {
  const withTimeout = (ms: number) => AbortSignal.timeout(ms);

  return Promise.all([
    timed("google (control)", async () => {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models", {
        signal: withTimeout(8000),
      });
      return `HTTP ${r.status} (401/403 is expected without a key -- it proves the route works)`;
    }),
    timed("openrouter.ai/api/v1/models", async () => {
      const r = await fetch("https://openrouter.ai/api/v1/models", { signal: withTimeout(8000) });
      return `HTTP ${r.status}`;
    }),
    timed("openrouter.ai chat/completions (no key)", async () => {
      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "x", messages: [] }),
        signal: withTimeout(8000),
      });
      return `HTTP ${r.status} (401 would prove the route works)`;
    }),
    timed("example.com (unrelated host)", async () => {
      const r = await fetch("https://example.com", { signal: withTimeout(8000) });
      return `HTTP ${r.status}`;
    }),
  ]);
}

/**
 * Free embedding models on OpenRouter, as candidates to measure.
 *
 * Their output dimension is not published in the model metadata, and the
 * default /api/v1/models listing does not even include embedding models -- so
 * the only way to learn the vector size, and whether the free tier answers at
 * all, is to call them.
 */
export const OPENROUTER_EMBEDDING_CANDIDATES = [
  // Text-only, described as optimised for retrieval/RAG. The natural fit: this
  // app embeds questions and explanations, never images.
  "nvidia/nemotron-3-embed-1b:free",
  // Multimodal. Listed for comparison only; the image capability is unused
  // here and the larger context does not help a single-vector encoder.
  "nvidia/llama-nemotron-embed-vl-1b-v2:free",
];

/**
 * Call OpenRouter's OpenAI-compatible embeddings endpoint and report the
 * vector size.
 *
 * Note this is a different request shape from Gemini's embedContent, which is
 * why adopting one of these models is not just a name change.
 */
export async function probeOpenRouterEmbedding(apiKey: string, model: string): Promise<ProbeResult> {
  return timed(`openrouter embeddings: ${model}`, async () => {
    const res = await fetch("https://openrouter.ai/api/v1/embeddings", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://ai.studio",
        "X-Title": "SAA-C03 Learning App",
      },
      body: JSON.stringify({ model, input: "AWS SAA-C03 の接続テスト用テキスト" }),
      signal: AbortSignal.timeout(20000),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${JSON.stringify(body?.error?.message || body).slice(0, 200)}`);
    }
    const values = body?.data?.[0]?.embedding;
    if (!Array.isArray(values)) {
      return `OK but unexpected shape: ${JSON.stringify(body).slice(0, 160)}`;
    }
    // Dimension drives storage: 3072 floats is roughly 24KB per document as
    // JSON, 768 is roughly 6KB.
    const kbPerDoc = ((values.length * 8) / 1024).toFixed(1);
    return `OK, ${values.length} dimensions (~${kbPerDoc}KB/doc as JSON)`;
  });
}

/**
 * Check a model id against OpenRouter's public catalogue.
 *
 * The catalogue needs no API key, so this distinguishes "your key is wrong"
 * from "that model does not exist" -- a distinction the raw 404 does not make,
 * and the reason a valid key appeared to be broken.
 */
export async function checkOpenRouterModel(model: string): Promise<{
  exists: boolean;
  suggestions: string[];
  detail: string;
}> {
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return { exists: true, suggestions: [], detail: `catalogue unavailable (HTTP ${res.status})` };
    }
    const body: any = await res.json();
    const ids: string[] = (body.data || []).map((m: any) => m.id);
    if (ids.includes(model)) {
      return { exists: true, suggestions: [], detail: "model exists in the catalogue" };
    }
    // Free models that advertise JSON mode -- what this app needs.
    const suggestions = (body.data || [])
      .filter(
        (m: any) =>
          String(m.id).endsWith(":free") &&
          (m.supported_parameters || []).some((p: string) =>
            /response_format|structured_outputs/.test(p)
          )
      )
      .map((m: any) => m.id)
      .slice(0, 5);
    return { exists: false, suggestions, detail: `"${model}" is not in OpenRouter's catalogue` };
  } catch (err) {
    // Network failure here is itself informative (egress blocked).
    return {
      exists: true,
      suggestions: [],
      detail: `could not reach the catalogue: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Try a single embedding model and report exactly what came back.
 *
 * `dimensions` asks the model for a shorter vector. gemini-embedding-001
 * defaults to 3072 floats -- roughly 24KB per document once serialised, four
 * times what the retired text-embedding-004 produced -- so whether it honours
 * a smaller value decides how much the stored data grows.
 */
export async function probeEmbeddingModel(
  apiKey: string,
  model: string,
  dimensions?: number
): Promise<ProbeResult> {
  const label = dimensions ? `embedContent: ${model} @${dimensions}d` : `embedContent: ${model}`;
  return timed(label, async () => {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: `models/${model}`,
          content: { parts: [{ text: "接続テスト" }] },
          ...(dimensions ? { outputDimensionality: dimensions } : {}),
        }),
        signal: AbortSignal.timeout(15000),
      }
    );
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${JSON.stringify(body?.error?.message || body).slice(0, 200)}`);
    }
    const values = body?.embedding?.values;
    return Array.isArray(values) ? `OK, ${values.length} dimensions` : `OK but no values: ${JSON.stringify(body).slice(0, 120)}`;
  });
}
