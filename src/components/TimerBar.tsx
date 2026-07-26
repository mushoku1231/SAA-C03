import React from "react";
import { Clock, CheckCircle2, Lightbulb, HelpCircle, Play, Pause, SkipForward, Volume2, VolumeX, Bell, BellOff, Save } from "lucide-react";
import { UserProgress } from "../types";
import { ALL_250_SESSIONS } from "../data/curriculumData";

interface TimerBarProps {
  activeSessionId: string;
  sessionProgressMap: Record<string, UserProgress>;
  handleSelectSession: (sessionId: string) => void;
  handleFetchSessionGuide: (sessionId: string, theme: string, domain: string, tag: string) => void;
  handleOpenProblemForSession?: (sessionId: string) => void;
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
  uid: string;
}

export function TimerBar({
  activeSessionId,
  sessionProgressMap,
  handleSelectSession,
  handleFetchSessionGuide,
  handleOpenProblemForSession,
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
  uid
}: TimerBarProps) {
  return (
    <div className="bg-gradient-to-r from-slate-900 via-indigo-950/60 to-slate-900 border-2 border-indigo-500/40 rounded-2xl p-3.5 sm:p-4 shadow-xl shadow-indigo-950/30">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-indigo-900/40">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600/30 border border-indigo-500/50 p-2 rounded-xl text-indigo-300 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5 animate-pulse text-indigo-400" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                15分高速学習サイクルタイマー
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

        {/* Quick Session Selector */}
        <div className="flex flex-wrap items-center gap-2 text-xs w-full sm:w-auto justify-between sm:justify-start">
          <span className="text-slate-400 font-medium">対象:</span>
          <select
            value={activeSessionId}
            onChange={(e) => handleSelectSession(e.target.value)}
            className="bg-slate-800 text-white border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-xs focus:ring-2 focus:ring-indigo-500 outline-none min-h-[36px]"
          >
            {["S001", "S004", "S009", "S022", "S040", "S080", "S130", "S180", "S230", "S250"].map((s) => (
              <option key={s} value={s}>
                {s} {sessionProgressMap[s] ? `(完了: ${sessionProgressMap[s].confidence})` : ""}
              </option>
            ))}
          </select>

          <button
            onClick={() => {
              const sObj = ALL_250_SESSIONS.find((s) => s.id === activeSessionId);
              handleFetchSessionGuide(
                activeSessionId,
                sObj ? sObj.theme : `セッション ${activeSessionId}`,
                sObj ? sObj.domain : "D1",
                sObj ? sObj.tag : "T01"
              );
            }}
            className="flex items-center gap-1.5 bg-amber-950/90 hover:bg-amber-900 text-amber-300 border border-amber-700/80 px-2.5 py-1.5 rounded-lg text-xs font-bold transition shadow-sm min-h-[36px]"
          >
            <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
            <span>💡 AI直感解説資料</span>
          </button>

          <button
            onClick={() => {
              if (handleOpenProblemForSession) {
                handleOpenProblemForSession(activeSessionId);
              }
            }}
            className="flex items-center gap-1.5 bg-blue-950/90 hover:bg-blue-900 text-blue-300 border border-blue-700/80 px-2.5 py-1.5 rounded-lg text-xs font-bold transition shadow-sm min-h-[36px]"
          >
            <HelpCircle className="w-3.5 h-3.5 text-blue-400" />
            <span>📝 AI問題演習 (3問)</span>
          </button>
        </div>
      </div>

      {/* Timer Phase Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 my-3">
        {/* Phase 1: 3min Review */}
        <button
          onClick={() => switchPhase("3min_review")}
          className={`text-left p-3 rounded-xl border transition relative overflow-hidden min-h-[52px] ${
            timerPhase === "3min_review"
              ? "bg-indigo-900/40 border-indigo-500 shadow-md ring-2 ring-indigo-400/40"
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
          {timerPhase === "3min_review" && (
            <div className="mt-2 h-1 bg-indigo-500 rounded-full animate-pulse" />
          )}
        </button>

        {/* Phase 2: 7min Study */}
        <button
          onClick={() => switchPhase("7min_study")}
          className={`text-left p-3 rounded-xl border transition relative overflow-hidden min-h-[52px] ${
            timerPhase === "7min_study"
              ? "bg-blue-900/40 border-blue-500 shadow-md ring-2 ring-blue-400/40"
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
            公式解説1ページを読み、自分図を作成。
          </p>
          {timerPhase === "7min_study" && (
            <div className="mt-2 h-1 bg-blue-500 rounded-full animate-pulse" />
          )}
        </button>

        {/* Phase 3: 5min Check */}
        <button
          onClick={() => switchPhase("5min_check")}
          className={`text-left p-3 rounded-xl border transition relative overflow-hidden min-h-[52px] ${
            timerPhase === "5min_check"
              ? "bg-amber-900/40 border-amber-500 shadow-md ring-2 ring-amber-400/40"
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
            想定3問を即答。理解度を自己評価。
          </p>
          {timerPhase === "5min_check" && (
            <div className="mt-2 h-1 bg-amber-500 rounded-full animate-pulse" />
          )}
        </button>
      </div>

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
                  : "bg-amber-950/80 border-amber-700 text-amber-300 animate-pulse"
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
          className="w-full sm:w-auto flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg font-bold text-xs transition shadow-md shadow-indigo-900/40 min-h-[38px]"
        >
          <Save className="w-4 h-4" />
          <span>進捗を保存</span>
        </button>
      </div>
    </div>
  );
}
