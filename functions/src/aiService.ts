import PQueue from "p-queue";
import { GoogleGenAI } from "@google/genai";

const apiQueue = new PQueue({ concurrency: 2 });

export async function callAIWithBackoff(options: {
  prompt: string;
  systemInstruction?: string;
  temperature?: number;
  tools?: any[];
  responseMimeType?: string;
  openRouterKey?: string;
  openRouterModel?: string;
}): Promise<string> {
  return apiQueue.add(async () => {
    let retries = 0;
    const maxRetries = 3;
    let delay = 1000;

    const apiKey = options.openRouterKey || process.env.OPENROUTER_API_KEY;
    const openRouterModel = options.openRouterModel || process.env.OPENROUTER_MODEL || "google/gemma-4-31b-it:free";

    while (retries <= maxRetries) {
      try {
        if (apiKey && apiKey.trim().length > 0 && apiKey.startsWith("sk-or-")) {
          // OpenRouter API call
          const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${apiKey}`,
              "Content-Type": "application/json",
              "HTTP-Referer": "https://ai.studio",
              "X-Title": "SAA-C03 Knowledge Base",
            },
            body: JSON.stringify({
              model: openRouterModel.includes("gemini-2.0-flash") ? "google/gemma-4-31b-it:free" : openRouterModel,
              messages: [
                ...(options.systemInstruction ? [{ role: "system", content: options.systemInstruction }] : []),
                { role: "user", content: options.prompt },
              ],
              temperature: options.temperature ?? 0.7,
              ...(options.tools ? { tools: options.tools } : {}),
            }),
          });

          if (response.status === 429) {
            console.warn(`[OpenRouter 429] Rate limited. Retrying in ${delay}ms... (Attempt ${retries + 1}/${maxRetries})`);
            await new Promise((r) => setTimeout(r, delay));
            delay *= 2;
            retries++;
            continue;
          }

          if (!response.ok) {
            const errText = await response.text();
            throw new Error(`OpenRouter API error (${response.status}): ${errText}`);
          }

          const data: any = await response.json();
          const message = data.choices?.[0]?.message;
          if (message?.tool_calls?.[0]?.function?.arguments) {
            return message.tool_calls[0].function.arguments;
          }
          return message?.content || "";
        } else {
          // Gemini SDK Fallback
          const geminiKey = process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY || "";
          const ai = new GoogleGenAI({ apiKey: geminiKey });
          const res = await ai.models.generateContent({
            model: "gemini-3.6-flash",
            contents: options.prompt,
            config: {
              temperature: options.temperature ?? 0.7,
              ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
              ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
              ...(options.tools ? { tools: options.tools } : {}),
            },
          });
          return res.text || "";
        }
      } catch (err: any) {
        if (retries >= maxRetries) {
          throw err;
        }
        console.warn(`[AI Call Error] ${err.message}. Retrying in ${delay}ms...`);
        await new Promise((r) => setTimeout(r, delay));
        delay *= 2;
        retries++;
      }
    }

    throw new Error("Failed to complete AI request after maximum retries.");
  });
}
