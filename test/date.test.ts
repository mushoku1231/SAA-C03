/**
 * B-3 の回帰テスト: 日付境界が JST で統一されていること。
 *
 * 以前はキュー生成が JST、ヒートマップとクライアントの「今日復習済み」判定が
 * UTC で、JST 00:00-09:00 の間だけ両者が食い違った。サーバは新しい日の
 * キューを配るのにクライアントは前日の完了ログを「今日」と判定し、復習
 * フェーズが朝のあいだ丸ごと消える状態だった。
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import { toJstDateString, todayJst, recentJstDates } from "../src/shared/date";

describe("toJstDateString", () => {
  it("UTC 15:00 で日付が変わる (JST 翌日 00:00)", () => {
    expect(toJstDateString("2026-07-27T14:59:59.000Z")).toBe("2026-07-27");
    expect(toJstDateString("2026-07-27T15:00:00.000Z")).toBe("2026-07-28");
  });

  it("JST 早朝は当日として扱う (旧 UTC 切り出しは前日にしていた)", () => {
    const morning = "2026-07-27T23:00:00.000Z"; // JST 7/28 08:00
    expect(toJstDateString(morning)).toBe("2026-07-28");
    expect(morning.slice(0, 10)).toBe("2026-07-27"); // 旧実装の挙動
  });

  it("JST 23:59 はまだ当日", () => {
    expect(toJstDateString("2026-07-28T14:59:59.000Z")).toBe("2026-07-28");
  });

  it("Date / number / string のいずれも受け付ける", () => {
    const iso = "2026-07-28T01:00:00.000Z";
    const ms = Date.parse(iso);
    expect(toJstDateString(new Date(iso))).toBe("2026-07-28");
    expect(toJstDateString(ms)).toBe("2026-07-28");
    expect(toJstDateString(iso)).toBe("2026-07-28");
  });

  it("年またぎ", () => {
    expect(toJstDateString("2026-12-31T14:59:59.000Z")).toBe("2026-12-31");
    expect(toJstDateString("2026-12-31T15:00:00.000Z")).toBe("2027-01-01");
  });
});

describe("recentJstDates", () => {
  it("指定日数を昇順で返し、末尾が今日", () => {
    const w = recentJstDates(5, new Date("2026-07-28T01:00:00.000Z"));
    expect(w).toEqual(["2026-07-24", "2026-07-25", "2026-07-26", "2026-07-27", "2026-07-28"]);
  });

  it("JST 早朝でも末尾は当日", () => {
    const w = recentJstDates(3, new Date("2026-07-27T23:30:00.000Z")); // JST 7/28 08:30
    expect(w[w.length - 1]).toBe("2026-07-28");
  });

  it("月またぎで連続する", () => {
    const w = recentJstDates(3, new Date("2026-08-01T05:00:00.000Z"));
    expect(w).toEqual(["2026-07-30", "2026-07-31", "2026-08-01"]);
  });
});

describe("todayJst", () => {
  it("YYYY-MM-DD 形式", () => {
    expect(todayJst()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

/**
 * 別実装に戻ると必ず再発するので、共有モジュールを使っていること自体を
 * ソース上で固定する。
 */
describe("server と client が同一実装を使う", () => {
  const server = fs.readFileSync("server.ts", "utf-8");
  const app = fs.readFileSync("src/App.tsx", "utf-8");

  it("server.ts が src/shared/date を import している", () => {
    expect(server).toMatch(/from "\.\/src\/shared\/date"/);
  });

  it("App.tsx が shared/date を import している", () => {
    expect(app).toMatch(/from "\.\/shared\/date"/);
  });

  it("手書きの JST オフセット計算が残っていない", () => {
    expect(server).not.toMatch(/9 \* 3600 \* 1000/);
  });

  it("UTC 切り出しによる日付取得が残っていない", () => {
    expect(app).not.toMatch(/toISOString\(\)\.slice\(0, 10\)/);
  });
});
