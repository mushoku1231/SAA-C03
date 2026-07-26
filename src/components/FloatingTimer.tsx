import React from "react";
import { Clock, Play, Pause, SkipForward, Maximize2, Minimize2, Volume2, VolumeX } from "lucide-react";

interface FloatingTimerProps {
  secondsLeft: number;
  timerRunning: boolean;
  timerPhase: "3min_review" | "7min_study" | "5min_check";
  activeSessionId: string;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  floatingTimerMinimized: boolean;
  setFloatingTimerMinimized: (minimized: boolean) => void;
  setTimerRunning: (running: boolean) => void;
  handlePhaseAutoSwitch: () => void;
}

export function FloatingTimer({
  secondsLeft,
  timerRunning,
  timerPhase,
  activeSessionId,
  soundEnabled,
  setSoundEnabled,
  floatingTimerMinimized,
  setFloatingTimerMinimized,
  setTimerRunning,
  handlePhaseAutoSwitch
}: FloatingTimerProps) {
  const phaseLabel =
    timerPhase === "3min_review"
      ? "復習3分"
      : timerPhase === "7min_study"
      ? "インプット7分"
      : "演習5分";

  return (
    <div className="fixed bottom-20 md:bottom-4 right-4 z-[60]">
      {floatingTimerMinimized ? (
        <button
          onClick={() => setFloatingTimerMinimized(false)}
          className="bg-indigo-600 hover:bg-indigo-500 text-white p-3 rounded-full shadow-2xl border-2 border-indigo-400 flex items-center gap-2 text-xs font-bold transition hover:scale-105"
          title="タイマーを展開"
        >
          <Clock className="w-5 h-5 animate-pulse text-amber-300" />
          <span className="font-mono font-black text-sm">
            {Math.floor(secondsLeft / 60).toString().padStart(2, "0")}:{(secondsLeft % 60).toString().padStart(2, "0")}
          </span>
          <Maximize2 className="w-3.5 h-3.5 opacity-80" />
        </button>
      ) : (
        <div className="bg-slate-900/95 backdrop-blur-md border border-indigo-500/60 rounded-2xl p-3.5 shadow-2xl text-slate-100 space-y-2.5 max-w-xs w-72 transition-all">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="flex items-center gap-2">
              <div className={`w-2.5 h-2.5 rounded-full ${timerRunning ? "bg-emerald-400 animate-ping" : "bg-amber-400"}`} />
              <span className="font-bold text-xs text-white flex items-center gap-1">
                <span>{activeSessionId}</span>
                <span className="text-[10px] text-indigo-300 font-mono">
                  ({phaseLabel})
                </span>
              </span>
            </div>

            <div className="flex items-center gap-1 text-slate-400">
              <button
                onClick={() => setSoundEnabled(!soundEnabled)}
                className={`p-1 rounded hover:text-white ${soundEnabled ? "text-indigo-400" : "text-slate-600"}`}
                title={soundEnabled ? "通知音: ON" : "通知音: OFF"}
              >
                {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
              <button
                onClick={() => setFloatingTimerMinimized(true)}
                className="p-1 rounded hover:text-white"
                title="タイマーを最小化"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div className="font-mono text-2xl font-black tracking-widest text-white bg-slate-950 px-3 py-1 rounded-lg border border-slate-800">
              {Math.floor(secondsLeft / 60).toString().padStart(2, "0")}:{(secondsLeft % 60).toString().padStart(2, "0")}
            </div>

            <div className="flex items-center gap-1.5">
              {!timerRunning ? (
                <button
                  onClick={() => setTimerRunning(true)}
                  className="p-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition"
                  title="スタート"
                >
                  <Play className="w-4 h-4 fill-current" />
                </button>
              ) : (
                <button
                  onClick={() => setTimerRunning(false)}
                  className="p-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-bold transition"
                  title="一時停止"
                >
                  <Pause className="w-4 h-4 fill-current" />
                </button>
              )}

              <button
                onClick={handlePhaseAutoSwitch}
                className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium transition border border-slate-700"
                title="次のフェーズへスキップ"
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
