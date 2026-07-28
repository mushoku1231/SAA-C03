import React from "react";
import { Flame, Calendar } from "lucide-react";
import { DailyQueueData, StudyLog } from "../types";

interface StreakSectionProps {
  dailyQueueData: DailyQueueData | null;
  currentUser: { uid: string; displayName: string; email: string };
  recentStudyLogs: StudyLog[];
}

export const StreakSection: React.FC<StreakSectionProps> = ({
  dailyQueueData,
  currentUser,
  recentStudyLogs,
}) => {
  // `?? 0`, not `|| 0`: a real streak of 0 must be shown as 0. This used to be
  // `|| 5`, which announced "5日連続!" to someone who had never studied.
  const streakCount = dailyQueueData?.streakCount ?? 0;

  // Today's review completion. Previously a hard-coded "94.2%" with no
  // calculation behind it at all.
  const completedReviews = dailyQueueData?.planInfo?.completedReviewCount ?? 0;
  const totalReviews = dailyQueueData?.planInfo?.totalReviewCount ?? 0;
  const reviewRateLabel =
    totalReviews > 0 ? `${Math.round((completedReviews / totalReviews) * 100)}%` : "—";

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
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
          <span>{streakCount > 0 ? `${streakCount}日連続!` : "記録なし"}</span>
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
          <div className="text-slate-400 text-[10px]">本日の復習達成率</div>
          <div className="text-base font-bold text-emerald-400 mt-0.5 font-mono">
            {reviewRateLabel}
            {totalReviews > 0 && (
              <span className="text-[10px] text-slate-500 ml-1 font-normal">
                ({completedReviews}/{totalReviews})
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
