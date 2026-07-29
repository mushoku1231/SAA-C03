/**
 * E-9 の回帰テスト: コンポーネントが使う独自クラスが CSS に存在すること。
 *
 * Tailwind v4 は未知のクラスに対して何も出力しないため、タイポや定義漏れが
 * 無言で通る。実際 `animate-fadeIn` は13箇所で使われていながら一度も
 * アニメーションせず、`xs:inline` に至っては全画面幅でラベルを隠していた。
 * どちらもビルドも型検査も通る。
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";

const css = fs.readFileSync("src/index.css", "utf-8");

/** src/ 配下の tsx を全部読む。 */
function readAllComponents(): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".tsx")) out.push({ file: full, text: fs.readFileSync(full, "utf-8") });
    }
  };
  walk("src");
  return out;
}

const components = readAllComponents();
const allMarkup = components.map((c) => c.text).join("\n");

describe("独自ユーティリティクラスが定義されている", () => {
  it.each(["animate-fadeIn", "custom-scrollbar", "markdown-body"])(
    "%s は index.css に定義がある",
    (cls) => {
      // 使われているなら定義もあること
      if (allMarkup.includes(cls)) {
        expect(css).toMatch(new RegExp(`\\.${cls}\\b`));
      }
    }
  );

  it("animate-fadeIn の keyframes が存在する", () => {
    expect(css).toMatch(/@keyframes\s+fadeIn/);
  });

  it("prefers-reduced-motion を尊重している", () => {
    expect(css).toMatch(/prefers-reduced-motion/);
  });
});

describe("カスタムブレークポイント", () => {
  const usedVariants = [...new Set([...allMarkup.matchAll(/\b(xs|xxs):/g)].map((m) => m[1]))];

  it("使用しているカスタム variant が @custom-variant で宣言されている", () => {
    for (const v of usedVariants) {
      expect(css).toMatch(new RegExp(`@custom-variant\\s+${v}\\b`));
    }
  });

  it("xs: を実際に使っている箇所がある (宣言が不要になったら消す)", () => {
    // 使われなくなったのに宣言だけ残る、の逆も防ぐ
    if (css.includes("@custom-variant xs")) {
      expect(usedVariants).toContain("xs");
    }
  });
});
