import React from "react";
import { Lightbulb, HelpCircle } from "lucide-react";

interface SessionActionDialogProps {
  sessionId: string;
  theme: string;
  onClose: () => void;
  onSelectGuide: () => void;
  onSelectQuiz: () => void;
}

export function SessionActionDialog({
  sessionId,
  theme,
  onClose,
  onSelectGuide,
  onSelectQuiz,
}: SessionActionDialogProps) {
  return (
    <div
      className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-800 rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-slate-800 pb-3">
          <div className="font-mono font-bold text-sm text-white">{sessionId}</div>
          <div className="text-xs text-slate-400 mt-0.5 line-clamp-2">{theme}</div>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              onSelectGuide();
              onClose();
            }}
            className="w-full flex items-center gap-2 bg-transparent hover:bg-amber-950/40 text-amber-300 border border-amber-700/80 px-4 py-2.5 rounded-lg text-xs font-bold transition"
          >
            <Lightbulb className="w-4 h-4 text-amber-400" />
            <span>解説を見る</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectQuiz();
              onClose();
            }}
            className="w-full flex items-center gap-2 bg-transparent hover:bg-blue-950/40 text-blue-300 border border-blue-700/80 px-4 py-2.5 rounded-lg text-xs font-bold transition"
          >
            <HelpCircle className="w-4 h-4 text-blue-400" />
            <span>問題を解く</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full text-center text-slate-400 hover:text-white text-xs pt-1"
        >
          キャンセル
        </button>
      </div>
    </div>
  );
}
