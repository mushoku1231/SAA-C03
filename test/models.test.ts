/**
 * モデル名の回帰テスト。
 *
 * 既定モデル `google/gemini-2.0-flash-001` と最終フォールバック
 * `meta-llama/llama-3.3-70b-instruct:free` は **OpenRouter に存在しません**でした。
 * checkAiStatus は指定モデルをフォールバックなしで厳密に叩くため、正しい API
 * キーがあっても疎通確認が 404 で失敗していました。
 *
 * さらに、この症状は過去に気づかれていながら「モデル一覧から
 * "gemini-2.0-flash" を含む文字列を除去する」フィルタが5箇所に入れられただけで、
 * 既定値そのものは直っていませんでした。原因ではなく症状を消していた形です。
 *
 * ネットワークを使うテストは既定でスキップします（CI をオフラインでも通すため）。
 * 実在確認は `RUN_NETWORK_TESTS=1 npm test` で実行してください。
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import {
  DEFAULT_OPENROUTER_MODEL,
  OPENROUTER_FALLBACK_MODELS,
  GEMINI_FALLBACK_MODELS,
  DEFAULT_EMBEDDING_MODEL,
  DUMMY_EMBEDDING_DIMENSIONS,
  EMBEDDING_OUTPUT_DIMENSIONS,
} from "../src/shared/models";

function readCode(path: string): string {
  return fs
    .readFileSync(path, "utf-8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("モデル定義の形", () => {
  it("既定モデルがフォールバック一覧の先頭にある", () => {
    expect(OPENROUTER_FALLBACK_MODELS[0]).toBe(DEFAULT_OPENROUTER_MODEL);
  });

  it("フォールバック一覧に重複が無い", () => {
    expect(new Set(OPENROUTER_FALLBACK_MODELS).size).toBe(OPENROUTER_FALLBACK_MODELS.length);
  });

  it("OpenRouter のモデル id は provider/model 形式", () => {
    for (const m of OPENROUTER_FALLBACK_MODELS) {
      expect(m).toMatch(/^[a-z0-9-]+\/[a-z0-9.\-]+(:free)?$/i);
    }
  });

  it("ダミー生成の次元数が定数と一致する", async () => {
    // API モデルの次元数(gemini-embedding-001 は 3072)とは意図的に別物。
    // comparableSimilarity が kind 違いを比較しないので揃える必要がない。
    const { generateDummyEmbedding } = await import("../src/shared/embedding");
    expect(generateDummyEmbedding("x")).toHaveLength(DUMMY_EMBEDDING_DIMENSIONS);
  });

  it("Gemini のフォールバック一覧が空でない", () => {
    expect(GEMINI_FALLBACK_MODELS.length).toBeGreaterThan(0);
  });
});

describe("モデル名がコードに直書きされていない", () => {
  const serverSrc = readCode("server.ts");
  const appSrc = readCode("src/App.tsx");
  const settingsSrc = readCode("src/components/AiSettingsModal.tsx");

  it("server.ts が src/shared/models から取っている", () => {
    expect(serverSrc).toMatch(/from "\.\/src\/shared\/models"/);
  });

  it("存在しなかったモデル名が復活していない", () => {
    for (const src of [serverSrc, appSrc, settingsSrc]) {
      expect(src).not.toContain("google/gemini-2.0-flash-001");
      expect(src).not.toContain("meta-llama/llama-3.3-70b-instruct:free");
    }
  });

  it("症状を隠すフィルタが復活していない", () => {
    // 「一覧から gemini-2.0-flash を除去する」回避策。原因は既定値側にあった。
    for (const src of [serverSrc, appSrc, settingsSrc]) {
      expect(src).not.toMatch(/includes\("gemini-2\.0-flash"\)/);
    }
  });

  it("クライアントも共有定義を使っている", () => {
    expect(appSrc).toMatch(/DEFAULT_OPENROUTER_MODEL/);
    expect(settingsSrc).toMatch(/from "\.\.\/shared\/models"/);
  });
});

/**
 * 実際に OpenRouter のカタログと突き合わせる。
 * モデルは予告なく提供終了するため、既定でスキップし、明示的に有効化する。
 */
describe.skipIf(!process.env.RUN_NETWORK_TESTS)("OpenRouter カタログとの突き合わせ", () => {
  it("フォールバック一覧のモデルがすべて実在する", async () => {
    const res = await fetch("https://openrouter.ai/api/v1/models");
    expect(res.ok).toBe(true);
    const ids = new Set(((await res.json()) as any).data.map((m: any) => m.id));
    const missing = OPENROUTER_FALLBACK_MODELS.filter((m) => !ids.has(m));
    expect(missing).toEqual([]);
  }, 30000);
});

describe("埋め込みモデル", () => {
  it("既定値が設定されている", () => {
    expect(DEFAULT_EMBEDDING_MODEL).toBeTruthy();
  });

  // text-embedding-004 は Google AI Studio 上で 404 になることを確認済み。
  // どのモデルが使えるかは GET /api/diagnostics の ListModels で判明する。
  it("提供終了した text-embedding-004 が既定に戻っていない", () => {
    // ListModels に無く、embedContent は 404 を返す。
    expect(DEFAULT_EMBEDDING_MODEL).not.toBe("text-embedding-004");
  });

  it("実測で選んだモデルと次元数が使われている", () => {
    // gemini-embedding-001 @768 は実測で全項目最良だった:
    //   768次元 ~6KB/件 309ms  (OpenRouter 無料勢は 2048次元 ~16KB 576-804ms)
    expect(DEFAULT_EMBEDDING_MODEL).toBe("gemini-embedding-001");
    expect(EMBEDDING_OUTPUT_DIMENSIONS).toBe(768);
  });
});
