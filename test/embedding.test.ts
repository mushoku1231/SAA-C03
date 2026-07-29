/**
 * C-1 の回帰テスト: 保存と検索で同じ生成方式を使うこと。
 *
 * 旧実装は保存時にダミー (文字コードの sin 値)、検索時に実 text-embedding-004
 * を使っていた。無関係な空間のベクトル同士の内積なので類似度は純粋なノイズで
 * (seed 3件の相互類似度は実測 -0.07〜0.09)、0.92 の重複ブロックは一度も
 * 発動しなかった。
 */
import { describe, it, expect } from "vitest";
import {
  EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  generateDummyEmbedding,
  embeddingKindOf,
  comparableSimilarity,
  GeneratedEmbedding,
} from "../src/shared/embedding";

const dummy = (text: string): GeneratedEmbedding => ({ values: generateDummyEmbedding(text), kind: "dummy" });

describe("generateDummyEmbedding", () => {
  it("常に規定の次元数を返す", () => {
    expect(generateDummyEmbedding("短い")).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(generateDummyEmbedding("")).toHaveLength(EMBEDDING_DIMENSIONS);
  });

  it("決定的: 同じ入力は同じベクトル", () => {
    expect(generateDummyEmbedding("同じ文字列")).toEqual(generateDummyEmbedding("同じ文字列"));
  });

  it("正規化されている (空文字を除く)", () => {
    const v = generateDummyEmbedding("AWS SAA-C03");
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    expect(norm).toBeCloseTo(1, 6);
  });

  it("空文字でもゼロ除算しない", () => {
    expect(generateDummyEmbedding("").every((v) => v === 0)).toBe(true);
  });
});

describe("embeddingKindOf: 旧ドキュメントの既定", () => {
  it("embeddingKind が無ければ dummy 扱い", () => {
    expect(embeddingKindOf({})).toBe("dummy");
  });

  it("既知のモデル名ならそのモデル", () => {
    expect(embeddingKindOf({ embeddingKind: EMBEDDING_MODEL })).toBe(EMBEDDING_MODEL);
  });

  it("未知の値は dummy に倒す", () => {
    expect(embeddingKindOf({ embeddingKind: "なにか別のモデル" })).toBe("dummy");
  });
});

describe("comparableSimilarity: 生成方式が違えば比較しない", () => {
  it("同一テキストなら 1.0 (完全重複を検出できる)", () => {
    const text = "VPCエンドポイントでS3へプライベート接続する";
    const score = comparableSimilarity(dummy(text), {
      embedding: generateDummyEmbedding(text),
      embeddingKind: "dummy",
    });
    expect(score).toBeCloseTo(1.0, 6);
  });

  it("無関係なテキストは低スコア", () => {
    const score = comparableSimilarity(dummy("VPCエンドポイント"), {
      embedding: generateDummyEmbedding("まったく無関係な文字列 zzz"),
      embeddingKind: "dummy",
    })!;
    expect(Math.abs(score)).toBeLessThan(0.5);
  });

  it("方式が違えば null を返す (0 ではない)", () => {
    const score = comparableSimilarity(
      { values: generateDummyEmbedding("x"), kind: EMBEDDING_MODEL },
      { embedding: generateDummyEmbedding("x"), embeddingKind: "dummy" }
    );
    expect(score).toBeNull();
  });

  it("旧ドキュメント (embeddingKind 無し) は dummy クエリとだけ比較する", () => {
    const doc = { embedding: generateDummyEmbedding("x") };
    expect(comparableSimilarity(dummy("x"), doc)).toBeCloseTo(1.0, 6);
    expect(comparableSimilarity({ values: [1, 0], kind: EMBEDDING_MODEL }, doc)).toBeNull();
  });
});
