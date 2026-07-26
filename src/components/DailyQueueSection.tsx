import React from "react";
import { RotateCw, Zap, RefreshCw, CheckCircle2, Lightbulb, Play, Flame, Calendar, HelpCircle } from "lucide-react";
import { DailyQueueData, StudyLog } from "../types";

interface DailyQueueSectionProps {
  dailyQueueData: DailyQueueData | null;
  targetPace: "standard" | "light" | "heavy";
  setTargetPace: (pace: "standard" | "light" | "heavy") => void;
  fetchDailyQueue: (pace: "standard" | "light" | "heavy", forceRegenerate?: boolean) => void;
  loadingQueue: boolean;
  currentUser: { uid: string; displayName: string; email: string };
  recentStudyLogs: StudyLog[];
  handleFetchSessionGuide: (sessionId: string, theme: string, domain: string, tag: string) => void;
  handleSelectSession: (sessionId: string) => void;
  handleOpenProblemForSession?: (sessionId: string) => void;
}

export const DailyQueueSection: React.FC<DailyQueueSectionProps> = ({
  dailyQueueData,
  targetPace,
  setTargetPace,
  fetchDailyQueue,
  loadingQueue,
  currentUser,
  recentStudyLogs,
  handleFetchSessionGuide,
  handleSelectSession,
  handleOpenProblemForSession,
}) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* A4: 今日のキュー自動生成 (7 cols) */}
      <div className="lg:col-span-7 bg-slate-900/90 border border-emerald-500/40 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
        {/* Card Header & Pace Selector */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800 pb-3 gap-3">
          <div className="flex items-center gap-2.5">
            <div className="bg-emerald-600/20 text-emerald-400 p-2 rounded-xl border border-emerald-500/30 shrink-0">
              <RotateCw className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <span>A4 今日の自動キュー</span>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30 font-mono">
                  固定デイリーキュー
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                1日の学習は固定化（日付切り替わり時に自動選出 / 手動更新可）
              </p>
            </div>
          </div>

          {/* Target Pace Control Selector - Mobile Optimized */}
          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
            <div className="flex items-center gap-1 overflow-x-auto max-w-full py-0.5">
              <button
                type="button"
                onClick={() => {
                  setTargetPace("standard");
                  fetchDailyQueue("standard", true);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap touch-manipulation ${
                  targetPace === "standard"
                    ? "bg-emerald-600 text-white shadow"
                    : "text-slate-400 hover:text-white hover:bg-slate-800"
                }`}
              >
                標準(3+3)
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetPace("light");
                  fetchDailyQueue("light", true);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap touch-manipulation ${
                  targetPace === "light"
                    ? "bg-blue-600 text-white shadow"
                    : "text-slate-400 hover:text-white hover:bg-slate-800"
                }`}
              >
                控えめ(1+2)
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetPace("heavy");
                  fetchDailyQueue("heavy", true);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap touch-manipulation ${
                  targetPace === "heavy"
                    ? "bg-purple-600 text-white shadow"
                    : "text-slate-400 hover:text-white hover:bg-slate-800"
                }`}
              >
                集中(5+4)
              </button>
            </div>

            <button
              type="button"
              onClick={() => fetchDailyQueue(targetPace, true)}
              disabled={loadingQueue}
              className="flex items-center gap-1 text-xs text-emerald-400 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 rounded-lg border border-slate-700 transition touch-manipulation active:scale-95"
              title="本日のキューを手動で再選出・更新"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? "animate-spin" : ""}`} />
              <span className="hidden xs:inline">手動更新</span>
            </button>
          </div>
        </div>

        {/* Plan Pace Status Banner */}
        <div className="bg-slate-950/80 p-2.5 rounded-xl border border-slate-800/80 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-slate-300 text-[11px] sm:text-xs">
            <span className="text-emerald-400 font-bold flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>本日進捗:</span>
            </span>
            <span className="bg-blue-950 text-blue-300 px-2 py-0.5 rounded border border-blue-800 font-mono font-bold">
              本日の新規枠 {dailyQueueData?.planInfo?.completedNewCount ?? 0}/{dailyQueueData?.planInfo?.totalNewCount ?? (targetPace === "standard" ? 3 : targetPace === "light" ? 1 : 5)} 完了
            </span>
            <span className="bg-emerald-950 text-emerald-300 px-2 py-0.5 rounded border border-emerald-800 font-mono font-bold">
              復習枠 {dailyQueueData?.planInfo?.completedReviewCount ?? 0}/{dailyQueueData?.planInfo?.totalReviewCount ?? (targetPace === "standard" ? 3 : targetPace === "light" ? 2 : 4)} 完了
            </span>
          </div>
          <div className="text-[10px] text-amber-300 font-mono bg-amber-950/60 px-2 py-0.5 rounded border border-amber-900/80">
            完了目安: 約 {dailyQueueData?.planInfo?.totalDaysNeeded || Math.ceil(250 / (targetPace === "standard" ? 3 : targetPace === "light" ? 1 : 5))} 日
          </div>
        </div>

        {/* Queue List Cards - Mobile Optimized Clean Layout */}
        <div className="space-y-2.5">
          {dailyQueueData?.queue.map((item, idx) => {
            const isCompleted = item.isDone || item.status === "done";
            return (
              <div
                key={idx}
                className={`p-3 sm:p-3.5 rounded-xl border transition flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  isCompleted
                    ? "bg-slate-950/70 border-emerald-500/30 opacity-80 hover:opacity-100"
                    : item.type === "new"
                    ? "bg-gradient-to-r from-blue-950/40 via-slate-900 to-slate-900 border-blue-500/50"
                    : "bg-gradient-to-r from-emerald-950/30 via-slate-900 to-slate-900 border-emerald-500/40"
                }`}
              >
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-[10px] font-bold font-mono px-2 py-0.5 rounded-md ${
                      item.type === "new" ? "bg-blue-600 text-white" : "bg-emerald-600 text-white"
                    }`}>
                      {item.type === "new" ? "新規" : `復習${idx}`}
                    </span>
                    <span className="font-mono font-bold text-xs text-white bg-slate-800 px-2 py-0.5 rounded border border-slate-700">
                      {item.sessionId}
                    </span>
                    <span className="text-[10px] text-amber-300 bg-amber-950/80 px-1.5 py-0.5 rounded border border-amber-800 font-medium">
                      {item.interval}
                    </span>
                    {isCompleted ? (
                      <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-md font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        <span>消化完了</span>
                      </span>
                    ) : (
                      item.confidence && (
                        <span className="text-[10px] text-slate-400 font-mono">
                          ({item.confidence})
                        </span>
                      )
                    )}
                  </div>

                  <div className={`font-bold text-xs ${isCompleted ? "text-emerald-300/90 line-through decoration-emerald-500/50" : "text-slate-100"} truncate`}>
                    {item.theme}
                  </div>

                  <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
                    <span className="bg-slate-800/90 px-1.5 py-0.5 rounded text-slate-300 font-mono text-[9px]">{item.domain}</span>
                    <span className="bg-slate-800/90 px-1.5 py-0.5 rounded text-slate-300 font-mono text-[9px]">{item.tag}</span>
                  </div>
                </div>

                {/* Action Buttons - Easy Touch Target */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0 pt-1 sm:pt-0 border-t sm:border-0 border-slate-800/60 justify-end">
                  <button
                    type="button"
                    onClick={() => handleFetchSessionGuide(item.sessionId, item.theme, item.domain, item.tag)}
                    className="flex-1 sm:flex-none flex items-center justify-center gap-1 bg-amber-950/90 hover:bg-amber-900 text-amber-300 border border-amber-800 px-2.5 py-1.5 rounded-xl text-xs font-bold transition touch-manipulation min-h-[36px] active:scale-95"
                    title="AI直感解説（図解・語呂合わせ・比較表）を表示"
                  >
                    <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                    <span>💡 AI解説</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (handleOpenProblemForSession) {
                        handleOpenProblemForSession(item.sessionId);
                      }
                    }}
                    className="flex-1 sm:flex-none flex items-center justify-center gap-1 bg-blue-950/90 hover:bg-blue-900 text-blue-300 border border-blue-800 px-2.5 py-1.5 rounded-xl text-xs font-bold transition touch-manipulation min-h-[36px] active:scale-95"
                    title="このセッションの問題演習を開く"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-blue-400" />
                    <span>📝 問題</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectSession(item.sessionId)}
                    className={`flex-1 sm:flex-none flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition shadow-md touch-manipulation min-h-[36px] active:scale-95 ${
                      isCompleted
                        ? "bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700"
                        : "bg-indigo-600 hover:bg-indigo-500 text-white"
                    }`}
                    title="タイマー対象セッションにセット"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{isCompleted ? "再学習" : "▶ 選択"}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* A5: 継続支援 - ストリーク & GitHub草風ヒートマップ (5 cols) */}
      <div className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 gap-2">
          <div className="flex items-center gap-2.5">
            <div className="bg-amber-500/20 text-amber-400 p-2 rounded-xl border border-amber-500/30 shrink-0">
              <Flame className="w-5 h-5 animate-bounce" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <span>A5 学習アクティビティ草マップ</span>
              </h3>
              <p className="text-[11px] text-slate-400">
                継続ストリーク & 60日間ログ
              </p>
            </div>
          </div>

          {/* Streak Badge */}
          <div className="bg-gradient-to-r from-amber-600 to-orange-600 text-white px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl font-bold text-xs flex items-center gap-1 shadow-lg shadow-amber-900/40 shrink-0">
            <Flame className="w-3.5 h-3.5 fill-current" />
            <span>{dailyQueueData?.streakCount || 5}日連続!</span>
          </div>
        </div>

        {/* GitHub-style Grass Heatmap */}
        <div>
          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2 font-medium">
            <span className="flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-emerald-400" />
              <span>過去60日間</span>
            </span>
            <span className="text-[10px] font-mono text-slate-500 truncate max-w-[120px]">
              users/{currentUser.uid}
            </span>
          </div>

          <div className="bg-slate-950/90 p-3 rounded-xl border border-slate-800">
            <div className="grid grid-flow-col grid-rows-5 gap-1.5 overflow-x-auto pb-1">
              {dailyQueueData?.heatMapData.map((d, i) => {
                let bgClass = "bg-slate-800/50 hover:border-slate-500";
                if (d.count === 1) bgClass = "bg-emerald-900/80 border border-emerald-700/60";
                else if (d.count === 2) bgClass = "bg-emerald-600 border border-emerald-500";
                else if (d.count >= 3) bgClass = "bg-emerald-400 border border-emerald-300 text-slate-950 font-bold";

                return (
                  <div
                    key={i}
                    title={`${d.date}: ${d.count} セッション実行`}
                    className={`w-3.5 h-3.5 rounded-sm transition cursor-pointer text-[8px] flex items-center justify-center shrink-0 ${bgClass}`}
                  />
                );
              })}
            </div>

            <div className="flex items-center justify-between text-[10px] text-slate-500 mt-2.5 pt-2 border-t border-slate-900">
              <span>少 (0回)</span>
              <div className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-800/80 border border-slate-700"></span>
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-900/80 border border-emerald-700"></span>
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600"></span>
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400"></span>
              </div>
              <span>多 (3+回)</span>
            </div>
          </div>
        </div>

        {/* Quick Stats Summary */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800">
            <div className="text-slate-400 text-[10px]">累計ログ記録数</div>
            <div className="text-base font-bold text-white mt-0.5 font-mono">
              {recentStudyLogs.length} 回
            </div>
          </div>
          <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800">
            <div className="text-slate-400 text-[10px]">復習達成率</div>
            <div className="text-base font-bold text-emerald-400 mt-0.5 font-mono">
              94.2%
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
