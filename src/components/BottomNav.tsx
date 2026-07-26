import React from "react";
import { BookOpen, Brain, BarChart3, Database, Sparkles } from "lucide-react";

export type MobileNavTarget = "study" | "solve" | "analytics" | "manage";

interface BottomNavProps {
  mainMode: "study" | "manage";
  activeTab: "explorer" | "generate" | "solve" | "dedup" | "analytics";
  onSelectNav: (target: MobileNavTarget) => void;
  timerRunning?: boolean;
  bookmarkedCount?: number;
}

export function BottomNav({
  mainMode,
  activeTab,
  onSelectNav,
  timerRunning,
  bookmarkedCount = 0
}: BottomNavProps) {
  // Determine current active navigation item
  const currentTarget: MobileNavTarget =
    mainMode === "study"
      ? "study"
      : activeTab === "solve"
      ? "solve"
      : activeTab === "analytics"
      ? "analytics"
      : "manage";

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-slate-950/95 backdrop-blur-xl border-t border-slate-800/80 z-[100] px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-2xl pointer-events-auto select-none">
      <div className="grid grid-cols-4 gap-1 max-w-md mx-auto">
        {/* 1. Study 15min */}
        <button
          type="button"
          onClick={() => onSelectNav("study")}
          className={`flex flex-col items-center justify-center min-h-[50px] py-1 px-1 rounded-xl transition active:scale-95 touch-manipulation ${
            currentTarget === "study"
              ? "bg-indigo-600/20 text-indigo-400 font-bold border border-indigo-500/40"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <div className="relative">
            <BookOpen className="w-5 h-5" />
            {timerRunning && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-400 rounded-full animate-ping" />
            )}
          </div>
          <span className="text-[10px] mt-0.5 tracking-tight font-medium">15分学習</span>
        </button>

        {/* 2. Solve & Review */}
        <button
          type="button"
          onClick={() => onSelectNav("solve")}
          className={`flex flex-col items-center justify-center min-h-[50px] py-1 px-1 rounded-xl transition active:scale-95 touch-manipulation ${
            currentTarget === "solve"
              ? "bg-purple-600/20 text-purple-400 font-bold border border-purple-500/40"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <div className="relative">
            <Brain className="w-5 h-5" />
            {bookmarkedCount > 0 && (
              <span className="absolute -top-1 -right-1 px-1 min-w-[14px] h-3.5 bg-amber-500 text-slate-950 font-extrabold text-[8px] rounded-full flex items-center justify-center">
                {bookmarkedCount}
              </span>
            )}
          </div>
          <span className="text-[10px] mt-0.5 tracking-tight font-medium">演習・復習</span>
        </button>

        {/* 3. Analytics */}
        <button
          type="button"
          onClick={() => onSelectNav("analytics")}
          className={`flex flex-col items-center justify-center min-h-[50px] py-1 px-1 rounded-xl transition active:scale-95 touch-manipulation ${
            currentTarget === "analytics"
              ? "bg-blue-600/20 text-blue-400 font-bold border border-blue-500/40"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <BarChart3 className="w-5 h-5" />
          <span className="text-[10px] mt-0.5 tracking-tight font-medium">弱点・進捗</span>
        </button>

        {/* 4. Knowledge Management */}
        <button
          type="button"
          onClick={() => onSelectNav("manage")}
          className={`flex flex-col items-center justify-center min-h-[50px] py-1 px-1 rounded-xl transition active:scale-95 touch-manipulation ${
            currentTarget === "manage"
              ? "bg-emerald-600/20 text-emerald-400 font-bold border border-emerald-500/40"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Database className="w-5 h-5" />
          <span className="text-[10px] mt-0.5 tracking-tight font-medium">ナレッジDB</span>
        </button>
      </div>
    </nav>
  );
}
