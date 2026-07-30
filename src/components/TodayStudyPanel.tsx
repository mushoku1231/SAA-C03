import React from "react";
import {
  Clock,
  CheckCircle2,
  Play,
  Pause,
  SkipForward,
  Volume2,
  VolumeX,
  Bell,
  BellOff,
  Save,
  Brain,
  BookOpen,
  HelpCircle,
  RefreshCw,
  RotateCw,
  Sparkles,
} from "lucide-react";
import { UserProgress, DailyQueueData, SessionQueueItem, SessionGuide } from "../types";
import { PrepJob, countFinishedTasks } from "../shared/prepJob";
import type { ThrottleSnapshot } from "../shared/rateLimit";

interface TodayStudyPanelProps {
  activeSessionId: string;
  sessionProgressMap: Record<string, UserProgress>;
  timerPhase: "3min_review" | "7min_study" | "5min_check";
  switchPhase: (phase: "3min_review" | "7min_study" | "5min_check") => void;
  secondsLeft: number;
  timerRunning: boolean;
  setTimerRunning: (running: boolean) => void;
  handlePhaseAutoSwitch: () => void;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  notificationPermission: string;
  requestNotificationPermission: () => void;
  setShowProgressSaveModal: (show: boolean) => void;

  // フェーズ2(学習)/フェーズ3(チェック)の自動表示ステータス・手動再表示用
  guideLoading: boolean;
  showGuideModal: boolean;
  handleFetchSessionGuide: (sessionId: string, theme?: string, domain?: string, tag?: string) => void;
  loadingQuiz: boolean;
  showQuizModal: boolean;
  handleOpenProblemForSession: (sessionId: string) => void;

  // フェーズ1(復習)自動化
  reviewTargetItem: SessionQueueItem | null;
  reviewGuideData: SessionGuide | null;
  reviewGuideLoading: boolean;
  reviewWordsRevealed: boolean;
  onConfirmReviewRecall: () => void;
  onAdvanceFromReview: () => void;
  onStartStudyDirectly: () => void;
  allTodayDone: boolean;

  // 今日のキュー
  dailyQueueData: DailyQueueData | null;
  targetPace: "standard" | "light" | "heavy";
  setTargetPace: (pace: "standard" | "light" | "heavy") => void;
  fetchDailyQueue: (pace: "standard" | "light" | "heavy", forceRegenerate?: boolean) => void;
  loadingQueue: boolean;
  handleSelectSession: (sessionId: string) => void;

  // 今日の分の一括事前生成（サーバー側バックグラウンドジョブ）
  prepJob: PrepJob | null;
  prepBudget: ThrottleSnapshot | null;
  prepStarting: boolean;
  onStartPrepareDaily: () => void;
  onCancelPrepareDaily: () => void;
}

