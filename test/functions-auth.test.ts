/**
 * D-6 / D-7 / D-8 の回帰テスト。
 *
 * ここで守っているのは「デプロイしたら他人のデータが読み書きできる」状態への
 * 逆戻り。functions は Firebase Admin SDK を初期化するため import できないので、
 * ソースを静的に検査する。
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";

function readCode(path: string): string {
  return fs
    .readFileSync(path, "utf-8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const indexSrc = readCode("functions/src/index.ts");
const samplerSrc = readCode("functions/src/sampler.ts");
const rateLimiterSrc = readCode("functions/src/rateLimiter.ts");
// Comments too: the rules file documents the old broken match path, and a raw
// read would match the explanation rather than a real rule.
const rules = readCode("firestore.rules");

describe("D-6: uid はトークン由来のみ", () => {
  const handlers = [...indexSrc.matchAll(/export const (\w+) = onRequest/g)].map((m) => m[1]);

  it("エントリポイントを検出できている", () => {
    expect(handlers).toEqual(
      expect.arrayContaining([
        "generateKnowledge",
        "saveKnowledge",
        "searchKnowledge",
        "refineKnowledge",
        "saveProgress",
        "getProgress",
      ])
    );
  });

  it("全ハンドラが authenticate() を呼んでいる", () => {
    const authCalls = indexSrc.match(/authenticate\(req, res\)/g) || [];
    expect(authCalls.length).toBe(handlers.length);
  });

  it("req.body から uid を取り出していない", () => {
    // `const { ..., uid, ... } = req.body` の形が残っていないこと
    const destructures = [...indexSrc.matchAll(/const\s*\{([^}]*)\}\s*=\s*req\.body/g)];
    expect(destructures.length).toBeGreaterThan(0);
    for (const d of destructures) {
      const names = d[1].split(",").map((n) => n.split(/[:=]/)[0].trim());
      expect(names).not.toContain("uid");
    }
  });

  it("uid を verified token から取っている", () => {
    expect(indexSrc).toMatch(/const uid = auth\.uid!?/);
  });

  it("cors: true (任意オリジン許可) が残っていない", () => {
    expect(indexSrc).not.toMatch(/cors:\s*true/);
    expect(indexSrc).toMatch(/cors:\s*allowedOrigins\(\)/);
  });
});

describe("D-7: Firestore パスをテンプレートリテラルで組み立てない", () => {
  it.each([
    ["functions/src/index.ts", indexSrc],
    ["functions/src/sampler.ts", samplerSrc],
    ["functions/src/rateLimiter.ts", rateLimiterSrc],
  ])("%s に db.doc(`...${'$'}{...}...`) / db.collection(`...`) が無い", (_file, src) => {
    expect(src).not.toMatch(/db\.doc\(`[^`]*\$\{/);
    expect(src).not.toMatch(/db\.collection\(`[^`]*\$\{/);
  });

  it("id の形式検証がある", () => {
    const authSrc = readCode("functions/src/auth.ts");
    expect(authSrc).toMatch(/assertSafeId/);
    expect(authSrc).toMatch(/A-Za-z0-9_-/);
  });
});

describe("D-8: firestore.rules が実際のパスに一致する", () => {
  it("progress と study_logs のルールがある", () => {
    expect(rules).toMatch(/match \/users\/\{uid\}\/progress\/\{/);
    expect(rules).toMatch(/match \/users\/\{uid\}\/study_logs\/\{/);
  });

  it("serviceStats が4セグメント (= ドキュメント) を指している", () => {
    // 3セグメントの /meta/serviceStats/{id} はコレクションを指し、どの
    // ドキュメントにも一致しなかった。
    expect(rules).toMatch(/match \/meta\/serviceStats\/services\/\{/);
    expect(rules).not.toMatch(/match \/meta\/serviceStats\/\{id\}/);
  });

  it("quota はクライアントから書き換えられない", () => {
    const quotaBlock = rules.match(/match \/quota\/\{uid\}\s*\{[\s\S]*?\n    \}/);
    expect(quotaBlock).not.toBeNull();
    expect(quotaBlock![0]).toMatch(/allow write:\s*if false/);
  });

  it("default deny が残っている", () => {
    expect(rules).toMatch(/match \/\{document=\*\*\}\s*\{[\s\S]*?allow read, write:\s*if false/);
  });
});
