/**
 * サイト全体を合言葉（HTTP Basic 認証のパスワード）で守るための判定。
 *
 * server.ts は uid 固定・認証なしの単一利用者アプリなので、公開 URL に置くと
 * URL を知っている人が誰でも /api/exportAllData でデータを読み、
 * /api/importAllData や /api/deleteKnowledge で上書き・削除できてしまう。
 * 合言葉は環境変数 APP_PASSWORD で渡す（コードやリポジトリには書かない）。
 *
 * ブラウザに配信されない（Node の crypto を使う）ので src/ ではなくここに置く。
 * src/ 配下は test/browser-safety.test.ts が Node 組み込みの import を禁じている。
 */
import { createHash, timingSafeEqual } from "crypto";

/** Authorization ヘッダから Basic 認証のパスワード部分を取り出す。ユーザ名は使わない。 */
export function parseBasicAuthPassword(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header);
  if (!match) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(match[1], "base64").toString("utf-8");
  } catch {
    return null;
  }
  const sep = decoded.indexOf(":");
  if (sep < 0) return null;
  return decoded.slice(sep + 1);
}

/**
 * 定数時間で比較する。長さの違いで早く抜けないよう、両方をハッシュしてから比べる。
 */
export function passwordMatches(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given, "utf-8").digest();
  const b = createHash("sha256").update(expected, "utf-8").digest();
  return timingSafeEqual(a, b);
}

export type AuthDecision =
  /** 通してよい */
  | "allow"
  /** 合言葉が無いか違う。401 と WWW-Authenticate を返す */
  | "challenge"
  /** 本番なのに APP_PASSWORD が未設定。誰も通さない（開けっぱなしで起動しない） */
  | "misconfigured";

/**
 * 1リクエストを通すかどうかを決める。
 *
 * - APP_PASSWORD が設定されていれば、本番でも開発でも合言葉を要求する
 * - 未設定のときは、開発（NODE_ENV !== "production"）だけ素通しする。
 *   本番で未設定のまま公開すると無防備になるので、全リクエストを止める
 */
export function decideAuth(
  authorizationHeader: string | undefined,
  expectedPassword: string | undefined,
  isProduction: boolean
): AuthDecision {
  const expected = (expectedPassword || "").trim();
  if (!expected) return isProduction ? "misconfigured" : "allow";
  const given = parseBasicAuthPassword(authorizationHeader);
  if (given === null) return "challenge";
  return passwordMatches(given, expected) ? "allow" : "challenge";
}

/**
 * 合言葉の総当たりを遅らせるための、送信元ごとの失敗回数カウンタ。
 * maxFailures 回失敗すると lockMs のあいだ、正しい合言葉でも断る。
 * 単一プロセス・メモリ上なので再起動で消えるが、総当たりの速度を落とすには十分。
 */
export class FailureLimiter {
  private readonly entries = new Map<string, { count: number; lockedUntil: number }>();
  private readonly maxFailures: number;
  private readonly lockMs: number;

  constructor(maxFailures = 10, lockMs = 15 * 60 * 1000) {
    this.maxFailures = maxFailures;
    this.lockMs = lockMs;
  }

  isLocked(key: string, now = Date.now()): boolean {
    const e = this.entries.get(key);
    if (!e) return false;
    if (e.lockedUntil > now) return true;
    if (e.lockedUntil !== 0) this.entries.delete(key);
    return false;
  }

  recordFailure(key: string, now = Date.now()): void {
    const e = this.entries.get(key) ?? { count: 0, lockedUntil: 0 };
    e.count += 1;
    if (e.count >= this.maxFailures) {
      e.lockedUntil = now + this.lockMs;
      e.count = 0;
    }
    this.entries.set(key, e);
    // 送信元が際限なく増えてメモリを食わないよう、上限を超えたら古い順に捨てる
    if (this.entries.size > 10_000) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  recordSuccess(key: string): void {
    this.entries.delete(key);
  }
}
