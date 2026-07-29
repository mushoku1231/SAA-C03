/**
 * B-5 の回帰テスト: 正答率・平均時間の丸め誤差が累積しないこと。
 *
 * 旧実装は自分が丸めた出力から次の値を計算していた
 * (`(oldRate * oldAttempts + isCorrect) / newAttempts`) ため、試行を重ねるほど
 * 真値からずれた。1/3 正答を300回で真値 0.33 に対し 0.46 まで乖離し、
 * `correctRate < 0.5` の refine トリガを誤らせるのに十分な差だった。
 */
import { describe, it, expect } from "vitest";
import { updateStats, readStatsNumerators } from "../src/shared/stats";

const FIXED_NOW = new Date("2026-07-29T00:00:00.000Z");
const EMPTY = { attempts: 0, correctCount: 0, totalTimeSec: 0, correctRate: 0, avgTimeSec: 0, confidenceHistory: [] };

/** 旧実装。乖離を対比するためだけに残す。 */
function updateStatsLegacy(prev: any, r: { correct: boolean }) {
  const oldAttempts = prev.attempts || 0;
  const oldRate = prev.correctRate || 0;
  const newAttempts = oldAttempts + 1;
  return {
    attempts: newAttempts,
    correctRate: Math.round(((oldRate * oldAttempts + (r.correct ? 1 : 0)) / newAttempts) * 100) / 100,
  };
}

function fold(pattern: boolean[], timeSec = 0) {
  let s: any = { ...EMPTY };
  for (const correct of pattern) s = updateStats(s, { correct, timeSec }, FIXED_NOW);
  return s;
}

describe("updateStats: 丸め誤差が累積しない", () => {
  it("1/3 正答を300回繰り返しても真値のまま", () => {
    const pattern = Array.from({ length: 300 }, (_, i) => i % 3 === 0);
    const s = fold(pattern);

    expect(s.correctCount).toBe(100);
    expect(s.attempts).toBe(300);
    expect(s.correctRate).toBe(0.33);

    // 旧実装ではここまでずれていた (このテストが守っている本体)
    let legacy: any = { attempts: 0, correctRate: 0 };
    for (const c of pattern) legacy = updateStatsLegacy(legacy, { correct: c });
    expect(legacy.correctRate).toBeGreaterThan(0.4);
  });

  it("正解/不正解を交互に20回でちょうど 0.5", () => {
    const s = fold(Array.from({ length: 20 }, (_, i) => i % 2 === 0));
    expect(s.correctRate).toBe(0.5);
    expect(s.correctCount).toBe(10);
  });

  it("平均時間も分子を保持するので丸めが累積しない", () => {
    const s = fold(Array.from({ length: 7 }, () => true), 31);
    expect(s.totalTimeSec).toBe(217);
    expect(s.avgTimeSec).toBe(31);
  });
});

describe("updateStats: shouldRefine (correctRate < 0.5) の境界", () => {
  it("2/4 = 0.5 は refine しない", () => {
    const s = fold([true, false, true, false]);
    expect(s.correctRate).toBe(0.5);
    expect(s.correctRate < 0.5).toBe(false);
  });

  it("2/5 = 0.4 は refine する", () => {
    const s = fold([true, false, true, false, false]);
    expect(s.correctRate).toBe(0.4);
    expect(s.correctRate < 0.5).toBe(true);
  });
});

describe("readStatsNumerators: 旧形式ドキュメントの移行", () => {
  it("correctCount が無い場合は correctRate * attempts から復元する", () => {
    // seed の Q-2026-S048-003 相当: 5/6 = 0.8333 を 0.83 に丸めて保存していた
    const legacy = { attempts: 6, correctRate: 0.83, avgTimeSec: 28 };
    const n = readStatsNumerators(legacy);
    expect(n.correctCount).toBe(5);
    expect(n.totalTimeSec).toBe(168);
  });

  it("移行後の1回目から分子が正確に積み上がる", () => {
    const legacy = { attempts: 6, correctRate: 0.83, avgTimeSec: 28, confidenceHistory: [] };
    const s = updateStats(legacy, { correct: true, timeSec: 28 }, FIXED_NOW);
    expect(s.attempts).toBe(7);
    expect(s.correctCount).toBe(6);
    expect(s.correctRate).toBe(0.86);
  });

  it("空の stats でも落ちない", () => {
    expect(readStatsNumerators(undefined)).toEqual({ attempts: 0, correctCount: 0, totalTimeSec: 0 });
    expect(readStatsNumerators({})).toEqual({ attempts: 0, correctCount: 0, totalTimeSec: 0 });
  });
});

describe("updateStats: confidenceHistory", () => {
  it("直近5件だけ保持する", () => {
    let s: any = { ...EMPTY };
    for (const cf of ["◎", "○", "△", "◎", "○", "△", "◎"]) {
      s = updateStats(s, { correct: true, confidence: cf }, FIXED_NOW);
    }
    expect(s.confidenceHistory).toEqual(["△", "◎", "○", "△", "◎"]);
  });

  it("confidence 未指定なら ○ を既定にする", () => {
    const s = updateStats(EMPTY, { correct: true }, FIXED_NOW);
    expect(s.confidenceHistory).toEqual(["○"]);
  });
});
