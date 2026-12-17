import { describe, it, expect } from "vitest";
import { FailureLimiter, decideAuth, parseBasicAuthPassword, passwordMatches } from "../server/basicAuth";

const basic = (user: string, pass: string) => "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");

describe("parseBasicAuthPassword", () => {
  it("ユーザ名を無視してパスワードを取り出す", () => {
    expect(parseBasicAuthPassword(basic("anyone", "s3cret"))).toBe("s3cret");
  });
  it("パスワードに : を含んでもよい", () => {
    expect(parseBasicAuthPassword(basic("u", "a:b:c"))).toBe("a:b:c");
  });
  it("Basic 以外や壊れたヘッダは null", () => {
    expect(parseBasicAuthPassword(undefined)).toBeNull();
    expect(parseBasicAuthPassword("Bearer abc")).toBeNull();
    expect(parseBasicAuthPassword("Basic " + Buffer.from("nocolon").toString("base64"))).toBeNull();
  });
});

describe("passwordMatches", () => {
  it("一致・不一致・長さ違い", () => {
    expect(passwordMatches("abc", "abc")).toBe(true);
    expect(passwordMatches("abd", "abc")).toBe(false);
    expect(passwordMatches("abcd", "abc")).toBe(false);
  });
});

describe("decideAuth", () => {
  it("合言葉が正しければ通す", () => {
    expect(decideAuth(basic("x", "pw"), "pw", true)).toBe("allow");
  });
  it("合言葉なし・違うときは要求する", () => {
    expect(decideAuth(undefined, "pw", true)).toBe("challenge");
    expect(decideAuth(basic("x", "nope"), "pw", true)).toBe("challenge");
    expect(decideAuth(undefined, "pw", false)).toBe("challenge");
  });
  it("本番で APP_PASSWORD 未設定なら誰も通さない", () => {
    expect(decideAuth(undefined, undefined, true)).toBe("misconfigured");
    expect(decideAuth(basic("x", ""), "   ", true)).toBe("misconfigured");
  });
  it("開発で未設定なら素通し", () => {
    expect(decideAuth(undefined, undefined, false)).toBe("allow");
  });
});

describe("FailureLimiter", () => {
  it("上限回数の失敗でロックし、時間が過ぎれば解ける", () => {
    const limiter = new FailureLimiter(3, 1000);
    limiter.recordFailure("ip", 0);
    limiter.recordFailure("ip", 0);
    expect(limiter.isLocked("ip", 0)).toBe(false);
    limiter.recordFailure("ip", 0);
    expect(limiter.isLocked("ip", 500)).toBe(true);
    expect(limiter.isLocked("other", 500)).toBe(false);
    expect(limiter.isLocked("ip", 1001)).toBe(false);
  });
  it("成功で数え直す", () => {
    const limiter = new FailureLimiter(2, 1000);
    limiter.recordFailure("ip", 0);
    limiter.recordSuccess("ip");
    limiter.recordFailure("ip", 0);
    expect(limiter.isLocked("ip", 0)).toBe(false);
  });
});
