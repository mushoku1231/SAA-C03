import React from "react";
import {
  Layers,
  BarChart3,
  Search,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Lightbulb,
  Play,
  Award,
  Sparkles,
  Clock,
  HelpCircle,
} from "lucide-react";
import { SessionMeta } from "../data/curriculumData";
import { SAA_TAGS, DOMAIN_INFO, UserProgress } from "../types";

interface CurriculumSectionProps {
  ALL_250_SESSIONS: SessionMeta[];
  selectedDomainFilter: "ALL" | "D1" | "D2" | "D3" | "D4";
  setSelectedDomainFilter: (domain: "ALL" | "D1" | "D2" | "D3" | "D4") => void;
  selectedWeekFilter: number | "ALL";
  setSelectedWeekFilter: (week: number | "ALL") => void;
  selectedTagFilter: string;
  setSelectedTagFilter: (tag: string) => void;
  searchQuery250: string;
  setSearchQuery250: (q: string) => void;
  expandedWeeks: Record<number, boolean>;
  setExpandedWeeks: React.Dispatch<React.SetStateAction<Record<number, boolean>>>;
  sessionProgressMap: Record<string, UserProgress>;
  activeSessionId: string;
  handleFetchSessionGuide: (sessionId: string, theme: string, domain: string, tag: string) => void;
  handleSelectSession: (sessionId: string) => void;
  handleStartMilestoneTest: (m: { id: number; title: string; desc: string; target: string }) => void;
  handleOpenProblemForSession?: (sessionId: string) => void;
}

