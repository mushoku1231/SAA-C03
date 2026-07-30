/**
 * AI 利用制限まわりの回帰テスト。
 *
 * ここで守っているのは「まとめて作成」ボタンが OpenRouter の無料枠を叩き切って
 * しまわないこと。実際の失敗モードは3つあり、いずれも本番でしか気づけない:
 *
 *  1. 連続リクエストの間隔が空かず、毎分の上限で 429 が並ぶ
 *  2. 1日の上限に達した後もフォールバックモデルを順に叩き、翌日分の枠まで削る
 *     （無料モデルの1日上限はモデル単位ではなくアカウント単位）
 *  3. サーバ再起動でカウンタが 0 に戻り、上限に達していないつもりで再開する
 *
 * 時計と sleep を注入して検証するので、テストは実時間を待たない。
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import {
  DailyBudgetExhaustedError,
  OPENROUTER_FREE_LIMITS,
  RequestThrottle,
  intervalMsForRpm,
  isDailyLimitMessage,
  parseRetryAfterMs,
} from "../src/shared/rateLimit";
import { nextUtcMidnightMs, toUtcDateString } from "../src/shared/date";

/** 注入用の時計: sleep すると時刻が進む（実時間は待たない）。 */
function fakeClock(startMs: number) {
  let nowMs = startMs;
  const slept: number[] = [];
  return {
    now: () => nowMs,
    sleep: async (ms: number) => {
      slept.push(ms);
      nowMs += ms;
    },
    advance: (ms: number) => {
      nowMs += ms;
    },
    slept,
  };
}

const T0 = Date.parse("2026-07-30T02:00:00.000Z");

describe("intervalMsForRpm", () => {
  it("毎分20リクエスト = 3秒間隔", () => {
    expect(intervalMsForRpm(20)).toBe(3000);
  });

  it("0 や不正値では間隔なし (無効化)", () => {
    expect(intervalMsForRpm(0)).toBe(0);
    expect(intervalMsForRpm(-5)).toBe(0);
    expect(intervalMsForRpm(NaN)).toBe(0);
  });
});

describe("RequestThrottle: 間隔", () => {
  it("1本目は待たず、2本目以降は最小間隔だけ待つ", async () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 3000,
      dailyLimit: 10,
      now: clock.now,
      sleep: clock.sleep,
    });

    const startedAt: number[] = [];
    const record = () => {
      startedAt.push(clock.now());
      return Promise.resolve("ok");
    };

    await throttle.run(record);
    await throttle.run(record);
    await throttle.run(record);

    expect(startedAt).toEqual([T0, T0 + 3000, T0 + 6000]);
  });

  it("同時に投げても直列化され、間隔が保たれる", async () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 3000,
      dailyLimit: 10,
      now: clock.now,
      sleep: clock.sleep,
    });

    const startedAt: number[] = [];
    const results = await Promise.all(
      [1, 2, 3].map((n) =>
        throttle.run(async () => {
          startedAt.push(clock.now());
          return n;
        })
      )
    );

    expect(results).toEqual([1, 2, 3]);
    expect(startedAt).toEqual([T0, T0 + 3000, T0 + 6000]);
  });

  it("失敗したリクエストの後も後続が流れる (チェーンが折れない)", async () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 0,
      dailyLimit: 10,
      now: clock.now,
      sleep: clock.sleep,
    });

    await expect(throttle.run(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(throttle.run(async () => "next")).resolves.toBe("next");
  });

  it("429 を受けたら、待ち時間ぶん全体が後ろにずれる", async () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 1000,
      dailyLimit: 10,
      now: clock.now,
      sleep: clock.sleep,
    });

    await throttle.run(async () => "first");
    throttle.noteRateLimited(30_000);

    let startedAt = 0;
    await throttle.run(async () => {
      startedAt = clock.now();
      return "second";
    });

    expect(startedAt).toBe(T0 + 30_000);
  });
});

