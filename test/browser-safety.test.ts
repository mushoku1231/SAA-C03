/**
 * ブラウザに配信されるコードが Node 専用の API を触っていないことを守る。
 *
 * 実際に踏んだ事故: 埋め込みモデルを環境変数で差し替えられるようにした際、
 * `src/shared/embedding.ts` に `process.env.EMBEDDING_MODEL_ID` を書いた。
 * このモジュールは `src/App.tsx` から（models.ts の再エクスポート経由で）
 * 読み込まれるため、dev サーバがそのままブラウザへ配信し、
 * `ReferenceError: process is not defined` でアプリ全体が起動しなくなった。
 *
 * たちが悪いのは、**型検査も本番ビルドも通る**こと:
 *  - tsc は @types/node があるので process を有効な識別子とみなす
 *  - vite build は未使用エクスポートを tree-shaking で落とすので消える
 *  - dev モードだけが tree-shaking をしないので、そこでだけ壊れる
 *
 * サーバ専用の値が要るときは server.ts 側で解決して渡すこと。
 */
import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";

/** src/ 配下の .ts / .tsx を列挙する（ブラウザに届きうるコード）。 */
function collectClientSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectClientSources(full));
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

const sources = collectClientSources("src").map((file) => ({
  file: file.replace(/\\/g, "/"),
  // コメント内の言及は対象外
  code: fs
    .readFileSync(file, "utf-8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, ""),
}));

describe("src/ 配下は Node 専用 API を参照しない", () => {
  it("列挙できている（走査が壊れていない）", () => {
    expect(sources.length).toBeGreaterThan(15);
    expect(sources.map((s) => s.file)).toContain("src/shared/embedding.ts");
    expect(sources.map((s) => s.file)).toContain("src/App.tsx");
  });

  it("process.env を参照していない", () => {
    // Vite では import.meta.env を使う。サーバ専用の設定は server.ts で解決する。
    const offenders = sources.filter((s) => /\bprocess\s*\.\s*env\b/.test(s.code)).map((s) => s.file);
    expect(offenders).toEqual([]);
  });

  it("process の他のプロパティも参照していない", () => {
    const offenders = sources
      .filter((s) => /\bprocess\s*\.\s*(argv|cwd|exit|platform|version)\b/.test(s.code))
      .map((s) => s.file);
    expect(offenders).toEqual([]);
  });

  it("Node 組み込みモジュールを import していない", () => {
    // fs / path / crypto などはブラウザに存在しない。
    const offenders = sources
      .filter((s) =>
        /\bfrom\s+["'](?:node:)?(fs|path|os|child_process|crypto|http|https|net|stream)["']/.test(s.code)
      )
      .map((s) => s.file);
    expect(offenders).toEqual([]);
  });
});

describe("埋め込み設定はコードに直書きされている", () => {
  const shared = fs.readFileSync("src/shared/embedding.ts", "utf-8");

  it("モデルと次元数がリテラルで定義されている", () => {
    expect(shared).toMatch(/EMBEDDING_MODEL\s*=\s*"gemini-embedding-001"/);
    expect(shared).toMatch(/EMBEDDING_OUTPUT_DIMENSIONS\s*=\s*768/);
  });

  it("環境変数による差し替えが復活していない", () => {
    // ブラウザにも配信されるモジュールなので、process.env を持ち込むと
    // dev モードだけが ReferenceError で壊れる（上の走査で検出済み）。
    expect(shared).not.toMatch(/EMBEDDING_MODEL_ID/);
  });
});
