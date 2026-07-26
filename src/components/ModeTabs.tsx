import React from "react";
import { Clock, Brain, Search, PlusCircle, Zap, BarChart3, ChevronRight } from "lucide-react";

interface ModeTabsProps {
  mainMode: "study" | "manage";
  setMainMode: (mode: "study" | "manage") => void;
  activeTab: "explorer" | "generate" | "solve" | "dedup" | "analytics";
  setActiveTab: (tab: "explorer" | "generate" | "solve" | "dedup" | "analytics") => void;
}

export function ModeTabs({
  mainMode,
  setMainMode,
  activeTab,
  setActiveTab
}: ModeTabsProps) {
  return (
    <div className="bg-slate-900/95 border border-slate-800 rounded-2xl p-2.5 shadow-xl space-y-2">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {/* Mode 1: 15-Min Study Cycle */}
        <button
          onClick={() => setMainMode("study")}
          className={`p-3 rounded-xl border font-bold text-xs transition flex items-center justify-between min-h-[48px] ${
            mainMode === "study"
              ? "bg-gradient-to-r from-indigo-900/80 to-blue-900/80 border-indigo-500 text-white shadow-lg ring-1 ring-indigo-400"
              : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className={`p-2 rounded-lg ${mainMode === "study" ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-400"}`}>
              <Clock className="w-4 h-4" />
            </div>
            <div className="text-left">
              <div className="text-sm font-bold flex items-center gap-1.5">
                <span>⚡ 本日の15分高速学習</span>
                {mainMode === "study" && (
                  <span className="text-[10px] bg-indigo-500/30 text-indigo-200 px-2 py-0.5 rounded-full border border-indigo-400/40">
                    アクティブ
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-300 font-normal">
                タイマー / デイリーキュー / 学習ログ / カリキュラム(250セッション)
              </div>
            </div>
          </div>
          <ChevronRight className={`w-4 h-4 transition ${mainMode === "study" ? "rotate-90 text-indigo-300" : "text-slate-600"}`} />
        </button>

        {/* Mode 2: Knowledge & AI Management */}
        <button
          onClick={() => {
            setMainMode("manage");
            if (activeTab === "explorer") setActiveTab("explorer");
          }}
          className={`p-3 rounded-xl border font-bold text-xs transition flex items-center justify-between min-h-[48px] ${
            mainMode === "manage"
              ? "bg-gradient-to-r from-purple-900/80 to-indigo-900/80 border-purple-500 text-white shadow-lg ring-1 ring-purple-400"
              : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className={`p-2 rounded-lg ${mainMode === "manage" ? "bg-purple-600 text-white" : "bg-slate-800 text-slate-400"}`}>
              <Brain className="w-4 h-4" />
            </div>
            <div className="text-left">
              <div className="text-sm font-bold flex items-center gap-1.5">
                <span>🧠 ナレッジ & AI問題管理</span>
                {mainMode === "manage" && (
                  <span className="text-[10px] bg-purple-500/30 text-purple-200 px-2 py-0.5 rounded-full border border-purple-400/40">
                    アクティブ
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-300 font-normal">
                検索 / AI問題生成 / 本番演習・精錬 / 重複検知 / 弱点分析
              </div>
            </div>
          </div>
          <ChevronRight className={`w-4 h-4 transition ${mainMode === "manage" ? "rotate-90 text-purple-300" : "text-slate-600"}`} />
        </button>
      </div>

      {/* Sub Navigation Bar for Management Mode */}
      {mainMode === "manage" && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800 text-xs animate-fadeIn">
          {[
            { id: "explorer", label: "検索・ナレッジ一覧", icon: Search },
            { id: "generate", label: "問題生成 & 5Step保存", icon: PlusCircle },
            { id: "solve", label: "本番演習 & 解説自動精錬", icon: Brain },
            { id: "dedup", label: "重複検知シミュレータ", icon: Zap },
            { id: "analytics", label: "弱点 & 正答率分析", icon: BarChart3 },
          ].map((tab) => {
            const IconComp = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-3 py-2 rounded-xl font-bold flex items-center gap-1.5 transition min-h-[40px] text-xs ${
                  isActive
                    ? "bg-purple-600 text-white shadow-md shadow-purple-900/40"
                    : "bg-slate-950 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800"
                }`}
              >
                <IconComp className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
