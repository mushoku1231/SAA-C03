import React, { useState, useEffect } from "react";
import { Cpu, Key, CheckCircle, AlertCircle, X, Sparkles, RefreshCw, Layers, History, Plus, Stethoscope } from "lucide-react";

interface AiSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (key: string, model: string, provider: "gemini" | "openrouter") => void;
}

// Single definition, shared with the server. The literal used to be repeated
// here and in App.tsx alongside a filter that scrubbed the broken default.
import { DEFAULT_OPENROUTER_MODEL as DEFAULT_MODEL } from "../shared/models";

export function AiSettingsModal({ isOpen, onClose, onSaved }: AiSettingsModalProps) {
  const [provider, setProvider] = useState<"gemini" | "openrouter">("openrouter");
  const [apiKey, setApiKey] = useState("");
  const [selectedModel, setSelectedModel] = useState(DEFAULT_MODEL);
  const [inputModel, setInputModel] = useState(DEFAULT_MODEL);
  const [modelHistory, setModelHistory] = useState<string[]>([]);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string; provider?: string; modelUsed?: string } | null>(null);

  // Environment diagnostics. Exists because the deployed runtime (Google AI
  // Studio) behaves differently from local in ways we cannot read from docs,
  // and DevTools is not always usable there -- so the report has to be
  // obtainable from the UI itself.
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagText, setDiagText] = useState<string | null>(null);
  const [diagCopied, setDiagCopied] = useState(false);
  const diagRef = React.useRef<HTMLTextAreaElement>(null);

  // Load configuration and history on mount / modal open
  useEffect(() => {
    if (!isOpen) return;

    const savedProvider = (localStorage.getItem("aiProvider") as "gemini" | "openrouter") || "openrouter";
    const savedKey = localStorage.getItem("openRouterKey") || "";
    const savedModel = localStorage.getItem("openRouterModel") || DEFAULT_MODEL;

    setProvider(savedProvider);
    setApiKey(savedKey);

    // Fetch persisted model history from server + merge with localStorage
    fetch("/api/aiModels")
      .then((res) => res.json())
      .then((data) => {
        let serverModels: string[] = [];
        if (data && Array.isArray(data.models)) {
          serverModels = data.models;
        }

        let localHistory: string[] = [];
        try {
          const parsed = JSON.parse(localStorage.getItem("openRouterModelHistory") || "[]");
          if (Array.isArray(parsed)) localHistory = parsed;
        } catch (e) {
          console.warn("Failed to parse local model history:", e);
        }

        // Merge and deduplicate. The old "filter out gemini-2.0-flash" step is
        // gone: it hid a broken default instead of fixing it (see
        // src/shared/models.ts).
        const merged = Array.from(new Set([...serverModels, ...localHistory, savedModel, DEFAULT_MODEL]))
          .filter(Boolean);

        setModelHistory(merged);

        if (merged.includes(savedModel)) {
          setSelectedModel(savedModel);
          setInputModel(savedModel);
          setIsAddingNew(false);
        } else {
          setSelectedModel("custom");
          setInputModel(savedModel);
          setIsAddingNew(true);
        }
      })
      .catch((err) => {
        console.warn("Failed to load AI models from server:", err);
        // Fallback to local
        let localHistory: string[] = [];
        try {
          localHistory = JSON.parse(localStorage.getItem("openRouterModelHistory") || "[]");
        } catch (_) {}
        const merged = Array.from(new Set([...localHistory, savedModel, DEFAULT_MODEL])).filter(Boolean);
        setModelHistory(merged);
        setSelectedModel(savedModel);
        setInputModel(savedModel);
      });
  }, [isOpen]);

  if (!isOpen) return null;

  const currentModelToUse = (isAddingNew ? inputModel : selectedModel).trim() || DEFAULT_MODEL;

  // Helper to persist model to server & local storage
  const persistModel = async (modelId: string) => {
    if (!modelId || !modelId.trim()) return;
    const cleanId = modelId.trim();

    // Local Storage History
    try {
      const existing: string[] = JSON.parse(localStorage.getItem("openRouterModelHistory") || "[]");
      const updated = Array.from(new Set([cleanId, ...existing]));
      localStorage.setItem("openRouterModelHistory", JSON.stringify(updated));
      setModelHistory(updated);
    } catch (e) {
      console.warn("Error saving model history locally:", e);
    }

    // Server Persistence
    try {
      await fetch("/api/saveAiModel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId: cleanId }),
      });
    } catch (e) {
      console.warn("Error persisting model to server:", e);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);

    const modelToTest = currentModelToUse;

    try {
      const res = await fetch("/api/checkAiStatus", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-openrouter-key": provider === "openrouter" ? apiKey.trim() : "",
          "x-openrouter-model": modelToTest,
        },
        body: JSON.stringify({
          openRouterKey: provider === "openrouter" ? apiKey.trim() : "",
          openRouterModel: modelToTest,
        }),
      });

      const data = await res.json();

      // The server reports `ok`, not `success`. Reading the wrong field meant
      // this branch never ran: a working connection was still shown as a
      // failure, which is what made OpenRouter look broken.
      if (res.ok && data.ok) {
        const modelUsed = data.model || data.modelUsed || modelToTest;
        setTestResult({
          success: true,
          message: `接続成功！ (使用プロバイダ: ${data.provider === "openrouter" ? "OpenRouter" : data.provider === "demo" ? "未設定 (デモ)" : "Gemini API"}, モデル: ${modelUsed})`,
          provider: data.provider,
          modelUsed,
        });

        // Auto-save model to history upon successful test
        await persistModel(modelToTest);
      } else {
        setTestResult({
          success: false,
          message:
            data.error ||
            `AI接続テストに失敗しました (HTTP ${res.status})。APIキーまたはモデルIDをご確認ください。`,
        });
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        message: `通信エラー: ${err.message || "サーバーに応答がありません"}`,
      });
    } finally {
      setTesting(false);
    }
  };

  const handleRunDiagnostics = async () => {
    setDiagRunning(true);
    setDiagCopied(false);
    setDiagText(null);
    try {
      // Send the key currently in the form so the probe can measure the free
      // OpenRouter embedding models. Without it that section is skipped --
      // the deployed environment has no OPENROUTER_API_KEY of its own.
      const res = await fetch("/api/diagnostics", {
        headers: {
          Accept: "application/json",
          "x-openrouter-key": provider === "openrouter" ? apiKey.trim() : "",
        },
      });
      const body = await res.text();
      if (!res.ok) {
        setDiagText([`HTTP ${res.status}`, "", body.slice(0, 2000)].join("\n"));
        return;
      }
      // A SPA fallback returns index.html, which means the deployed build does
      // not have this endpoint yet. Say so rather than showing raw HTML.
      if (body.trimStart().startsWith("<")) {
        setDiagText(
          [
            "サーバが JSON ではなく HTML を返しました。",
            "デプロイされているコードに /api/diagnostics がまだ含まれていない可能性が高いです。",
            "最新のコードを push して再デプロイしてください。",
            "",
            `(応答の先頭: ${body.slice(0, 120)}…)`,
          ].join("\n")
        );
        return;
      }
      setDiagText(JSON.stringify(JSON.parse(body), null, 2));
    } catch (err: any) {
      setDiagText(`診断の実行に失敗しました: ${err?.message || String(err)}`);
    } finally {
      setDiagRunning(false);
    }
  };

  const handleCopyDiagnostics = async () => {
    if (!diagText) return;
    try {
      // Requires a secure context and, inside an iframe, clipboard-write
      // permission -- neither is guaranteed here.
      await navigator.clipboard.writeText(diagText);
      setDiagCopied(true);
      setTimeout(() => setDiagCopied(false), 2500);
    } catch {
      // Fallback: select the text so Ctrl+C works.
      diagRef.current?.focus();
      diagRef.current?.select();
    }
  };

  const handleSave = async () => {
    const finalModel = currentModelToUse;
    localStorage.setItem("aiProvider", provider);
    localStorage.setItem("openRouterKey", apiKey.trim());
    localStorage.setItem("openRouterModel", finalModel);

    await persistModel(finalModel);

    onSaved(apiKey.trim(), finalModel, provider);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl text-white shadow-lg shadow-indigo-500/20">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                AIモデル・プロバイダー設定
                <span className="text-[10px] bg-indigo-950 text-indigo-300 border border-indigo-800 px-1.5 py-0.5 rounded font-mono">
                  モデル履歴永続化
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                OpenRouterで利用したモデルは記録され、アップデート後も保持されます
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 overflow-y-auto custom-scrollbar">
          {/* Provider Selection */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-indigo-400" />
              AIプロバイダー選択
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setProvider("openrouter")}
                className={`p-3 rounded-xl border text-left transition flex flex-col justify-between ${
                  provider === "openrouter"
                    ? "bg-indigo-950/60 border-indigo-500 text-white shadow-lg shadow-indigo-500/10"
                    : "bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-sm text-indigo-300">OpenRouter</span>
                  <Sparkles className="w-4 h-4 text-indigo-400" />
                </div>
                <p className="text-[11px] leading-tight text-slate-400">
                  OpenRouterキーで各種AIモデルを利用可能（入力モデル履歴を保存）
                </p>
              </button>

              <button
                type="button"
                onClick={() => setProvider("gemini")}
                className={`p-3 rounded-xl border text-left transition flex flex-col justify-between ${
                  provider === "gemini"
                    ? "bg-purple-950/60 border-purple-500 text-white shadow-lg shadow-purple-500/10"
                    : "bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-sm text-purple-300">Gemini (標準)</span>
                  <Cpu className="w-4 h-4 text-purple-400" />
                </div>
                <p className="text-[11px] leading-tight text-slate-400">
                  システム組み込みの標準 Gemini API (Gemini 2.0 Flash) を使用
                </p>
              </button>
            </div>
          </div>

          {/* OpenRouter Configuration */}
          {provider === "openrouter" && (
            <div className="space-y-4 bg-slate-950/70 p-4 rounded-xl border border-slate-800 animate-fadeIn">
              {/* API Key */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-indigo-400" />
                  OpenRouter API Key
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="sk-or-v1-..."
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500 font-mono"
                />
                <p className="text-[10px] text-slate-400">
                  ※ APIキーは端末およびサーバー側に安全に保管されリクエスト時のみ使用されます。
                </p>
              </div>

              {/* Model History Selection */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-indigo-400" />
                    利用モデル履歴 (1度入力したモデルを自動記憶)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingNew(!isAddingNew);
                      if (!isAddingNew) setInputModel("");
                    }}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-medium hover:underline"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{isAddingNew ? "履歴から選択" : "新しいモデルを入力"}</span>
                  </button>
                </div>

                {!isAddingNew ? (
                  <div className="space-y-2">
                    <select
                      value={selectedModel}
                      onChange={(e) => {
                        if (e.target.value === "ADD_NEW") {
                          setIsAddingNew(true);
                          setInputModel("");
                        } else {
                          setSelectedModel(e.target.value);
                          setInputModel(e.target.value);
                        }
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-indigo-500 font-mono"
                    >
                      {modelHistory.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      <option value="ADD_NEW">+ ➕ 新しいモデルIDを入力...</option>
                    </select>

                    {/* Quick selection chips for saved models */}
                    {modelHistory.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {modelHistory.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setSelectedModel(m);
                              setInputModel(m);
                              setIsAddingNew(false);
                            }}
                            className={`text-[10px] font-mono px-2 py-1 rounded-lg border transition ${
                              selectedModel === m && !isAddingNew
                                ? "bg-indigo-950 border-indigo-500 text-indigo-200"
                                : "bg-slate-900/80 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                            }`}
                          >
                            {m.length > 30 ? m.slice(0, 28) + "..." : m}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5 animate-fadeIn">
                    <input
                      type="text"
                      value={inputModel}
                      onChange={(e) => setInputModel(e.target.value)}
                      placeholder="モデルIDを入力 (例: anthropic/claude-3.5-sonnet, deepseek/deepseek-r1)"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white font-mono placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                      autoFocus
                    />
                    <p className="text-[10px] text-slate-400">
                      入力したモデルIDは一度保存・テストされると自動的にリストに記録されます。
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Test Status Feedback */}
          {testResult && (
            <div
              className={`p-3.5 rounded-xl text-xs flex items-start gap-2.5 animate-fadeIn border ${
                testResult.success
                  ? "bg-emerald-950/60 border-emerald-800/80 text-emerald-200"
                  : "bg-rose-950/60 border-rose-800/80 text-rose-200"
              }`}
            >
              {testResult.success ? (
                <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <span className="font-bold">{testResult.success ? "通信確認成功" : "エラー"}</span>
                <p className="opacity-90">{testResult.message}</p>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        {/* 環境診断: デプロイ先で何が使えるかを実際に問い合わせて表示する */}
        <div className="px-6 pb-5 pt-1 border-t border-slate-800/70">
          <div className="flex items-center justify-between gap-2 pt-4">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Stethoscope className="w-3.5 h-3.5 text-cyan-400" />
              <span className="font-semibold">環境診断</span>
              <span className="text-[10px] text-slate-500">
                利用可能なモデル・外部通信の可否を実際に確認します
              </span>
            </div>
            <button
              type="button"
              onClick={handleRunDiagnostics}
              disabled={diagRunning}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-200 rounded-lg text-[11px] font-semibold transition border border-cyan-900/60 disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${diagRunning ? "animate-spin" : ""}`} />
              <span>{diagRunning ? "診断中… (最大40秒)" : "診断を実行"}</span>
            </button>
          </div>

          {diagRunning && (
            <p className="text-[10px] text-slate-500 mt-2">
              外部への疎通確認とモデル一覧の取得を行うため、完了まで10〜40秒かかります。
            </p>
          )}

          {diagText && (
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-slate-500">
                  下のテキストを全選択してコピーしてください（クリックで全選択されます）
                </span>
                <button
                  type="button"
                  onClick={handleCopyDiagnostics}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-semibold transition border border-slate-700 shrink-0"
                >
                  {diagCopied ? "コピーしました" : "クリップボードにコピー"}
                </button>
              </div>
              <textarea
                ref={diagRef}
                readOnly
                value={diagText}
                onClick={(e) => e.currentTarget.select()}
                spellCheck={false}
                className="w-full h-56 bg-slate-950 border border-slate-800 rounded-xl p-3 text-[10px] font-mono text-slate-300 resize-y custom-scrollbar"
              />
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-800 bg-slate-950/50 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition border border-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? "animate-spin" : ""}`} />
            <span>{testing ? "テスト中..." : "接続テスト"}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white transition"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-indigo-500/20"
            >
              設定を保存
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
