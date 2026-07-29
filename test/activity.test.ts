/**
 * B-2 の回帰テスト: ストリークとヒートマップが実ログのみを反映すること。
 *
 * 旧実装は空の日をダミー値
 * `(i % 7 === 1 || i % 7 === 3 ? (i % 3) + 1 : 0)` で埋め、ストリークは
 * `datesSet.size` (= 延べ学習日数。サボっても減らない) で、履歴ゼロなら 5 を
 * 返していた。学習アプリで実績を捏造すると機能そのものが有害になる。
 */
import { describe, it, expect } from "vitest";
import { computeHeatmapAndStreak } from "../src/shared/activity";

// 10日ぶんの窓。末尾が「今日」。
const W = Array.from({ length: 10 }, (_, i) =>
  new Date(Date.UTC(2026, 6, 20 + i)).toISOString().slice(0, 10)
);
/** D(0)=今日, D(1)=昨日 ... */
const D = (n: number) => W[W.length - 1 - n];

describe("ヒートマップ: 実ログのみ", () => {
  it("ログが無ければ全日 0 (ダミー補完しない)", () => {
    const { heatMapData, streakCount } = computeHeatmapAndStreak([], W);
    expect(heatMapData).toHaveLength(10);
    expect(heatMapData.every((h) => h.count === 0)).toBe(true);
    expect(streakCount).toBe(0);
  });

  it("同じ日の複数ログは合算する", () => {
    const { heatMapData } = computeHeatmapAndStreak([D(0), D(0), D(2)], W);
    expect(heatMapData.find((h) => h.date === D(0))!.count).toBe(2);
    expect(heatMapData.find((h) => h.date === D(1))!.count).toBe(0);
    expect(heatMapData.find((h) => h.date === D(2))!.count).toBe(1);
  });

  it("窓の外のログは無視する", () => {
    const { heatMapData } = computeHeatmapAndStreak(["2020-01-01"], W);
    expect(heatMapData.every((h) => h.count === 0)).toBe(true);
  });

  it("日付は窓の順序どおりに返る", () => {
    const { heatMapData } = computeHeatmapAndStreak([], W);
    expect(heatMapData.map((h) => h.date)).toEqual(W);
  });
});

describe("ストリーク: 今日から遡る連続日数", () => {
  it("今日のみなら 1", () => {
    expect(computeHeatmapAndStreak([D(0)], W).streakCount).toBe(1);
  });

  it("今日から3日連続なら 3", () => {
    expect(computeHeatmapAndStreak([D(0), D(1), D(2)], W).streakCount).toBe(3);
  });

  it("途中で1日空いたらそこで止まる", () => {
    expect(computeHeatmapAndStreak([D(0), D(1), D(2), D(4), D(5)], W).streakCount).toBe(3);
  });

  it("今日まだ未実施でも昨日からの連続は切らさない", () => {
    expect(computeHeatmapAndStreak([D(1), D(2), D(3)], W).streakCount).toBe(3);
  });

  it("今日も昨日も未実施 (2日空き) なら 0", () => {
    expect(computeHeatmapAndStreak([D(2), D(3), D(4)], W).streakCount).toBe(0);
  });

  it("窓の全日に実績があれば窓長と一致する", () => {
    expect(computeHeatmapAndStreak(W, W).streakCount).toBe(10);
  });

  it("飛び飛びの実績を連続と数えない (旧実装は延べ日数を返していた)", () => {
    const sparse = [D(0), D(3), D(6), D(9)];
    expect(computeHeatmapAndStreak(sparse, W).streakCount).toBe(1);
  });

  it("1週間前に3日やっただけならストリークは 0 (サボりが反映される)", () => {
    expect(computeHeatmapAndStreak([D(7), D(8), D(9)], W).streakCount).toBe(0);
  });
});
