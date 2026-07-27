import React from "react";
import { Clock, Brain, Search, PlusCircle, Zap, BarChart3, Calendar, ChevronRight } from "lucide-react";
import { ManageTab } from "../types";

interface ModeTabsProps {
  mainMode: "study" | "manage";
  setMainMode: (mode: "study" | "manage") => void;
  activeTab: ManageTab;
  setActiveTab: (tab: ManageTab) => void;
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
                <span>今日の学習</span>
              </div>
              <div className="text-[10px] text-slate-300 font-normal">
                毎日15分、決まった流れで学習を進めます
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
                <span>問題を管理</span>
              </div>
              <div className="text-[10px] text-slate-300 font-normal">
                問題を探し、作り、解いて、弱点を確認します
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
            { id: "explorer", label: "さがす", icon: Search },
            { id: "generate", label: "問題をつくる", icon: PlusCircle },
            { id: "solve", label: "問題を解く", icon: Brain },
            ...(import.meta.env.DEV ? [{ id: "dedup", label: "重複検知シミュレータ", icon: Zap }] : []),
            { id: "analytics", label: "苦手を見る", icon: BarChart3 },
            { id: "curriculum", label: "計画を立てる", icon: Calendar },
          ].map((tab) => {
            const IconComp = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as ManageTab)}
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
