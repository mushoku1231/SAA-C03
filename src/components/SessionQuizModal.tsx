import React, { useState, useEffect } from "react";
import { HelpCircle, Sparkles, CheckCircle2, RefreshCw, RotateCw, X, ExternalLink, BookOpen, Trash2 } from "lucide-react";
import { KnowledgeItem } from "../types";

interface SessionQuizModalProps {
  showQuizModal: boolean;
  setShowQuizModal: (show: boolean) => void;
  activeSessionId: string;
  activeSessionTheme: string;
  activeSessionDomain: string;
  activeSessionTag: string;
  quizQuestions: KnowledgeItem[];
  loadingQuiz: boolean;
  createdNew: boolean;
  handleFetchSessionQuiz: (sessionId: string, theme?: string, domain?: string, tag?: string, forceRegenerate?: boolean) => void;
  handleFetchSessionGuide: (sessionId: string, theme: string, domain: string, tag: string) => void;
  handleOpenKnowledgeExplorer: (sessionId: string) => void;
  handleDeleteSessionQuiz?: (sessionId: string) => Promise<void>;
  onSubmitQuizResult?: (sessionId: string, scorePct: number, answersMap: Record<string, number>, questions: KnowledgeItem[]) => Promise<void>;
  // 15分サイクルのチェックフェーズ中のみ渡される: 押すと進捗保存(サイクル完了)へ進む
  onAdvanceToNextPhase?: () => void;
}

