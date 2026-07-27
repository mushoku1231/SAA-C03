import React, { useState, useEffect } from "react";
import { HelpCircle, Shuffle, CheckCircle2, XCircle, ChevronRight, RefreshCw, X, Award, Sparkles, BookOpen, Layers, Lightbulb, AlertTriangle } from "lucide-react";
import { KnowledgeItem } from "../types";

interface RandomQuizModalProps {
  isOpen: boolean;
  onClose: () => void;
  knowledgeItems: KnowledgeItem[];
  currentUserUid: string;
  getAiHeaders: () => Record<string, string>;
  onRefreshKnowledge?: () => void;
}

export function RandomQuizModal({
  isOpen,
  onClose,
  knowledgeItems,
  currentUserUid,
  getAiHeaders,
  onRefreshKnowledge,
}: RandomQuizModalProps) {
  // 1. クイズ形式のナレッジ項目のみ抽出
  const validQuizItems = knowledgeItems.filter(
    (item) => item.question && Array.isArray(item.choices) && item.choices.length > 0
  );

  const [shuffledList, setShuffledList] = useState<KnowledgeItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [isAnswered, setIsAnswered] = useState<boolean>(false);
  const [scoreCount, setScoreCount] = useState<number>(0);
  const [answeredTotal, setAnsweredTotal] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // モーダルオープン時またはシャッフル時に問題リストを再構築
  const initializeQuiz = () => {
    const quizOnly = knowledgeItems.filter(
      (item) => item.question && Array.isArray(item.choices) && item.choices.length > 0
    );
    const shuffled = [...quizOnly].sort(() => Math.random() - 0.5);
    setShuffledList(shuffled);
    setCurrentIndex(0);
    setSelectedChoice(null);
    setIsAnswered(false);
    setScoreCount(0);
    setAnsweredTotal(0);
  };

  useEffect(() => {
    if (isOpen) {
      initializeQuiz();
    }
  }, [isOpen, knowledgeItems.length]);

  if (!isOpen) return null;

  const currentQuestion = shuffledList[currentIndex];

  const handleSelectChoice = (idx: number) => {
    if (isAnswered) return;
    setSelectedChoice(idx);
  };

  const handleConfirmAnswer = async () => {
    if (selectedChoice === null || !currentQuestion || isAnswered) return;
    setIsAnswered(true);
    setIsSubmitting(true);

    const isCorrect = selectedChoice === currentQuestion.correctAnswer;
    if (isCorrect) {
      setScoreCount((prev) => prev + 1);
    }
    setAnsweredTotal((prev) => prev + 1);

    // サーバーに解答結果ログ・ナレッジ精錬結果を送信
    try {
      await Promise.all([
        // 1. ナレッジの正答率/難易度アップデート
        fetch("/api/refineKnowledge", {
          method: "POST",
          headers: getAiHeaders(),
          body: JSON.stringify({
            uid: currentUserUid,
            knowledgeId: currentQuestion.id,
            userResult: {
              correct: isCorrect,
              timeSec: 15,
              confidence: isCorrect ? "○" : "△",
            },
          }),
        }),
        // 2. 学習ログ (StudyLog) / セッション進捗記録
        fetch("/api/saveProgress", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            uid: currentUserUid,
            sessionId: currentQuestion.sourceSession || "RANDOM_SEARCH",
            status: isCorrect ? "done" : "incomplete",
            confidence: isCorrect ? "○" : "△",
            timeSpentSec: 15,
            phase: "random_search_quiz",
            notes: `検索ランダム問題演習: [${currentQuestion.id}] ${isCorrect ? "正解" : "不正解"}`,
          }),
        }),
      ]);

      if (onRefreshKnowledge) {
        onRefreshKnowledge();
      }
    } catch (err) {
      console.error("Failed to send quiz result:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNextQuestion = () => {
    if (currentIndex + 1 < shuffledList.length) {
      setCurrentIndex((prev) => prev + 1);
      setSelectedChoice(null);
      setIsAnswered(false);
    } else {
      // 終了画面または再シャッフル
      setCurrentIndex(shuffledList.length);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
      <div className="bg-slate-900 border border-slate-800 w-full max-w-3xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-gradient-to-br from-indigo-600 to-purple-600 rounded-xl text-white shadow-md">
              <Shuffle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-slate-100 text-sm sm:text-base flex items-center gap-2">
                検索結果からランダム問題演習
                <span className="text-xs bg-indigo-950 text-indigo-300 border border-indigo-700/60 px-2 py-0.5 rounded-full font-mono">
                  {validQuizItems.length}問ヒット
                </span>
              </h2>
              <p className="text-xs text-slate-400">現在絞り込まれたナレッジからランダムに出題中</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={initializeQuiz}
              className="p-1.5 text-slate-400 hover:text-indigo-300 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-xl transition text-xs font-bold flex items-center gap-1"
              title="順序をシャッフルし直す"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">再シャッフル</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-xl transition"
              title="モーダルを閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {validQuizItems.length === 0 ? (
            <div className="text-center py-12 space-y-3">
              <HelpCircle className="w-12 h-12 text-slate-600 mx-auto" />
              <p className="text-slate-300 font-bold text-sm">現在検索条件に一致するクイズ問題が見つかりません</p>
              <p className="text-slate-500 text-xs">検索キーワードやフィルター設定を変更して「問題」が含まれる状態で再度お試しください。</p>
            </div>
          ) : currentIndex >= shuffledList.length ? (
            /* 全問終了サマリー画面 */
            <div className="text-center py-8 space-y-5 animate-fadeIn">
              <div className="inline-flex p-4 bg-emerald-950/80 border border-emerald-500/50 rounded-full text-emerald-400 mb-2">
                <Award className="w-12 h-12 animate-bounce" />
              </div>
              <div className="space-y-1">
                <h3 className="text-xl font-bold text-slate-100">演習完了！お疲れ様でした 🎉</h3>
                <p className="text-xs text-slate-400">検索結果のすべてのランダム問題の回答が完了しました</p>
              </div>

              <div className="max-w-md mx-auto bg-slate-950 p-4 rounded-xl border border-slate-800 flex justify-around items-center">
                <div>
                  <div className="text-xs text-slate-400">正解数</div>
                  <div className="text-2xl font-black text-emerald-400 font-mono">
                    {scoreCount} / {answeredTotal}
                  </div>
                </div>
                <div className="h-8 w-px bg-slate-800" />
                <div>
                  <div className="text-xs text-slate-400">正答率</div>
                  <div className="text-2xl font-black text-indigo-400 font-mono">
                    {answeredTotal > 0 ? Math.round((scoreCount / answeredTotal) * 100) : 0}%
                  </div>
                </div>
              </div>

              <div className="flex justify-center gap-3 pt-4">
                <button
                  type="button"
                  onClick={initializeQuiz}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl transition shadow flex items-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>もう一度シャッフルして解く</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs rounded-xl border border-slate-700 transition"
                >
                  ナレッジ一覧に戻る
                </button>
              </div>
            </div>
          ) : (
            /* 通常問題出題画面 */
            <div className="space-y-5">
              {/* Progress & Meta info */}
              <div className="flex items-center justify-between text-xs text-slate-400 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-indigo-400 font-mono">
                    問題 {currentIndex + 1} / {shuffledList.length}
                  </span>
                  <span className="text-slate-600">|</span>
                  <span className="text-slate-300 font-mono">ID: {currentQuestion.id}</span>
                  {currentQuestion.domain && (
                    <span className="bg-slate-800 text-slate-300 px-2 py-0.5 rounded text-[11px] font-bold">
                      {currentQuestion.domain}
                    </span>
                  )}
                  {currentQuestion.tags && currentQuestion.tags.length > 0 && (
                    <span className="bg-indigo-950/80 text-indigo-300 border border-indigo-800/60 px-2 py-0.5 rounded text-[11px] font-mono">
                      {currentQuestion.tags.join(", ")}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-slate-400">
                    累計正解: <strong className="text-emerald-400 font-mono">{scoreCount}</strong> / {answeredTotal}
                  </span>
                </div>
              </div>

              {/* Question Text */}
              <div className="bg-slate-950 p-4.5 rounded-xl border border-slate-800 space-y-2">
                <div className="flex items-center gap-2 text-indigo-400 text-xs font-bold">
                  <HelpCircle className="w-4 h-4" />
                  <span>SAA出題クイズ</span>
                </div>
                <p className="text-slate-100 font-semibold text-sm leading-relaxed whitespace-pre-wrap">
                  {currentQuestion.question}
                </p>
              </div>

              {/* Choices */}
              <div className="space-y-2.5">
                {currentQuestion.choices.map((choice, idx) => {
                  let btnStyle = "bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-200";
                  if (selectedChoice === idx) {
                    btnStyle = "bg-indigo-950/90 border-indigo-500 text-indigo-100 shadow-md ring-1 ring-indigo-500/50";
                  }

                  if (isAnswered) {
                    if (idx === currentQuestion.correctAnswer) {
                      btnStyle = "bg-emerald-950/90 border-emerald-500 text-emerald-100 font-bold shadow-md";
                    } else if (selectedChoice === idx) {
                      btnStyle = "bg-rose-950/90 border-rose-500 text-rose-200 opacity-90";
                    } else {
                      btnStyle = "bg-slate-950/50 border-slate-800/50 text-slate-500 opacity-60";
                    }
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => handleSelectChoice(idx)}
                      className={`w-full p-3.5 rounded-xl border text-left text-xs sm:text-sm transition flex items-start gap-3 ${btnStyle}`}
                    >
                      <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-900 border border-slate-700 shrink-0 text-slate-300">
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span className="leading-relaxed flex-1">{choice}</span>
                      {isAnswered && idx === currentQuestion.correctAnswer && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      )}
                      {isAnswered && selectedChoice === idx && idx !== currentQuestion.correctAnswer && (
                        <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Answer Confirmation Button */}
              {!isAnswered && (
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={selectedChoice === null}
                    onClick={handleConfirmAnswer}
                    className="w-full py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-40 disabled:hover:from-indigo-600 text-white font-bold text-sm rounded-xl transition shadow-lg flex items-center justify-center gap-2"
                  >
                    <span>解答を確定する</span>
                  </button>
                </div>
              )}

              {/* Explanation & Feedback Panel */}
              {isAnswered && (
                <div className="space-y-4 pt-2 animate-fadeIn">
                  <div
                    className={`p-4 rounded-xl border flex items-center justify-between ${
                      selectedChoice === currentQuestion.correctAnswer
                        ? "bg-emerald-950/80 border-emerald-500/80 text-emerald-200"
                        : "bg-rose-950/80 border-rose-500/80 text-rose-200"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 font-bold text-sm">
                      {selectedChoice === currentQuestion.correctAnswer ? (
                        <>
                          <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                          <span>正解です！素晴らしい解法判断です 🎉</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-6 h-6 text-rose-400" />
                          <span>
                            不正解（正解は {String.fromCharCode(65 + currentQuestion.correctAnswer)} ）
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Explanation text */}
                  {currentQuestion.explanation && (
                    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-2">
                      <div className="text-xs font-bold text-indigo-400 flex items-center gap-1.5">
                        <Lightbulb className="w-4 h-4 text-amber-400" />
                        <span>正解の理由・解説</span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {currentQuestion.explanation}
                      </p>
                    </div>
                  )}

                  {/* SAA Trap Note */}
                  {currentQuestion.trapNote && (
                    <div className="bg-amber-950/40 p-4 rounded-xl border border-amber-700/50 space-y-1.5">
                      <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                        <span>SAA引っかけ＆罠回避メモ</span>
                      </div>
                      <p className="text-xs text-amber-200/90 leading-relaxed">
                        {currentQuestion.trapNote}
                      </p>
                    </div>
                  )}

                  {/* Next Button */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleNextQuestion}
                      className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm rounded-xl transition shadow-lg flex items-center justify-center gap-2 group"
                    >
                      <span>
                        {currentIndex + 1 < shuffledList.length ? "次のランダム問題へ" : "演習完了・結果を見る"}
                      </span>
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
