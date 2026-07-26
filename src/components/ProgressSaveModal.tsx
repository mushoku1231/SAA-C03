import React from "react";
import { CheckCircle2, Save } from "lucide-react";

interface ProgressSaveModalProps {
  showProgressSaveModal: boolean;
  setShowProgressSaveModal: (show: boolean) => void;
  activeSessionId: string;
  saveStatusVal: "done" | "△" | "incomplete";
  setSaveStatusVal: (val: "done" | "△" | "incomplete") => void;
  saveConfidence: "◎" | "○" | "△";
  setSaveConfidence: (val: "◎" | "○" | "△") => void;
  saveNotes: string;
  setSaveNotes: (val: string) => void;
  handleSaveProgressSubmit: (e: React.FormEvent) => void;
  savingProgress: boolean;
  uid: string;
}

export function ProgressSaveModal({
  showProgressSaveModal,
  setShowProgressSaveModal,
  activeSessionId,
  saveStatusVal,
  setSaveStatusVal,
  saveConfidence,
  setSaveConfidence,
  saveNotes,
  setSaveNotes,
  handleSaveProgressSubmit,
  savingProgress,
  uid
}: ProgressSaveModalProps) {
  if (!showProgressSaveModal) return null;

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-indigo-500/50 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            <h3 className="text-base font-bold text-white">
              セッション [{activeSessionId}] の進捗保存 (A2 & A3)
            </h3>
          </div>
          <button
            onClick={() => setShowProgressSaveModal(false)}
            className="text-slate-400 hover:text-white text-xs"
          >
            ✕ 閉じる
          </button>
        </div>

        <form onSubmit={handleSaveProgressSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-300 font-bold mb-1">理解・完了ステータス:</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { val: "done", label: "完了 (done)", desc: "15分完遂" },
                { val: "△", label: "△ 復習必要", desc: "理解不十分" },
                { val: "incomplete", label: "未完 (incomplete)", desc: "中断" }
              ].map((item) => (
                <button
                  key={item.val}
                  type="button"
                  onClick={() => setSaveStatusVal(item.val as any)}
                  className={`p-2.5 rounded-xl border text-left transition min-h-[44px] ${
                    saveStatusVal === item.val
                      ? "bg-indigo-600 border-indigo-400 text-white font-bold"
                      : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <div className="text-xs">{item.label}</div>
                  <div className="text-[10px] opacity-80">{item.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-slate-300 font-bold mb-1">直感自信度:</label>
            <div className="grid grid-cols-3 gap-2">
              {(["◎", "○", "△"] as const).map((conf) => (
                <button
                  key={conf}
                  type="button"
                  onClick={() => setSaveConfidence(conf)}
                  className={`py-2 rounded-xl border font-bold text-sm transition min-h-[42px] ${
                    saveConfidence === conf
                      ? "bg-purple-600 border-purple-400 text-white shadow"
                      : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {conf}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-slate-300 font-bold mb-1">白紙想起メモ・感想・気付き:</label>
            <textarea
              value={saveNotes}
              onChange={(e) => setSaveNotes(e.target.value)}
              placeholder="例: S3 One Zone-IAの耐久性(99.999999999%)と可用性(99.5%)の違いを図解想起完了..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-slate-200 outline-none focus:border-indigo-500 h-20 text-xs"
            />
          </div>

          <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-[11px] text-slate-400 flex items-center justify-between font-mono">
            <span>保存先: users/{uid}/progress/{activeSessionId}</span>
            <span className="text-emerald-400">Streak 自動加算</span>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowProgressSaveModal(false)}
              className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold transition min-h-[44px]"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={savingProgress}
              className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold transition flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20 disabled:opacity-50 min-h-[44px]"
            >
              <Save className="w-4 h-4" />
              <span>{savingProgress ? "保存中..." : "進捗を保存"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
