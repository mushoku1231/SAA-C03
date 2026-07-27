import fs from "fs";
import path from "path";
import { GoogleGenAI } from "@google/genai";

const BANK_FILE = path.join(__dirname, "seeds", "bank.json");

export async function expandBank() {
  const apiKey = process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.log("No API key provided for generateBank. Skipping expansion.");
    return;
  }

  const existingBank = JSON.parse(fs.readFileSync(BANK_FILE, "utf-8"));
  const ai = new GoogleGenAI({ apiKey });

  const prompt = `あなたはAWS SAA-C03のシニア試験問題作成者です。
現在の問題生成用シードバンク（業界、トリガー、制約、サービス、パターン）を拡張してください。

現在の件数:
- 業界(industries): ${existingBank.industries.length}
- トリガー(triggers): ${existingBank.triggers.length}
- 制約(constraints): ${existingBank.constraints.length}
- サービス(services): ${existingBank.services.length}
- パターン(patterns): ${existingBank.patterns.length}

新しくSAA-C03試験の出題範囲に沿った実践的な項目を各カテゴリ10〜20件追加し、統合した完全なJSON形式で出力してください。

出力形式は必ずJSONのみ:
{
  "industries": [...],
  "triggers": [...],
  "constraints": [...],
  "services": [...],
  "patterns": [...]
}`;

  try {
    const res = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        temperature: 1.2,
        responseMimeType: "application/json",
      },
    });

    const text = res.text || "{}";
    const expanded = JSON.parse(text.trim());

    if (expanded.industries && expanded.triggers && expanded.constraints && expanded.services && expanded.patterns) {
      fs.writeFileSync(BANK_FILE, JSON.stringify(expanded, null, 2), "utf-8");
      console.log("Successfully expanded bank.json with Gemini (temp 1.2)");
    }
  } catch (err) {
    console.error("Error expanding bank.json:", err);
  }
}

if (require.main === module) {
  expandBank();
}