describe("RequestThrottle: 1日の上限", () => {
  it("上限に達したらリクエストを送らずに失敗する", async () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 0,
      dailyLimit: 2,
      now: clock.now,
      sleep: clock.sleep,
    });

    let calls = 0;
    const call = async () => {
      calls++;
      return "ok";
    };

    await throttle.run(call);
    await throttle.run(call);
    await expect(throttle.run(call)).rejects.toBeInstanceOf(DailyBudgetExhaustedError);

    // 3本目は「送らずに」落ちる。送ってから数えるのでは意味がない。
    expect(calls).toBe(2);
    expect(throttle.remaining).toBe(0);
  });

  it("プロバイダ側が上限と言えば、こちらの計数より優先する", async () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 0,
      dailyLimit: 50,
      now: clock.now,
      sleep: clock.sleep,
    });

    await throttle.run(async () => "ok");
    expect(throttle.remaining).toBe(49);

    // 同じキーが他でも使われていれば、あちらのカウンタの方が先に尽きる。
    throttle.markDailyExhausted();
    expect(throttle.remaining).toBe(0);
    await expect(throttle.run(async () => "ok")).rejects.toBeInstanceOf(DailyBudgetExhaustedError);
  });

  it("UTC 日付をまたぐとカウンタが戻る (OpenRouter のリセットに合わせる)", async () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 0,
      dailyLimit: 1,
      now: clock.now,
      sleep: clock.sleep,
    });

    await throttle.run(async () => "ok");
    await expect(throttle.run(async () => "ok")).rejects.toBeInstanceOf(DailyBudgetExhaustedError);

    clock.advance(nextUtcMidnightMs(T0) - T0);
    await expect(throttle.run(async () => "ok")).resolves.toBe("ok");
  });

  it("枠切れのときは待たずに落とす (深夜まで居座らせない)", async () => {
    const beforeMidnight = nextUtcMidnightMs(T0) - 10_000;
    const clock = fakeClock(beforeMidnight);
    const throttle = new RequestThrottle({
      minIntervalMs: 0,
      dailyLimit: 1,
      now: clock.now,
      sleep: clock.sleep,
    });

    await throttle.run(async () => "ok");
    throttle.noteRateLimited(20_000);

    // リセットまで待てば通るとしても、待たない。ここで待つと一括生成ジョブが
    // 何時間も「生成中」のまま止まって見える。呼び出し側が中断を選べるように
    // 即座に失敗させ、リセット時刻を伝える。
    await expect(throttle.run(async () => "ok")).rejects.toBeInstanceOf(DailyBudgetExhaustedError);
    expect(clock.slept).toEqual([]);
  });

  it("待っている間に他の呼び出しが枠切れを検知したら、送らずに落とす", async () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 5_000,
      dailyLimit: 10,
      now: clock.now,
      sleep: clock.sleep,
    });

    let sent = 0;
    const first = throttle.run(async () => {
      // 1本目の実行中に、プロバイダから「本日分は終わり」と言われた状況。
      throttle.markDailyExhausted();
      sent++;
      return "first";
    });
    const second = throttle.run(async () => {
      sent++;
      return "second";
    });

    await expect(first).resolves.toBe("first");
    await expect(second).rejects.toBeInstanceOf(DailyBudgetExhaustedError);
    expect(sent).toBe(1);
  });

  it("再起動時、同じ UTC 日の計数だけを引き継ぐ", () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 0,
      dailyLimit: 50,
      now: clock.now,
      sleep: clock.sleep,
    });

    throttle.hydrate({ day: toUtcDateString(T0), used: 30 });
    expect(throttle.remaining).toBe(20);

    // 前日の計数は破棄する。プロバイダ側もリセット済みなので。
    throttle.hydrate({ day: "2026-07-01", used: 49 });
    expect(throttle.remaining).toBe(20);
  });

  it("スナップショットが残数と次のリセット時刻を持つ", async () => {
    const clock = fakeClock(T0);
    const throttle = new RequestThrottle({
      minIntervalMs: 3000,
      dailyLimit: 50,
      now: clock.now,
      sleep: clock.sleep,
    });

    await throttle.run(async () => "ok");
    const snap = throttle.snapshot();

    expect(snap.used).toBe(1);
    expect(snap.remaining).toBe(49);
    expect(snap.dailyLimit).toBe(50);
    expect(snap.waitMs).toBe(3000);
    expect(snap.resetAtMs).toBe(nextUtcMidnightMs(T0));
  });

  it("計数が変わるたびに永続化フックが呼ばれる", async () => {
    const clock = fakeClock(T0);
    const saved: number[] = [];
    const throttle = new RequestThrottle({
      minIntervalMs: 0,
      dailyLimit: 5,
      now: clock.now,
      sleep: clock.sleep,
      onStateChange: (state) => saved.push(state.used),
    });

    await throttle.run(async () => "ok");
    await throttle.run(async () => "ok");
    expect(saved).toEqual([1, 2]);
  });
});