export const CurriculumSection: React.FC<CurriculumSectionProps> = ({
  ALL_250_SESSIONS,
  selectedDomainFilter,
  setSelectedDomainFilter,
  selectedWeekFilter,
  setSelectedWeekFilter,
  selectedTagFilter,
  setSelectedTagFilter,
  searchQuery250,
  setSearchQuery250,
  expandedWeeks,
  setExpandedWeeks,
  sessionProgressMap,
  activeSessionId,
  handleFetchSessionGuide,
  handleSelectSession,
  handleStartMilestoneTest,
  handleOpenProblemForSession,
}) => {
  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-blue-950/60 via-slate-900 to-indigo-950/60 border border-blue-500/40 rounded-2xl p-4 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="bg-blue-600/30 text-blue-300 p-2.5 rounded-xl border border-blue-500/40 shrink-0">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2 flex-wrap">
              <span>Step 4: B群 カリキュラム & スケジュール体系 (B1〜B4)</span>
              <span className="text-xs bg-blue-500/20 text-blue-300 border border-blue-500/30 font-mono px-2 py-0.5 rounded-full">
                Week 1〜12 (250 Sessions)
              </span>
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              4ドメイン完全カバー、15分高効率サイクル、5回の中間テスト、理想の1日45分タイムライン
            </p>
          </div>
        </div>
      </div>

      {/* B1: 250セッション カリキュラム & 4ドメイン比率バー & 完全250件アコーディオン */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-400 shrink-0" />
              <span>B1: SAA-C03 250セッション完全マスタエクスプローラー</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              全250セッションをWeek 1〜12・4ドメイン(D1〜D4)・14タグ(T01〜T14)に分類。
            </p>
          </div>

          {/* Domain Filter Pills - Mobile Horizontal Scroll */}
          <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs overflow-x-auto max-w-full">
            {(["ALL", "D1", "D2", "D3", "D4"] as const).map((dom) => (
              <button
                key={dom}
                type="button"
                onClick={() => setSelectedDomainFilter(dom)}
                className={`px-2.5 py-1 rounded-lg font-bold font-mono transition whitespace-nowrap touch-manipulation ${
                  selectedDomainFilter === dom
                    ? "bg-blue-600 text-white shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {dom === "ALL" ? "全250件" : `${dom} (${ALL_250_SESSIONS.filter((s) => s.domain === dom).length})`}
              </button>
            ))}
          </div>
        </div>

        {/* Controls Bar: Week Selector, Tag Filter, Keyword Search */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 bg-slate-950 p-3 rounded-xl border border-slate-800 text-xs">
          {/* Week Filter */}
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-bold shrink-0">週別:</span>
            <select
              value={selectedWeekFilter}
              onChange={(e) => setSelectedWeekFilter(e.target.value === "ALL" ? "ALL" : Number(e.target.value))}
              className="w-full bg-slate-900 text-slate-200 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono outline-none text-xs"
            >
              <option value="ALL">全12週間 (Week 1〜12)</option>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  Week {i + 1} ({ALL_250_SESSIONS.filter((s) => s.week === i + 1).length}件)
                </option>
              ))}
            </select>
          </div>

          {/* Tag Filter */}
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-bold shrink-0">分野:</span>
            <select
              value={selectedTagFilter}
              onChange={(e) => setSelectedTagFilter(e.target.value)}
              className="w-full bg-slate-900 text-slate-200 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono outline-none text-xs"
            >
              <option value="ALL">全14分野タグ (T01〜T14)</option>
              {SAA_TAGS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id}: {t.name}
                </option>
              ))}
            </select>
          </div>

          {/* Keyword Search */}
          <div className="relative sm:col-span-2 md:col-span-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchQuery250}
              onChange={(e) => setSearchQuery250(e.target.value)}
              placeholder="セッション名/ID/検索 (例: S3, IAM, S022)..."
              className="w-full bg-slate-900 text-slate-200 pl-8 pr-3 py-1.5 rounded-lg border border-slate-700 outline-none focus:border-blue-500 text-xs"
            />
          </div>
        </div>

        {/* SAA-C03 Domain Ratio Weight Bar */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] font-bold text-slate-300">
            <span>試験出題重み比率</span>
            <span className="font-mono text-blue-400">100% (250 Sessions)</span>
          </div>
          <div className="h-3.5 w-full bg-slate-950 rounded-full overflow-hidden flex p-0.5 gap-0.5 border border-slate-800">
            <div className="bg-blue-600 h-full rounded-l text-[9px] text-white font-bold flex items-center justify-center overflow-hidden" style={{ width: "30%" }} title="D1 安全なアーキテクチャ 30%">D1 (75件)</div>
            <div className="bg-emerald-600 h-full text-[9px] text-white font-bold flex items-center justify-center overflow-hidden" style={{ width: "26%" }} title="D2 回復力のあるアーキテクチャ 26%">D2 (65件)</div>
            <div className="bg-purple-600 h-full text-[9px] text-white font-bold flex items-center justify-center overflow-hidden" style={{ width: "24%" }} title="D3 高パフォーマンス 24%">D3 (60件)</div>
            <div className="bg-amber-600 h-full rounded-r text-[9px] text-white font-bold flex items-center justify-center overflow-hidden" style={{ width: "20%" }} title="D4 コスト最適化 20%">D4 (50件)</div>
          </div>
        </div>

        {/* 250 Sessions Week-by-Week Accordion Grid */}
        <div className="space-y-3 pt-2">
          {Array.from({ length: 12 }, (_, i) => i + 1)
            .filter((w) => selectedWeekFilter === "ALL" || selectedWeekFilter === w)
            .map((weekNum) => {
              const weekSessions = ALL_250_SESSIONS.filter((s) => {
                if (s.week !== weekNum) return false;
                if (selectedDomainFilter !== "ALL" && s.domain !== selectedDomainFilter) return false;
                if (selectedTagFilter !== "ALL" && s.tag !== selectedTagFilter) return false;
                if (searchQuery250.trim() !== "") {
                  const q = searchQuery250.toLowerCase();
                  return s.id.toLowerCase().includes(q) || s.theme.toLowerCase().includes(q) || s.summary.toLowerCase().includes(q);
                }
                return true;
              });

              if (weekSessions.length === 0 && (selectedDomainFilter !== "ALL" || selectedTagFilter !== "ALL" || searchQuery250.trim() !== "")) {
                return null;
              }

              const isOpen = expandedWeeks[weekNum] ?? (weekNum <= 2 || selectedWeekFilter !== "ALL");
              const completedInWeek = weekSessions.filter((s) => sessionProgressMap[s.id]?.status === "done").length;

              return (
                <div key={weekNum} className="bg-slate-950/80 border border-slate-800 rounded-xl overflow-hidden transition">
                  {/* Week Header Accordion Trigger */}
                  <button
                    type="button"
                    onClick={() => setExpandedWeeks((prev) => ({ ...prev, [weekNum]: !isOpen }))}
                    className="w-full flex items-center justify-between p-3 sm:p-3.5 bg-slate-900/90 hover:bg-slate-800/80 transition text-left touch-manipulation"
                  >
                    <div className="flex items-center gap-2.5">
                      {isOpen ? <ChevronDown className="w-4 h-4 text-blue-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />}
                      <div>
                        <span className="font-mono font-bold text-sm text-white">Week {weekNum.toString().padStart(2, "0")}</span>
                        <span className="text-xs text-slate-400 ml-2">
                          ({weekSessions.length}件中 {completedInWeek}件完了)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="w-16 sm:w-24 bg-slate-800 h-2 rounded-full overflow-hidden border border-slate-700">
                        <div
                          className="bg-emerald-500 h-full transition-all"
                          style={{ width: `${weekSessions.length > 0 ? (completedInWeek / weekSessions.length) * 100 : 0}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 font-bold">
                        {weekSessions.length > 0 ? Math.round((completedInWeek / weekSessions.length) * 100) : 0}%
                      </span>
                    </div>
                  </button>

                  {/* Week Content Sessions Grid */}
                  {isOpen && (
                    <div className="p-2.5 sm:p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 border-t border-slate-800/80 bg-slate-950/40">
                      {weekSessions.map((s) => {
                        const prog = sessionProgressMap[s.id];
                        return (
                          <div
                            key={s.id}
                            className={`p-3 rounded-lg border transition space-y-1.5 relative flex flex-col justify-between ${
                              activeSessionId === s.id
                                ? "bg-indigo-950/80 border-indigo-500 ring-2 ring-indigo-500/40"
                                : prog
                                ? "bg-slate-900/90 border-emerald-500/40"
                                : "bg-slate-900/50 border-slate-800 hover:border-slate-700"
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <div className="flex items-center gap-1 font-mono">
                                  <span className="bg-blue-950 text-blue-300 font-bold px-1.5 py-0.5 rounded border border-blue-800 text-[11px]">
                                    {s.id}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-semibold">{s.tag}</span>
                                </div>
                                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                  DOMAIN_INFO[s.domain as keyof typeof DOMAIN_INFO]?.color || "bg-slate-800 text-slate-300"
                                }`}>
                                  {s.domain}
                                </span>
                              </div>

                              <div className="font-bold text-xs text-white line-clamp-1">{s.theme}</div>
                              <div className="text-[10px] text-slate-400 line-clamp-2 leading-tight">{s.summary}</div>
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 mt-1">
                              {prog ? (
                                <span className="text-[10px] text-emerald-400 font-bold flex items-center gap-1 font-mono">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                                  {prog.confidence}
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-500 font-mono">未受講</span>
                              )}

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleFetchSessionGuide(s.id, s.theme, s.domain, s.tag)}
                                  className="bg-amber-950/80 hover:bg-amber-900 text-amber-300 px-2 py-1 rounded text-[10px] font-bold transition border border-amber-800/80 flex items-center gap-1 touch-manipulation min-h-[32px] active:scale-95"
                                  title="AI直感解説を見る"
                                >
                                  <Lightbulb className="w-2.5 h-2.5 text-amber-400" />
                                  <span>解説</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (handleOpenProblemForSession) {
                                      handleOpenProblemForSession(s.id);
                                    }
                                  }}
                                  className="bg-blue-950/80 hover:bg-blue-900 text-blue-300 px-2 py-1 rounded text-[10px] font-bold transition border border-blue-800/80 flex items-center gap-1 touch-manipulation min-h-[32px] active:scale-95"
                                  title="問題演習を開く"
                                >
                                  <HelpCircle className="w-2.5 h-2.5 text-blue-400" />
                                  <span>問題</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSelectSession(s.id)}
                                  className="bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white px-2 py-1 rounded text-[10px] font-bold transition border border-slate-700 flex items-center gap-1 touch-manipulation min-h-[32px] active:scale-95"
                                  title="タイマー対象セッションにセット"
                                >
                                  <Play className="w-2.5 h-2.5 fill-current" />
                                  <span>選択</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      </div>

      {/* B3: 中間テスト5回 カリキュラムマイルストーン */}
      <div className="bg-slate-900/90 border border-amber-500/30 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="bg-amber-500/20 text-amber-400 p-2 rounded-xl border border-amber-500/30 shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
                <span>B3: カリキュラム中間テスト5回 (Gemini自動生成)</span>
                <span className="text-[10px] bg-amber-950 text-amber-300 px-2 py-0.5 rounded-full border border-amber-800 font-mono">
                  目標 65%〜75%
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                マイルストーン到達毎に、Geminiが未出題問題を生成！
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { id: 1, title: "#1 基礎固めテスト", desc: "S040完了後 / S3・IAM・VPC", target: "目標 65%" },
            { id: 2, title: "#2 耐障害・HAテスト", desc: "S080完了後 / Multi-AZ・AutoScaling", target: "目標 70%" },
            { id: 3, title: "#3 応用・DB・SaaS", desc: "S130完了後 / Lambda・DynamoDB", target: "目標 70%" },
            { id: 4, title: "#4 高性能セキュリティ", desc: "S180完了後 / CloudFront・KMS", target: "目標 75%" },
            { id: 5, title: "#5 本番直前総復習", desc: "S230完了後 / 全ドメイン最終模試", target: "目標 75%" },
          ].map((m) => (
            <div
              key={m.id}
              className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex flex-col justify-between space-y-3 hover:border-amber-500/50 transition group"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="bg-amber-500/20 text-amber-300 font-bold px-2 py-0.5 rounded border border-amber-500/30 font-mono">
                    Test #{m.id}
                  </span>
                  <span className="text-slate-400 font-mono text-[10px]">{m.target}</span>
                </div>
                <div className="font-bold text-xs text-white pt-1 group-hover:text-amber-300 transition">
                  {m.title}
                </div>
                <div className="text-[10px] text-slate-400 leading-tight">{m.desc}</div>
              </div>

              <button
                type="button"
                onClick={() => handleStartMilestoneTest(m)}
                className="w-full bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/40 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1 shadow-md touch-manipulation min-h-[36px]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Gemini生成 & 挑戦</span>
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* B4: 1日モデルタイムライン (45分/日) */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="bg-indigo-500/20 text-indigo-400 p-2 rounded-xl border border-indigo-500/30 shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <span>B4: 1日モデルタイムライン (15分 × 3回 = 計45分/日)</span>
              </h3>
              <p className="text-[11px] text-slate-400">
                朝・昼・夜の隙間時間活用理想モデル
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex items-start gap-3">
            <div className="bg-amber-500/20 text-amber-300 font-mono font-bold px-2 py-1 rounded-lg text-xs border border-amber-500/30 shrink-0">
              08:15
            </div>
            <div>
              <div className="font-bold text-xs text-white">朝の通勤 (15分)</div>
              <div className="text-[11px] font-semibold text-blue-400 mt-0.5">新規1セッション</div>
              <p className="text-[10px] text-slate-400 mt-1">
                朝の頭で1概念を読み、図を頭に描く。
              </p>
            </div>
          </div>

          <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex items-start gap-3">
            <div className="bg-emerald-500/20 text-emerald-300 font-mono font-bold px-2 py-1 rounded-lg text-xs border border-emerald-500/30 shrink-0">
              12:30
            </div>
            <div>
              <div className="font-bold text-xs text-white">昼休み (15分)</div>
              <div className="text-[11px] font-semibold text-emerald-400 mt-0.5">復習1〜2セッション</div>
              <p className="text-[10px] text-slate-400 mt-1">
                白紙想起で記憶を再定着。
              </p>
            </div>
          </div>

          <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 flex items-start gap-3">
            <div className="bg-purple-500/20 text-purple-300 font-mono font-bold px-2 py-1 rounded-lg text-xs border border-purple-500/30 shrink-0">
              21:30
            </div>
            <div>
              <div className="font-bold text-xs text-white">夜の振り返り (15分)</div>
              <div className="text-[11px] font-semibold text-purple-400 mt-0.5">理解チェック & Firestore保存</div>
              <p className="text-[10px] text-slate-400 mt-1">
                自信度を保存し、翌日の自動キューに接続。
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
