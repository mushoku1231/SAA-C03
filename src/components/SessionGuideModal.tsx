import React from "react";
import { BookOpen, Sparkles, RefreshCw, Zap, Lightbulb, Layers, SlidersHorizontal, AlertTriangle, CheckCircle2, Play, BookmarkCheck, Clock, Trash2, ArrowRight } from "lucide-react";
import { SessionGuide } from "../types";

interface SessionGuideModalProps {
  showGuideModal: boolean;
  setShowGuideModal: (show: boolean) => void;
  guideLoading: boolean;
  activeGuideData: SessionGuide | null;
  activeSessionId: string;
  onSelectSession: (sessionId: string) => void;
  onRegenerateGuide?: (sessionId: string) => void;
  onDeleteGuide?: (guideId: string) => void;
  timerRunning?: boolean;
  secondsLeft?: number;
  onStart7MinTimer?: (sessionId: string) => void;
  // 15分サイクルの学習フェーズ中のみ渡される: 押すとチェックフェーズ(クイズ)へ進む
  onAdvanceToNextPhase?: () => void;
}

export function SessionGuideModal({
  showGuideModal,
  setShowGuideModal,
  guideLoading,
  activeGuideData,
  activeSessionId,
  onSelectSession,
  onRegenerateGuide,
  onDeleteGuide,
  timerRunning,
  secondsLeft,
  onStart7MinTimer,
  onAdvanceToNextPhase,
}: SessionGuideModalProps) {
  if (!showGuideModal) return null;

  const handleRegenerateClick = () => {
    const targetSessionId = activeGuideData?.sessionId || activeSessionId;
    if (!targetSessionId) return;
    const confirmed = window.confirm(
      "解説をAIで再生成しますか？\n（既存のナレッジノート保存内容も上書き更新されます）"
    );
    if (confirmed && onRegenerateGuide) {
      onRegenerateGuide(targetSessionId);
    }
  };

  const targetSid = activeGuideData?.sessionId || activeSessionId || "S001";

  return (
    <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-amber-500/40 rounded-2xl max-w-3xl w-full p-4 sm:p-6 shadow-2xl space-y-5 my-8 max-h-[90vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between border-b border-slate-800 pb-4 gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 sm:p-2.5 bg-amber-500/20 text-amber-400 rounded-xl border border-amber-500/30 shrink-0">
              <BookOpen className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-mono font-bold bg-amber-950 text-amber-300 px-2 py-0.5 rounded border border-amber-800">
                  {targetSid}
                </span>
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded border border-slate-700 flex items-center gap-1 font-mono">
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  AI 直感解説
                </span>
                {activeGuideData && (
                  <span className="text-[10px] bg-indigo-950/80 text-indigo-300 px-2 py-0.5 rounded border border-indigo-700/60 flex items-center gap-1 font-mono">
                    <BookmarkCheck className="w-3 h-3 text-indigo-400" />
                    ナレッジ保存済み
                  </span>
                )}
                {/* Live Timer Countdown Badge in Header */}
                {timerRunning && secondsLeft !== undefined && (
                  <span className="text-xs bg-emerald-950/90 text-emerald-300 border border-emerald-500 px-2.5 py-0.5 rounded-lg flex items-center gap-1 font-mono font-black animate-pulse">
                    <Clock className="w-3.5 h-3.5 text-emerald-400" />
                    <span>7分インプット中: {Math.floor(secondsLeft / 60).toString().padStart(2, "0")}:{(secondsLeft % 60).toString().padStart(2, "0")}</span>
                  </span>
                )}
              </div>
              <h2 className="text-sm sm:text-base font-bold text-white mt-1">
                {activeGuideData?.theme || "AI感覚解説資料を生成中..."}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {activeGuideData && !guideLoading && (
              <>
                <button
                  type="button"
                  onClick={handleRegenerateClick}
                  className="flex items-center gap-1.5 bg-amber-950/80 hover:bg-amber-900 text-amber-300 border border-amber-600/50 px-3 py-1.5 rounded-xl text-xs font-bold transition shadow-sm active:scale-95"
                  title="AI解説を強制再生成（ナレッジノートも更新）"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>AI再生成</span>
                </button>

                {onDeleteGuide && (
                  <button
                    type="button"
                    onClick={() => onDeleteGuide(`GUIDE-${targetSid}`)}
                    className="p-1.5 bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-300 border border-slate-700 hover:border-rose-800 rounded-xl transition"
                    title="この解説資料を削除"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold transition border border-slate-700 shrink-0"
            >
              ✕ 閉じる
            </button>
          </div>
        </div>

        {/* Loading Indicator */}
        {guideLoading ? (
          <div className="py-16 text-center space-y-4">
            <RefreshCw className="w-10 h-10 text-amber-400 animate-spin mx-auto" />
            <p className="text-sm font-bold text-slate-200">
              AI学習アシスタントが視覚構成図解・語呂合わせ・比較表を構築中...
            </p>
            <p className="text-xs text-slate-400">
              概念のイメージ化とSAA本番の罠ポイントを解析しています
            </p>
          </div>
        ) : activeGuideData ? (
          <div className="space-y-5 text-xs text-slate-200">
            {/* 1. 30秒で掴むコア概念 */}
            <div className="bg-indigo-950/60 border border-indigo-500/40 rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-indigo-300 font-bold text-sm">
                <Zap className="w-4 h-4 text-amber-400" />
                <span>⚡ 30秒で掴むコア概念</span>
              </div>
              <p className="text-slate-200 text-xs leading-relaxed font-medium">
                {activeGuideData.summary30Sec}
              </p>
            </div>

            {/* 2. 覚え方のコツ・語呂合わせ・日常例え */}
            <div className="bg-amber-950/50 border border-amber-500/40 rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                <Lightbulb className="w-4 h-4 text-amber-400" />
                <span>💡 覚えるコツ・語呂合わせ & 日常例え</span>
              </div>
              <p className="text-amber-100 text-xs leading-relaxed font-medium whitespace-pre-line bg-slate-950/60 p-3 rounded-lg border border-amber-900/60">
                {activeGuideData.mnemonicTips}
              </p>
            </div>

            {/* 3. 直感アーキテクチャ図解 */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                <Layers className="w-4 h-4 text-emerald-400" />
                <span>🖼️ 感覚的アーキテクチャ図説 & 構成イメージ</span>
              </div>
              <div
                className="rounded-xl overflow-hidden border border-slate-700 shadow-inner"
                dangerouslySetInnerHTML={{ __html: activeGuideData.visualConceptHtml }}
              />
            </div>

            {/* 4. 混同しやすいサービス・選択肢 徹底比較表 */}
            {activeGuideData.comparisonTable && activeGuideData.comparisonTable.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-blue-400 font-bold text-sm">
                  <SlidersHorizontal className="w-4 h-4 text-blue-400" />
                  <span>⚖️ 混同しやすいサービス・構成の徹底比較</span>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-800">
                  <table className="w-full text-left border-collapse min-w-[500px]">
                    <thead>
                      <tr className="bg-slate-950 text-slate-300 font-bold border-b border-slate-800">
                        <th className="p-2.5">比較項目</th>
                        <th className="p-2.5 text-emerald-400">パターン A</th>
                        <th className="p-2.5 text-blue-400">パターン B</th>
                        <th className="p-2.5 text-amber-300">SAA本番の判断基準</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 bg-slate-900/80 text-[11px]">
                      {activeGuideData.comparisonTable.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-800/50">
                          <td className="p-2.5 font-bold text-white bg-slate-950/50">{row.feature}</td>
                          <td className="p-2.5 text-emerald-300">{row.itemA}</td>
                          <td className="p-2.5 text-blue-300">{row.itemB}</td>
                          <td className="p-2.5 font-semibold text-amber-200">{row.judgment}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 5. SAA本番の罠・落とし穴 */}
            <div className="bg-rose-950/60 border border-rose-500/40 rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <span>⚠️ SAA試験で一番ひっかかりやすい罠・落とし穴</span>
              </div>
              <p className="text-rose-100 text-xs leading-relaxed font-medium bg-slate-950/80 p-3 rounded-lg border border-rose-900/60">
                {activeGuideData.trapNote}
              </p>
            </div>

            {/* 6. 直前確認キーポイント */}
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-2">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
                <CheckCircle2 className="w-4 h-4" />
                <span>🎯 試験直前に確認すべきキーワード</span>
              </div>
              <ul className="space-y-1.5 pl-2">
                {activeGuideData.keyCheckpoints.map((kp, idx) => (
                  <li key={idx} className="flex items-center gap-2 text-slate-300 text-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span>{kp}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        {/* Modal Footer */}
        <div className="flex flex-col sm:flex-row justify-between items-center gap-2 border-t border-slate-800 pt-4">
          <div className="flex flex-col sm:flex-row items-center gap-2 w-full sm:w-auto">
            {onAdvanceToNextPhase ? (
              <button
                type="button"
                onClick={onAdvanceToNextPhase}
                className="w-full sm:w-auto flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition shadow-lg min-h-[42px] active:scale-95"
              >
                <ArrowRight className="w-4 h-4" />
                <span>次へ進む（チェックフェーズへ）</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (onStart7MinTimer) {
                      onStart7MinTimer(targetSid);
                    }
                  }}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition shadow-lg min-h-[42px] active:scale-95"
                  title="7分間のインプットタイマーをスタート（解説モーダルを開いたまま学習を継続）"
                >
                  <Clock className="w-4 h-4 text-amber-300 animate-pulse" />
                  <span>⚡ 7分タイマー開始（解説を開いたまま学習）</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onSelectSession(targetSid);
                    setShowGuideModal(false);
                  }}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2.5 rounded-xl text-xs font-bold transition shadow min-h-[42px]"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>タイマーセットして閉じる</span>
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowGuideModal(false)}
            className="w-full sm:w-auto bg-slate-800 hover:bg-slate-700 text-slate-300 px-4 py-2.5 rounded-xl text-xs font-bold transition border border-slate-700 min-h-[42px]"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
