/**
 * B-4 の回帰テスト: 壊れた問題を修復せず拒否すること。
 *
 * 旧実装の `typeof q.correctAnswer === "number" ? q.correctAnswer : 0` は、
 * 範囲外や欠落した正解を「選択肢0が正解」に化けさせて保存していた。問題が
 * 無いより悪い: 学習者はそれで採点され、正しく答えても不正解と言われる。
 */
import { describe, it, expect } from "vitest";
import { validateMCQ, MCQ_CHOICE_COUNT } from "../src/shared/mcq";

const C = ["選択肢A", "選択肢B", "選択肢C", "選択肢D"];
const valid = { question: "設問文", choices: C, correctAnswer: 0 };

describe("validateMCQ: 正常系", () => {
  it("4択で正解が範囲内なら通す", () => {
    const r = validateMCQ(valid);
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({ question: "設問文", choices: C, correctAnswer: 0 });
  });

  it("最終選択肢が正解でも通す", () => {
    expect(validateMCQ({ ...valid, correctAnswer: 3 }).ok).toBe(true);
  });

  it("設問文の前後空白は落とす", () => {
    expect(validateMCQ({ ...valid, question: "  設問文  " }).value!.question).toBe("設問文");
  });
});

describe("validateMCQ: correctAnswer を 0 に丸めず拒否する", () => {
  it.each([
    ["範囲外 (上)", 4],
    ["範囲外 (下)", -1],
    ["文字列", "1"],
    ["小数", 1.5],
    ["undefined", undefined],
    ["null", null],
    ["NaN", NaN],
  ])("%s は拒否する", (_label, correctAnswer) => {
    const r = validateMCQ({ ...valid, correctAnswer });
    expect(r.ok).toBe(false);
    expect(r.value).toBeNull();
    expect(r.reason).not.toBe("");
  });

  it("拒否理由に実際の値を含める (リトライプロンプトに差し戻すため)", () => {
    expect(validateMCQ({ ...valid, correctAnswer: 4 }).reason).toContain("4");
  });
});

describe("validateMCQ: choices", () => {
  it(`${MCQ_CHOICE_COUNT}個でなければ拒否する`, () => {
    expect(validateMCQ({ ...valid, choices: ["A", "B", "C"] }).ok).toBe(false);
    expect(validateMCQ({ ...valid, choices: [...C, "E"] }).ok).toBe(false);
  });

  it("空文字や空白のみの選択肢を拒否する", () => {
    expect(validateMCQ({ ...valid, choices: ["A", "", "C", "D"] }).ok).toBe(false);
    expect(validateMCQ({ ...valid, choices: ["A", "   ", "C", "D"] }).ok).toBe(false);
  });

  it("文字列でない選択肢を拒否する", () => {
    expect(validateMCQ({ ...valid, choices: ["A", 2, "C", "D"] }).ok).toBe(false);
  });

  it("配列でなければ拒否する", () => {
    expect(validateMCQ({ ...valid, choices: "ABCD" }).ok).toBe(false);
  });

  it("何番目の選択肢が悪いか理由に含める", () => {
    expect(validateMCQ({ ...valid, choices: ["A", "", "C", "D"] }).reason).toContain("2");
  });
});

describe("validateMCQ: 設問文とオブジェクト自体", () => {
  it.each([
    ["空文字", ""],
    ["空白のみ", "   "],
    ["文字列でない", 123],
    ["undefined", undefined],
  ])("設問文が%sなら拒否する", (_label, question) => {
    expect(validateMCQ({ ...valid, question }).ok).toBe(false);
  });

  it.each([[null], [undefined], ["文字列"], [42]])("%s を渡しても落ちずに拒否する", (raw) => {
    expect(validateMCQ(raw).ok).toBe(false);
  });
});