export function SessionQuizModal({
  showQuizModal,
  setShowQuizModal,
  activeSessionId,
  activeSessionTheme,
  activeSessionDomain,
  activeSessionTag,
  quizQuestions,
  loadingQuiz,
  createdNew,
  handleFetchSessionQuiz,
  handleFetchSessionGuide,
  handleOpenKnowledgeExplorer,
  handleDeleteSessionQuiz,
  onSubmitQuizResult,
  onAdvanceToNextPhase,
}: SessionQuizModalProps) {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState<boolean>(false);
  const [score, setScore] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // モーダルの開閉、対象セッションの切り替え、問題データの更新時に解答・採点状態をリセット
  useEffect(() => {
    if (showQuizModal) {
      setAnswers({});
      setSubmitted(false);
      setScore(null);
    }
  }, [showQuizModal, activeSessionId, quizQuestions]);

  if (!showQuizModal) return null;

  const handleSelectChoice = (questionId: string, choiceIdx: number) => {
    if (submitted) return;
    setAnswers((prev) => ({ ...prev, [questionId]: choiceIdx }));
  };

  const handleSubmitScore = async () => {
    if (quizQuestions.length === 0) return;
    let correctCount = 0;
    quizQuestions.forEach((q) => {
      if (answers[q.id] === q.correctAnswer) {
        correctCount++;
      }
    });
    const scorePct = Math.round((correctCount / quizQuestions.length) * 100);
    setScore(scorePct);
    setSubmitted(true);

    if (onSubmitQuizResult) {
      await onSubmitQuizResult(activeSessionId, scorePct, answers, quizQuestions);
    }
  };

  const handleResetQuiz = (forceRegen = false) => {
    setAnswers({});
    setSubmitted(false);
    setScore(null);
    if (forceRegen) {
      handleFetchSessionQuiz(activeSessionId, activeSessionTheme, activeSessionDomain, activeSessionTag, true);
    }
  };

  const onClickDelete = async () => {
    if (!handleDeleteSessionQuiz) return;
    if (window.confirm(`セッション ${activeSessionId} の作成済み問題(3問)をクリア・削除しますか？`)) {
      setDeleting(true);
      await handleDeleteSessionQuiz(activeSessionId);
      setDeleting(false);
      setShowQuizModal(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-md z-[70] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-blue-500/50 rounded-2xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl space-y-4 my-8">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 gap-2">
          <div className="flex items-center gap-2.5">
            <div className="bg-blue-600/20 border border-blue-500/40 p-2 rounded-xl text-blue-400 shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-xs font-bold bg-blue-950 text-blue-300 px-2 py-0.5 rounded border border-blue-800">
                  {activeSessionId}
                </span>
                <span className="text-[10px] font-semibold bg-slate-800 text-slate-300 px-2 py-0.5 rounded border border-slate-700">
                  {activeSessionDomain} / {activeSessionTag}
                </span>
              </div>
              <h3 className="text-sm sm:text-base font-bold text-white mt-1 line-clamp-1">
                {activeSessionTheme}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowQuizModal(false)}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-lg transition"
            title="閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Loading View */}
        {loadingQuiz ? (
          <div className="py-12 text-center space-y-3">
            <RefreshCw className="w-8 h-8 text-blue-400 animate-spin mx-auto" />
            <p className="text-sm font-bold text-slate-200">
              AI (OpenRouter / Gemini) が問題(3問)を自動生成中...
            </p>
            <p className="text-xs text-slate-400">
              セッション「{activeSessionId}」のSAA-C03本番傾向問題をAIで作成しています
            </p>
          </div>
        ) : quizQuestions.length > 0 ? (
          <div className="space-y-5">
            {/* Badge & Info Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-950 border border-slate-800 p-2.5 rounded-xl">
              <div className="flex items-center gap-1.5 text-blue-300 font-medium">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  {createdNew ? "✨ 新規AI生成問題 (3問)" : "💾 登録済み問題 (3問)"}
                </span>
              </div>

              {submitted && score !== null ? (
                <div className={`font-mono font-black text-xs px-3 py-1 rounded-lg ${
                  score >= 65 ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"
                }`}>
                  正解率: {score}% ({score >= 65 ? "合格ライン達成!" : "要復習"})
                </div>
              ) : (
                <span className="text-[11px] text-slate-400">
                  選択肢を選んで「採点する」をクリック
                </span>
              )}
            </div>

            {/* Questions List */}
            <div className="space-y-4 max-h-[55vh] overflow-y-auto pr-1">
              {quizQuestions.map((q, qIdx) => {
                const selectedChoice = answers[q.id];
                return (
                  <div key={q.id || qIdx} className="bg-slate-950 p-3.5 sm:p-4 rounded-xl border border-slate-800 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-xs text-slate-100 leading-relaxed">
                        問{qIdx + 1}. {q.question}
                      </div>
                    </div>

                    {/* Choices */}
                    <div className="space-y-2">
                      {q.choices.map((choiceText, cIdx) => {
                        const isSelected = selectedChoice === cIdx;
                        const isCorrect = q.correctAnswer === cIdx;

                        let style = "bg-slate-900 border-slate-800 hover:border-slate-700 text-slate-300";
                        if (isSelected) {
                          style = "bg-blue-950 border-blue-500 text-white font-bold ring-1 ring-blue-500/50";
                        }
                        if (submitted) {
                          if (isCorrect) {
                            style = "bg-emerald-950/90 border-emerald-500 text-emerald-200 font-bold";
                          } else if (isSelected && !isCorrect) {
                            style = "bg-rose-950/90 border-rose-500 text-rose-200";
                          }
                        }

                        return (
                          <button
                            key={cIdx}
                            type="button"
                            disabled={submitted}
                            onClick={() => handleSelectChoice(q.id, cIdx)}
                            className={`w-full text-left p-2.5 rounded-lg border text-xs transition flex items-start gap-2.5 ${style}`}
                          >
                            <span className="font-mono text-[11px] opacity-70 shrink-0">
                              [{String.fromCharCode(65 + cIdx)}]
                            </span>
                            <span className="flex-1">{choiceText}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Explanation when submitted */}
                    {submitted && (
                      <div className="mt-3 p-3 bg-slate-900 rounded-lg border border-slate-800 space-y-2 text-xs animate-fadeIn">
                        <div className="text-emerald-400 font-bold flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>正解: 選択肢 [{String.fromCharCode(65 + q.correctAnswer)}]</span>
                        </div>
                        <div className="text-slate-300 leading-relaxed">{q.explanation}</div>
                        {q.trapNote && (
                          <div className="bg-amber-950/50 border border-amber-800/80 p-2.5 rounded text-amber-300 text-[11px] leading-relaxed">
                            💡 SAA Trap注意: {q.trapNote}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Footer Action Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleResetQuiz(true)}
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg font-medium transition flex items-center gap-1 min-h-[36px]"
                  title="さらに別バリエーションの3問をAI再生成"
                >
                  <RotateCw className="w-3.5 h-3.5 text-blue-400" />
                  <span>別の3問を再生成</span>
                </button>

                {handleDeleteSessionQuiz && (
                  <button
                    type="button"
                    onClick={onClickDelete}
                    disabled={deleting}
                    className="px-2.5 py-1.5 bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800/60 rounded-lg font-medium transition flex items-center gap-1 min-h-[36px]"
                    title="このセッションの作成済み問題を削除"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                    <span>問題を削除</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShowQuizModal(false);
                    handleFetchSessionGuide(activeSessionId, activeSessionTheme, activeSessionDomain, activeSessionTag);
                  }}
                  className="px-2.5 py-1.5 bg-amber-950/80 hover:bg-amber-900 text-amber-300 border border-amber-800 rounded-lg font-bold transition flex items-center gap-1 min-h-[36px]"
                >
                  <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                  <span>AI図解解説を開く</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowQuizModal(false);
                    handleOpenKnowledgeExplorer(activeSessionId);
                  }}
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition flex items-center gap-1 min-h-[36px]"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>ナレッジ検索一覧</span>
                </button>

                {!submitted ? (
                  <button
                    type="button"
                    onClick={handleSubmitScore}
                    disabled={Object.keys(answers).length === 0}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-xl transition shadow-lg shadow-blue-900/50 min-h-[36px]"
                  >
                    採点する
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (onAdvanceToNextPhase) onAdvanceToNextPhase();
                      else setShowQuizModal(false);
                    }}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl transition min-h-[36px]"
                  >
                    {onAdvanceToNextPhase ? "次へ進む（完了）" : "完了して閉じる"}
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-8 text-center text-slate-400 text-xs">
            問題データが見つかりません。もう一度「再生成」をお試しください。
          </div>
        )}
      </div>
    </div>
  );
}
