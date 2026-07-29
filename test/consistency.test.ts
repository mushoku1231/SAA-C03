/**
 * 実装どうしが食い違っていないことを守るテスト。
 *
 * ここで守っている不具合はいずれも「片方だけ直す修正」で生まれたもので、
 * 型検査でもユニットテストでも捕まらなかった。
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import { SAA_TAGS } from "../src/types";
import { ALL_250_SESSIONS, THEME_TEMPLATES } from "../src/data/curriculumData";

/**
 * These checks look for patterns in source. Comments must be stripped first --
 * the code that fixed each bug documents the old behaviour, so a naive match
 * hits the explanation rather than a regression.
 */
function readCode(path: string): string {
  return fs
    .readFileSync(path, "utf-8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const serverSrc = readCode("server.ts");

/**
 * A-3 の回帰: /api/exportAllData と /api/importAllData が二重登録され、
 * Express の先勝ちで「id 重複排除を持つ方」が完全なデッドコードになっていた。
 * クライアントは復元インポートを行うため、export→import 一往復で全学習ログが
 * 二重化する状態だった。
 */
describe("Express ルートが重複登録されていない", () => {
  const routes = [...serverSrc.matchAll(/app\.(get|post|put|delete)\(\s*"([^"]+)"/g)].map(
    (m) => `${m[1].toUpperCase()} ${m[2]}`
  );

  it("ルートを抽出できている (正規表現が腐っていない)", () => {
    expect(routes.length).toBeGreaterThan(10);
    expect(routes).toContain("POST /api/saveKnowledge");
  });

  it("同じメソッド+パスの登録が2つ以上ない", () => {
    const seen = new Map<string, number>();
    for (const r of routes) seen.set(r, (seen.get(r) || 0) + 1);
    const duplicates = [...seen.entries()].filter(([, n]) => n > 1).map(([r]) => r);
    expect(duplicates).toEqual([]);
  });
});

/**
 * B-1 の回帰: SAA_TAGS のラベルが T04〜T11・T13 の9タグで実体とずれており、
 * 「T05: Route53 / CDN」で絞り込むと RDS のセッションが出ていた。
 */
describe("タグ定義がカリキュラムと一致する", () => {
  it("SAA_TAGS の id と THEME_TEMPLATES のキーが一致する", () => {
    expect(SAA_TAGS.map((t) => t.id).sort()).toEqual(Object.keys(THEME_TEMPLATES).sort());
  });

  it("全セッションのタグが SAA_TAGS に存在する", () => {
    const known = new Set(SAA_TAGS.map((t) => t.id));
    const unknown = [...new Set(ALL_250_SESSIONS.map((s) => s.tag))].filter((t) => !known.has(t));
    expect(unknown).toEqual([]);
  });

  it("全タグに少なくとも1セッションが割り当てられている", () => {
    const used = new Set(ALL_250_SESSIONS.map((s) => s.tag));
    const unused = SAA_TAGS.map((t) => t.id).filter((id) => !used.has(id));
    expect(unused).toEqual([]);
  });

  it("250セッションある", () => {
    expect(ALL_250_SESSIONS).toHaveLength(250);
  });

  it("ドメイン配分が SAA-C03 のブループリントどおり", () => {
    const counts = ALL_250_SESSIONS.reduce<Record<string, number>>((acc, s) => {
      acc[s.domain] = (acc[s.domain] || 0) + 1;
      return acc;
    }, {});
    expect(counts).toEqual({ D1: 75, D2: 65, D3: 60, D4: 50 });
  });

  it("テーマが空でなく、装飾 ([S001] や (Step N)) を含まない", () => {
    // 装飾はセッションIDの重複表示であり、AI プロンプトにも混入していた。
    for (const s of ALL_250_SESSIONS) {
      expect(s.theme.length).toBeGreaterThan(0);
      expect(s.theme).not.toMatch(/^\[S\d{3}\]/);
      expect(s.theme).not.toMatch(/\(Step \d\)$/);
    }
  });

  it("セッションIDが一意で S001 形式", () => {
    const ids = ALL_250_SESSIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(250);
    expect(ids.every((id) => /^S\d{3}$/.test(id))).toBe(true);
  });
});

/**
 * B-6 の回帰: 250セッションのカタログが server.ts と client の2箇所にあり、
 * テーマのローテーションが 3種 と 5種 で食い違っていた。S005 以降、キューが
 * 言うセッションの内容とカリキュラム画面・AIプロンプトの内容が別物だった。
 */
describe("カタログが単一定義である", () => {
  it("server.ts が独自のカタログを再構築していない", () => {
    expect(serverSrc).not.toMatch(/Array\.from\(\{\s*length:\s*250\s*\}/);
    expect(serverSrc).toMatch(/from "\.\/src\/shared\/curriculum"/);
  });

  it("server.ts に themes テーブルのコピーが残っていない", () => {
    expect(serverSrc).not.toMatch(/const themes: Record<string, string\[\]>/);
  });

  it("client は shared の再エクスポートを使っている", () => {
    const data = readCode("src/data/curriculumData.ts");
    expect(data).toMatch(/from "\.\.\/shared\/curriculum"/);
    // 実体の定義がここに残っていないこと
    expect(data).not.toMatch(/Array\.from\(\{\s*length:/);
  });
});

/**
 * B-2 の回帰: 学習していない日に架空の実績を描き、ストリークは履歴ゼロでも
 * 5 を返していた。学習アプリが実績を捏造すると機能ごと有害になる。
 */
describe("捏造データが復活していない", () => {
  it("ヒートマップのダミー補完が無い", () => {
    expect(serverSrc).not.toMatch(/i % 7 === 1 \|\| i % 7 === 3/);
  });

  it("ストリークが延べ日数 (datesSet.size) に戻っていない", () => {
    expect(serverSrc).not.toMatch(/datesSet\.size > 0 \? datesSet\.size : 5/);
  });

  it("キュー生成のハードコード復習 fallback が復活していない", () => {
    expect(serverSrc).not.toMatch(/忘却曲線復習 \(翌日\)/);
  });

  it("StreakSection に固定の達成率が残っていない", () => {
    const streak = readCode("src/components/StreakSection.tsx");
    expect(streak).not.toMatch(/94\.2%/);
    expect(streak).not.toMatch(/streakCount \|\| 5/);
  });
});

/**
 * B-4 の回帰: 不正な correctAnswer を 0 に丸めて保存していた。
 */
describe("correctAnswer の暗黙フォールバックが復活していない", () => {
  it('`typeof ... === "number" ? ... : 0` が残っていない', () => {
    expect(serverSrc).not.toMatch(/typeof \w+\.correctAnswer === "number" \? \w+\.correctAnswer : 0/);
  });
});

/**
 * E-2 / E-5 の回帰: タイマー周り。
 * setState の updater は純粋でなければならない。副作用を入れると React 19 の
 * StrictMode が updater を二重呼び出しするため、アラーム・進捗POST・通知・
 * AI生成がすべて2回走っていた。
 */
describe("タイマーの副作用が updater の中に戻っていない", () => {
  const appSrc = readCode("src/App.tsx");

  it("setSecondsLeft の呼び出し文の中で副作用を起こしていない", () => {
    // 各 setSecondsLeft(...) を、その文の終端 `);` までで切り出して検査する。
    for (const m of appSrc.matchAll(/setSecondsLeft\([\s\S]*?\);/g)) {
      expect(m[0]).not.toMatch(/handlePhaseAutoSwitch|autoRecordPhaseLog|playAlarmSound|fetch\(/);
    }
  });

  it("フェーズ遷移は secondsLeft を監視する effect が担っている", () => {
    expect(appSrc).toMatch(/phaseCompletionKeyRef/);
  });

  it("学習時間がサイクル全長ベースの引き算に戻っていない", () => {
    // `900 - secondsLeft` は現在フェーズの残り秒とサイクル全長を混ぜており、
    // 3分フェーズ開始直後の保存で720秒を記録していた。
    expect(appSrc).not.toMatch(/900\s*-\s*secondsLeft/);
    expect(appSrc).toMatch(/elapsedCycleSeconds\(/);
  });
});

/**
 * C-2 の回帰: 閾値が server.ts (0.92/0.85) と functions (0.82/0.75) で
 * 食い違い、README はさらに別を主張していた。
 */
describe("閾値がハードコードされていない", () => {
  it("server.ts が数値リテラルで重複判定していない", () => {
    expect(serverSrc).toMatch(/THRESHOLDS\.SIMILARITY_BLOCK/);
    expect(serverSrc).toMatch(/THRESHOLDS\.SIMILARITY_WARN/);
    expect(serverSrc).not.toMatch(/maxSimilarity >= 0\.9/);
  });

  it("閾値の定義が src/shared/thresholds.ts の1箇所だけ", () => {
    expect(fs.existsSync("functions/src/config/thresholds.ts")).toBe(false);
  });
});