describe("parseRetryAfterMs", () => {
  it("Retry-After の秒数を使う", () => {
    expect(parseRetryAfterMs({ "retry-after": "12" }, T0, 20_000)).toBe(12_000);
  });

  it("Retry-After が HTTP 日付でも解釈する", () => {
    const at = new Date(T0 + 45_000).toUTCString();
    expect(parseRetryAfterMs({ "Retry-After": at }, T0, 20_000)).toBeGreaterThanOrEqual(44_000);
  });

  it("X-RateLimit-Reset (エポックms) から算出する", () => {
    expect(parseRetryAfterMs({ "x-ratelimit-reset": String(T0 + 8_000) }, T0, 20_000)).toBe(8_000);
  });

  it("ヘッダが無ければフォールバック値", () => {
    expect(parseRetryAfterMs({}, T0, 20_000)).toBe(20_000);
  });

  it("壊れたヘッダで無限に待たない (上限でクランプ)", () => {
    const huge = String(T0 + 86_400_000);
    expect(parseRetryAfterMs({ "x-ratelimit-reset": huge }, T0, 20_000)).toBe(10 * 60_000);
  });

  it("過去を指すヘッダは無視してフォールバックに戻る", () => {
    expect(parseRetryAfterMs({ "x-ratelimit-reset": String(T0 - 5_000) }, T0, 7_000)).toBe(7_000);
  });

  it("fetch の Headers オブジェクトも受け付ける", () => {
    const headers = new Headers({ "retry-after": "5" });
    expect(parseRetryAfterMs(headers, T0, 20_000)).toBe(5_000);
  });
});

describe("isDailyLimitMessage", () => {
  it("1日上限のメッセージを見分ける", () => {
    expect(isDailyLimitMessage("Rate limit exceeded: free-models-per-day")).toBe(true);
    expect(isDailyLimitMessage("You have exceeded your daily quota")).toBe(true);
  });

  it("毎分の上限とは区別する (こちらは数秒待てば通る)", () => {
    expect(isDailyLimitMessage("Rate limit exceeded: 20 requests per minute")).toBe(false);
    expect(isDailyLimitMessage("")).toBe(false);
  });
});

/**
 * server.ts 側の実装が、上の仕組みを迂回していないことの確認。
 * fetch を1行足すだけで制限を素通りできてしまうため、呼び出し口を1つに保つ。
 */
describe("server.ts が制限を迂回していない", () => {
  const serverSrc = fs
    .readFileSync("server.ts", "utf-8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("OpenRouter chat API への fetch は1か所だけ", () => {
    const hits = serverSrc.match(/openrouter\.ai\/api\/v1\/chat\/completions/g) || [];
    expect(hits.length).toBe(1);
  });

  it("その呼び出しがスロットル経由になっている", () => {
    expect(serverSrc).toMatch(/openRouterThrottle\.run\(/);
  });

  it("1日の上限に達したらフォールバックモデルを走査しない", () => {
    // 無料枠はアカウント単位なので、別モデルを試しても失敗しつつ枠だけ減る。
    expect(serverSrc).toMatch(/break outer;/);
  });

  it("既定値は無料枠の実値", () => {
    expect(OPENROUTER_FREE_LIMITS.requestsPerMinute).toBe(20);
    expect(OPENROUTER_FREE_LIMITS.requestsPerDay).toBe(50);
  });
});
