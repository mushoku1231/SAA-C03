/**
 * 重複チェック (コサイン類似度と閾値判定) のテスト。
 *
 * 閾値はハードコードせず src/shared/thresholds.ts から import する。以前は
 * 警告閾値が checkDeduplication 内のマジックナンバーだったため、テスト側に
 * 0.75 を写していた。実装だけ変えるとテストは通ったまま誤った値を検証する
 * サイレント失効の状態になっていた。
 *
 * import 先も functions/src/index.ts から src/shared/similarity.ts に変更した。
 * 前者は Cloud Functions のエントリポイントで、純粋関数を2つ読むためだけに
 * 本番モジュール全体 (Firebase Admin の初期化を含む) を評価していた。
 */
import { describe, it, expect } from "vitest";
import { cosineSimilarity, checkDeduplication } from "../src/shared/similarity";
import { THRESHOLDS } from "../src/shared/thresholds";

const BLOCK = THRESHOLDS.SIMILARITY_BLOCK;
const WARN = THRESHOLDS.SIMILARITY_WARN;

/**
 * 基準ベクトル [1,0,0,0] に対してコサイン類似度がちょうど target になる単位ベクトル。
 * 閾値を変えてもテストの意図が崩れないよう、ベクトルを閾値から生成する。
 */
function vectorWithSimilarity(target: number): number[] {
  return [target, Math.sqrt(1 - target * target), 0, 0];
}

const BASE = [1, 0, 0, 0];

describe("cosineSimilarity", () => {
  it("同一ベクトルは 1.0", () => {
    expect(cosineSimilarity(BASE, BASE)).toBeCloseTo(1.0, 6);
  });

  it("直交ベクトルは 0", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it("正反対のベクトルは -1", () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1.0, 6);
  });

  it("ゼロベクトルは 0 を返す (0除算しない)", () => {
    expect(cosineSimilarity([0, 0, 0], BASE)).toBe(0);
    expect(cosineSimilarity([], BASE)).toBe(0);
  });

  it("長さが違う場合は短い方に合わせる", () => {
    expect(cosineSimilarity([1, 0, 0, 0], [1, 0])).toBeCloseTo(1.0, 6);
  });
});

describe("checkDeduplication", () => {
  it(`類似度 >= ${BLOCK} でブロックする`, () => {
    // 境界の丸め誤差を避けるため閾値より十分高い値を使う
    const vec = vectorWithSimilarity(BLOCK + (1 - BLOCK) / 2);
    const result = checkDeduplication(vec, [{ id: "Q-2026-0001", embedding: BASE }]);

    expect(result.duplicate).toBe(true);
    expect(result.similarId).toBe("Q-2026-0001");
    expect(result.warning).not.toBeNull();
  });

  it(`類似度 ${WARN}〜${BLOCK} は警告付きで保存を許す`, () => {
    const vec = vectorWithSimilarity((WARN + BLOCK) / 2);
    const result = checkDeduplication(vec, [{ id: "Q-2026-0002", embedding: BASE }]);

    expect(result.duplicate).toBe(false);
    expect(result.warning).not.toBeNull();
    expect(result.similarId).toBe("Q-2026-0002");
  });

  it(`類似度 < ${WARN} は警告なしで保存する`, () => {
    const vec = vectorWithSimilarity(WARN * 0.8);
    const result = checkDeduplication(vec, [{ id: "Q-2026-0003", embedding: BASE }]);

    expect(result.duplicate).toBe(false);
    expect(result.warning).toBeNull();
    expect(result.similarId).toBeNull();
  });

  it("既存が空なら重複なし", () => {
    const result = checkDeduplication(BASE, []);
    expect(result.duplicate).toBe(false);
    expect(result.similarityScore).toBe(0);
    expect(result.comparedCount).toBe(0);
  });

  it("embedding を持たない候補は比較対象から除く", () => {
    const result = checkDeduplication(BASE, [
      { id: "no-embedding" },
      { id: "empty-embedding", embedding: [] },
      { id: "valid", embedding: BASE },
    ]);
    expect(result.comparedCount).toBe(1);
    expect(result.similarId).toBe("valid");
  });

  it("最も類似度の高い候補を返す", () => {
    const result = checkDeduplication(BASE, [
      { id: "low", embedding: vectorWithSimilarity(0.3) },
      { id: "high", embedding: vectorWithSimilarity(0.95) },
      { id: "mid", embedding: vectorWithSimilarity(0.6) },
    ]);
    expect(result.similarId).toBe("high");
  });
});

describe("THRESHOLDS", () => {
  it("ブロック閾値は警告閾値より高い", () => {
    expect(BLOCK).toBeGreaterThan(WARN);
  });

  it("閾値はコサイン類似度の有効範囲内", () => {
    expect(BLOCK).toBeLessThanOrEqual(1);
    expect(WARN).toBeGreaterThan(0);
  });
});