export function TodayStudyPanel({
  activeSessionId,
  sessionProgressMap,
  timerPhase,
  switchPhase,
  secondsLeft,
  timerRunning,
  setTimerRunning,
  handlePhaseAutoSwitch,
  soundEnabled,
  setSoundEnabled,
  notificationPermission,
  requestNotificationPermission,
  setShowProgressSaveModal,
  guideLoading,
  showGuideModal,
  handleFetchSessionGuide,
  loadingQuiz,
  showQuizModal,
  handleOpenProblemForSession,
  reviewTargetItem,
  reviewGuideData,
  reviewGuideLoading,
  reviewWordsRevealed,
  onConfirmReviewRecall,
  onAdvanceFromReview,
  onStartStudyDirectly,
  allTodayDone,
  dailyQueueData,
  targetPace,
  setTargetPace,
  fetchDailyQueue,
  loadingQueue,
  handleSelectSession,
  prepJob,
  prepBudget,
  prepStarting,
  onStartPrepareDaily,
  onCancelPrepareDaily,
}: TodayStudyPanelProps) {
  const prepRunning = prepJob?.status === "running";
  const prepFinished = prepJob ? countFinishedTasks(prepJob) : 0;
  const prepTotal = prepJob?.tasks.length ?? 0;
  const prepCurrent = prepJob?.tasks.find((t) => t.status === "running") ?? null;
  const prepFailed = prepJob?.tasks.filter((t) => t.status === "failed").length ?? 0;

  return (
    <div className="bg-gradient-to-r from-slate-900 via-indigo-950/60 to-slate-900 border-2 border-indigo-500/40 rounded-2xl p-3.5 sm:p-4 shadow-xl shadow-indigo-950/30 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-indigo-900/40">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600/30 border border-indigo-500/50 p-2 rounded-xl text-indigo-300 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5 text-indigo-400" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                今日の学習
              </span>
              <span className="bg-indigo-500/20 text-indigo-300 text-[10px] font-mono px-2 py-0.5 rounded-full border border-indigo-500/30 font-semibold">
                セッション {activeSessionId}
              </span>
            </div>
            <div className="text-xs text-slate-300 mt-0.5 flex items-center gap-2">
              <span>進捗:</span>
              {sessionProgressMap[activeSessionId] ? (
                <span className="bg-emerald-900/60 text-emerald-300 text-[11px] font-bold px-2 py-0.5 rounded border border-emerald-500/40 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  {sessionProgressMap[activeSessionId].status} (自信度: {sessionProgressMap[activeSessionId].confidence})
                </span>
              ) : (
                <span className="bg-slate-800 text-slate-400 text-[11px] px-2 py-0.5 rounded border border-slate-700">
                  未保存 / 新規
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Timer Phase Bar */}
      {allTodayDone ? (
        <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-xl p-4 text-center space-y-1">
          <p className="text-sm font-bold text-emerald-300">🎉 本日の復習・学習はすべて完了しました</p>
          <p className="text-[11px] text-slate-400">お疲れさまでした。明日の分は日付が変わると自動で選出されます。</p>
        </div>
      ) : (
      <>
      <div className={`grid grid-cols-1 gap-2.5 ${reviewTargetItem ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
        {reviewTargetItem && (
        <button
          onClick={() => switchPhase("3min_review")}
          className={`text-left p-3 rounded-xl border transition relative overflow-hidden min-h-[52px] ${
            timerPhase === "3min_review"
              ? "bg-indigo-900/40 border-indigo-500 shadow-md"
              : "bg-slate-800/40 border-slate-800 opacity-70 hover:opacity-100"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold">
            <span className={timerPhase === "3min_review" ? "text-indigo-300" : "text-slate-400"}>
              1. 3分 復習 (白紙想起)
            </span>
            <span className="font-mono text-[11px] bg-slate-900 px-2 py-0.5 rounded text-slate-300">180s</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            前回概念の図・用語を見ずに白紙想起。
          </p>
        </button>
        )}

        <button
          onClick={() => switchPhase("7min_study")}
          className={`text-left p-3 rounded-xl border transition relative overflow-hidden min-h-[52px] ${
            timerPhase === "7min_study"
              ? "bg-blue-900/40 border-blue-500 shadow-md"
              : "bg-slate-800/40 border-slate-800 opacity-70 hover:opacity-100"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold">
            <span className={timerPhase === "7min_study" ? "text-blue-300" : "text-slate-400"}>
              2. 7分 学習 (1概念1図)
            </span>
            <span className="font-mono text-[11px] bg-slate-900 px-2 py-0.5 rounded text-slate-300">420s</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            AI解説が自動で開きます。読み終えたら閉じてください。
          </p>
        </button>

        <button
          onClick={() => switchPhase("5min_check")}
          className={`text-left p-3 rounded-xl border transition relative overflow-hidden min-h-[52px] ${
            timerPhase === "5min_check"
              ? "bg-amber-900/40 border-amber-500 shadow-md"
              : "bg-slate-800/40 border-slate-800 opacity-70 hover:opacity-100"
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold">
            <span className={timerPhase === "5min_check" ? "text-amber-300" : "text-slate-400"}>
              3. 5分 チェック (3Q即答)
            </span>
            <span className="font-mono text-[11px] bg-slate-900 px-2 py-0.5 rounded text-slate-300">300s</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            3問クイズが自動で開きます。採点まで進めてください。
          </p>
        </button>
      </div>

      {/* Active Phase Content: フェーズごとに切り替わる自動化コンテンツエリア */}
      {timerPhase === "3min_review" && !allTodayDone && (
        <div className="bg-slate-950/80 rounded-xl border border-slate-800 p-3.5 space-y-3">
          {!dailyQueueData ? (
            <p className="text-xs text-slate-400">今日のキューを読み込み中...</p>
          ) : !reviewTargetItem ? (
            <>
              <p className="text-xs text-slate-400">本日の復習項目はありません。学習フェーズへ進みましょう。</p>
              <button
                type="button"
                onClick={onStartStudyDirectly}
                className="w-full sm:w-auto flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg font-bold text-xs transition shadow-md shadow-indigo-900/40"
              >
                <span>学習へ進む</span>
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 flex-wrap text-xs">
                <span className="bg-emerald-600 text-white font-bold font-mono px-2 py-0.5 rounded">復習対象</span>
                <span className="font-mono font-bold text-white bg-slate-800 px-2 py-0.5 rounded border border-slate-700">
                  {reviewTargetItem.sessionId}
                </span>
                <span className="text-slate-300">{reviewTargetItem.theme}</span>
              </div>

              {!reviewWordsRevealed ? (
                <button
                  type="button"
                  onClick={onConfirmReviewRecall}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 bg-transparent hover:bg-emerald-950/40 text-emerald-300 border border-emerald-600/60 px-4 py-2 rounded-lg font-bold text-xs transition"
                >
                  <Brain className="w-4 h-4" />
                  <span>想起した内容を確認する</span>
                </button>
              ) : (
                <div className="space-y-3">
                  {reviewGuideLoading ? (
                    <p className="text-xs text-slate-400 flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      キーワードを準備中...
                    </p>
                  ) : reviewGuideData ? (
                    <ul className="space-y-1.5 pl-1">
                      {reviewGuideData.keyCheckpoints.map((kp, idx) => (
                        <li key={idx} className="flex items-center gap-2 text-xs text-slate-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                          <span>{kp}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-400">キーワードを取得できませんでした。</p>
                  )}

                  <button
                    type="button"
                    onClick={onAdvanceFromReview}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg font-bold text-xs transition shadow-md shadow-indigo-900/40"
                  >
                    <span>学習へ進む</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {timerPhase === "7min_study" && (
        <div className="bg-slate-950/80 rounded-xl border border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-300 flex items-center gap-2">
            {guideLoading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
                AI解説を準備中...
              </>
            ) : (
              <>
                <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                AI解説を表示中（閉じると次のフェーズへ進みます）
              </>
            )}
          </span>
          {!showGuideModal && !guideLoading && (
            <button
              type="button"
              onClick={() => handleFetchSessionGuide(activeSessionId)}
              className="flex items-center gap-1.5 bg-transparent hover:bg-amber-950/40 text-amber-300 border border-amber-700/80 px-2.5 py-1.5 rounded-lg font-bold transition"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>再表示</span>
            </button>
          )}
        </div>
      )}

      {timerPhase === "5min_check" && (
        <div className="bg-slate-950/80 rounded-xl border border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-300 flex items-center gap-2">
            {loadingQuiz ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-400" />
                3問クイズを準備中...
              </>
            ) : (
              <>
                <HelpCircle className="w-3.5 h-3.5 text-blue-400" />
                3問クイズを表示中（採点して閉じると完了します）
              </>
            )}
          </span>
          {!showQuizModal && !loadingQuiz && (
            <button
              type="button"
              onClick={() => handleOpenProblemForSession(activeSessionId)}
              className="flex items-center gap-1.5 bg-transparent hover:bg-blue-950/40 text-blue-300 border border-blue-700/80 px-2.5 py-1.5 rounded-lg font-bold transition"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>再表示</span>
            </button>
          )}
        </div>
      )}

      {/* Timer Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-950/80 p-3 rounded-xl border border-slate-800">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="font-mono text-2xl sm:text-3xl font-black text-white tracking-widest bg-slate-900 px-3 py-1 rounded-lg border border-slate-700/80 shadow-inner">
            {Math.floor(secondsLeft / 60).toString().padStart(2, "0")}:{(secondsLeft % 60).toString().padStart(2, "0")}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {!timerRunning ? (
              <button
                onClick={() => setTimerRunning(true)}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 rounded-lg font-bold text-xs transition shadow-md shadow-emerald-900/40 min-h-[38px]"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>スタート</span>
              </button>
            ) : (
              <button
                onClick={() => setTimerRunning(false)}
                className="flex items-center gap-1.5 bg-amber-600 hover:bg-amber-500 text-white px-3.5 py-2 rounded-lg font-bold text-xs transition shadow-md shadow-amber-900/40 min-h-[38px]"
              >
                <Pause className="w-4 h-4 fill-current" />
                <span>一時停止</span>
              </button>
            )}

            <button
              onClick={handlePhaseAutoSwitch}
              className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 px-3 py-2 rounded-lg font-medium text-xs transition min-h-[38px]"
              title="次のフェーズへスキップ"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>スキップ</span>
            </button>

            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              className={`p-2 rounded-lg border text-xs font-bold transition flex items-center gap-1 min-h-[38px] ${
                soundEnabled
                  ? "bg-slate-800 border-indigo-500 text-indigo-300"
                  : "bg-slate-900 border-slate-800 text-slate-500"
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-indigo-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
              <span className="hidden sm:inline">{soundEnabled ? "音ON" : "音OFF"}</span>
            </button>

            <button
              onClick={requestNotificationPermission}
              className={`p-2 rounded-lg border text-xs font-bold transition flex items-center gap-1 min-h-[38px] ${
                notificationPermission === "granted"
                  ? "bg-slate-800 border-emerald-500 text-emerald-300"
                  : "bg-amber-950/80 border-amber-700 text-amber-300"
              }`}
            >
              {notificationPermission === "granted" ? (
                <Bell className="w-4 h-4 text-emerald-400" />
              ) : (
                <BellOff className="w-4 h-4 text-amber-400" />
              )}
              <span className="hidden sm:inline">
                {notificationPermission === "granted" ? "通知ON" : "通知許可"}
              </span>
            </button>
          </div>
        </div>

        <button
          onClick={() => setShowProgressSaveModal(true)}
          className="w-full sm:w-auto flex items-center justify-center gap-2 bg-transparent hover:bg-indigo-950/40 text-indigo-300 border border-indigo-600/60 px-4 py-2 rounded-lg font-bold text-xs transition min-h-[38px]"
        >
          <Save className="w-4 h-4" />
          <span>進捗を保存</span>
        </button>
      </div>
      </>
      )}

      {/* 今日のキュー: 新規セッションの選択 & 進捗の見える化 */}
      <div className="pt-1">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800 pb-3 mb-3 gap-3">
          <div className="flex items-center gap-2.5">
            <div className="bg-emerald-600/20 text-emerald-400 p-2 rounded-xl border border-emerald-500/30 shrink-0">
              <RotateCw className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">今日のキュー</h3>
              <p className="text-[11px] text-slate-400">
                本日の新規枠 {dailyQueueData?.planInfo?.completedNewCount ?? 0}/{dailyQueueData?.planInfo?.totalNewCount ?? (targetPace === "standard" ? 3 : targetPace === "light" ? 1 : 5)} 完了 ・
                復習枠 {dailyQueueData?.planInfo?.completedReviewCount ?? 0}/{dailyQueueData?.planInfo?.totalReviewCount ?? (targetPace === "standard" ? 3 : targetPace === "light" ? 2 : 4)} 完了
              </p>
            </div>
          </div>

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

        {/* 今日の分の解説・問題をまとめて事前生成（サーバー側で走るのでタブを閉じても続く） */}
        <div className="mb-3 bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-fuchsia-400 shrink-0" />
                <span className="text-xs font-bold text-white">今日の解説・問題をまとめて作成</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                本日のキュー分のAI解説と3問クイズを先に作ります。作成済みの分は作り直しません。
                タブを閉じてもサーバー側で続きます。
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
              {prepRunning ? (
                <button
                  type="button"
                  onClick={onCancelPrepareDaily}
                  className="flex items-center gap-1.5 bg-transparent hover:bg-amber-950/40 text-amber-300 border border-amber-700/80 px-3 py-2 rounded-lg font-bold text-xs transition min-h-[38px]"
                  title="実行中の一括生成を中断する（生成済みの分は残ります）"
                >
                  <span>中断</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStartPrepareDaily}
                  disabled={prepStarting}
                  className="flex items-center gap-1.5 bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-60 disabled:cursor-not-allowed text-white px-3.5 py-2 rounded-lg font-bold text-xs transition shadow-md shadow-fuchsia-900/40 min-h-[38px] touch-manipulation active:scale-95"
                >
                  {prepStarting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>{prepStarting ? "開始中..." : "まとめて作成"}</span>
                </button>
              )}
            </div>
          </div>

          {prepJob && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span
                  className={
                    prepJob.status === "completed"
                      ? "text-emerald-300 font-bold"
                      : prepJob.status === "running"
                      ? "text-fuchsia-300 font-bold"
                      : "text-amber-300 font-bold"
                  }
                >
                  {prepJob.status === "running"
                    ? "生成中"
                    : prepJob.status === "completed"
                    ? "完了"
                    : prepJob.status === "canceled"
                    ? "中断"
                    : "停止"}
                </span>
                <span className="text-slate-400">
                  {prepFinished}/{prepTotal} 件
                </span>
              </div>

              <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    prepJob.status === "completed"
                      ? "bg-emerald-500"
                      : prepJob.status === "running"
                      ? "bg-fuchsia-500"
                      : "bg-amber-500"
                  }`}
                  style={{ width: `${prepTotal > 0 ? Math.round((prepFinished / prepTotal) * 100) : 0}%` }}
                />
              </div>

              {prepRunning && prepCurrent && (
                <p className="text-[11px] text-slate-400 truncate flex items-center gap-1.5">
                  <RefreshCw className="w-3 h-3 animate-spin text-fuchsia-400 shrink-0" />
                  <span className="font-mono text-slate-300">{prepCurrent.sessionId}</span>
                  <span>の{prepCurrent.kind === "guide" ? "解説" : "3問クイズ"}を生成中...</span>
                </p>
              )}

              {prepJob.message && (
                <p
                  className={`text-[11px] ${
                    prepJob.status === "completed" ? "text-emerald-300" : "text-amber-300"
                  }`}
                >
                  {prepJob.message}
                </p>
              )}

              {/* 失敗した項目は隠さずそのまま出す（学習時にどこが未生成かが分かる） */}
              {!prepRunning && prepFailed > 0 && (
                <ul className="space-y-0.5 pt-0.5">
                  {prepJob.tasks
                    .filter((t) => t.status === "failed")
                    .map((t, idx) => (
                      <li key={idx} className="text-[10px] text-rose-300/90 truncate">
                        <span className="font-mono">{t.sessionId}</span>{" "}
                        {t.kind === "guide" ? "解説" : "3問クイズ"}: {t.detail || "生成に失敗しました"}
                      </li>
                    ))}
                </ul>
              )}
            </div>
          )}

          {prepBudget && (
            <p className="text-[10px] text-slate-500 font-mono">
              AI利用枠: 残り {prepBudget.remaining}/{prepBudget.dailyLimit} 件
              {prepRunning && prepJob ? ` ・ このジョブの見込み最大 ${prepJob.estimatedRequests} 件` : ""}
              {" ・ "}
              {new Date(prepBudget.resetAtMs).toLocaleString("ja-JP", {
                month: "numeric",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
              にリセット
            </p>
          )}
        </div>

        <div className="space-y-2.5">
          {dailyQueueData?.queue.map((item, idx) => {
            const isCompleted = item.isDone || item.status === "done";
            const isReviewTarget = reviewTargetItem?.sessionId === item.sessionId && item.type === "review";
            return (
              <div
                key={idx}
                className={`p-3 sm:p-3.5 rounded-xl border transition flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  isCompleted
                    ? "bg-slate-950/70 border-emerald-500/30 opacity-80 hover:opacity-100"
                    : isReviewTarget
                    ? "bg-gradient-to-r from-emerald-950/50 via-slate-900 to-slate-900 border-emerald-400/70 ring-1 ring-emerald-400/30"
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
                    ) : isReviewTarget ? (
                      <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-md font-bold">
                        復習フェーズ対象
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

                {item.type === "new" && (
                  <div className="flex items-center gap-1.5 shrink-0 pt-1 sm:pt-0 border-t sm:border-0 border-slate-800/60 justify-end">
                    <button
                      type="button"
                      onClick={() => handleSelectSession(item.sessionId)}
                      className={`flex-1 sm:flex-none flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition shadow-md touch-manipulation min-h-[36px] active:scale-95 ${
                        isCompleted
                          ? "bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700"
                          : "bg-indigo-600 hover:bg-indigo-500 text-white"
                      }`}
                      title="学習対象セッションにセット"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{isCompleted ? "再学習" : "選択"}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
