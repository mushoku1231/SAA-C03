/**
 * Re-generate the embedding vectors in data/knowledge_db.json.
 *
 * Why this exists: getEmbedding() tags every vector with how it was produced
 * (`embeddingKind`), and vectors of different kinds are never compared -- a
 * similarity between a positional-hash dummy and a semantic embedding is
 * noise, not a weak signal. So documents saved before an API key was
 * configured stay invisible to search and duplicate detection until they are
 * re-embedded. This script does that in one pass.
 *
 *   npm run reembed            # re-embed documents whose kind differs
 *   npm run reembed -- --all   # re-embed everything
 *   npm run reembed -- --dry   # report only, write nothing
 *
 * Stop the dev server first: it holds the store in memory and would overwrite
 * the file on its next save.
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import { GoogleGenAI } from "@google/genai";
import {
  EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  generateDummyEmbedding,
  embeddingKindOf,
} from "../src/shared/embedding";

const DB_FILE = path.join(process.cwd(), "data", "knowledge_db.json");
const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry");
const FORCE_ALL = args.includes("--all");

function fail(message: string): never {
  console.error(`\n[reembed] ${message}\n`);
  process.exit(1);
}

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  fail(
    "GEMINI_API_KEY is not set, so there is no embedding API to call.\n" +
      "Set it in .env and re-run. (Without a key every vector stays 'dummy',\n" +
      "which is self-consistent and still detects exact-duplicate text.)"
  );
}
const ai = new GoogleGenAI({ apiKey });

if (!fs.existsSync(DB_FILE)) fail(`${DB_FILE} does not exist.`);

const raw = fs.readFileSync(DB_FILE, "utf-8");
let db: any;
try {
  db = JSON.parse(raw);
} catch (err) {
  fail(`${DB_FILE} could not be parsed: ${err}`);
}
if (!Array.isArray(db.knowledge)) fail("knowledge is missing or not an array.");

/** Same text the server embeds, so scores stay comparable across both paths. */
function embedTextFor(doc: any): string {
  if (doc.type === "guide") {
    return `${doc.guide?.theme || doc.question} ${doc.sourceSession} ${(doc.tags || []).join(" ")} ${doc.domain} 解説`;
  }
  return `${doc.question} ${doc.explanation || ""} ${doc.sourceSession} ${(doc.tags || []).join(" ")}`;
}

async function embed(text: string): Promise<number[]> {
  const res: any = await ai.models.embedContent({ model: EMBEDDING_MODEL, contents: text });
  const values = res.embedding?.values || res.embeddings?.[0]?.values;
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error("embedding response contained no values");
  }
  return values;
}

async function main() {
  const targets = db.knowledge.filter(([, doc]: [string, any]) =>
    FORCE_ALL ? true : embeddingKindOf(doc) !== EMBEDDING_MODEL
  );

  console.log(`[reembed] ${db.knowledge.length} documents, ${targets.length} to re-embed.`);
  if (targets.length === 0) {
    console.log("[reembed] Nothing to do.");
    return;
  }
  if (DRY_RUN) {
    for (const [id, doc] of targets) {
      console.log(`  would re-embed ${id} (currently ${embeddingKindOf(doc)})`);
    }
    console.log("\n[reembed] --dry: no changes written.");
    return;
  }

  // One generation of backup, same convention as the server's atomic save.
  const backup = `${DB_FILE}.reembed-backup`;
  fs.copyFileSync(DB_FILE, backup);
  console.log(`[reembed] Backup written to ${backup}`);

  let done = 0;
  let failed = 0;
  for (const entry of targets) {
    const [id, doc] = entry as [string, any];
    try {
      const values = await embed(embedTextFor(doc));
      if (values.length !== EMBEDDING_DIMENSIONS) {
        console.warn(`  ${id}: unexpected dimension ${values.length}, keeping the existing vector`);
        failed++;
        continue;
      }
      doc.embedding = values;
      doc.embeddingKind = EMBEDDING_MODEL;
      done++;
      console.log(`  ${id}: re-embedded`);
    } catch (err) {
      // Keep going: a partial migration is fine because embeddingKind records
      // per-document which ones succeeded.
      failed++;
      console.warn(`  ${id}: FAILED (${err instanceof Error ? err.message : String(err)})`);
    }
  }

  if (done > 0) {
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf-8");
    fs.renameSync(tmp, DB_FILE);
  }

  console.log(`\n[reembed] Done: ${done} re-embedded, ${failed} failed.`);
  if (failed > 0) {
    console.log("[reembed] Failed documents kept their previous vector and kind; re-run to retry them.");
  }
  // Sanity: the dummy generator must still produce the same dimension, or the
  // two kinds could not coexist in one store.
  if (generateDummyEmbedding("x").length !== EMBEDDING_DIMENSIONS) {
    console.warn("[reembed] WARNING: dummy embedding dimension no longer matches the API's.");
  }
}

main().catch((err) => {
  console.error("[reembed] Unexpected failure:", err);
  process.exit(1);
});
