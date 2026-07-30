import React, { useState, useEffect, useRef, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Search,
  PlusCircle,
  Brain,
  Database,
  RefreshCw,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  ArrowRight,
  BookmarkPlus,
  BarChart3,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Layers,
  Shield,
  Zap,
  Tag as TagIcon,
  User,
  LogOut,
  Key,
  Play,
  Pause,
  SkipForward,
  Save,
  Clock,
  History,
  Flame,
  Calendar,
  TrendingUp,
  RotateCw,
  Award,
  ChevronRight,
  Filter,
  BookOpen,
  Lightbulb,
  FileText,
  Volume2,
  VolumeX,
  Bell,
  BellOff,
  Maximize2,
  Minimize2,
  Bookmark,
  BookmarkCheck,
  MessageSquareQuote,
  Download,
  FileJson,
  FileSpreadsheet,
  Trash2,
  X,
  Shuffle
} from "lucide-react";
import { KnowledgeItem, SAA_TAGS, DOMAIN_INFO, UserProgress, StudyLog, DailyQueueData, SessionQueueItem, SessionGuide, ManageTab } from "./types";
import { toJstDateString, todayJst } from "./shared/date";
import { DEFAULT_OPENROUTER_MODEL } from "./shared/models";
import type { PrepJob, PrepJobResponse } from "./shared/prepJob";
import type { ThrottleSnapshot } from "./shared/rateLimit";
import { ALL_250_SESSIONS, SessionMeta } from "./data/curriculumData";
import { MarkdownContent } from "./components/MarkdownContent";
import { Header } from "./components/Header";
import { ModeTabs } from "./components/ModeTabs";
import { TodayStudyPanel } from "./components/TodayStudyPanel";
import { ProgressSaveModal } from "./components/ProgressSaveModal";
import { SessionGuideModal } from "./components/SessionGuideModal";
import { SessionQuizModal } from "./components/SessionQuizModal";
import { RandomQuizModal } from "./components/RandomQuizModal";
import { FloatingTimer } from "./components/FloatingTimer";
import { BottomNav } from "./components/BottomNav";
import { StreakSection } from "./components/StreakSection";
import { CurriculumSection } from "./components/CurriculumSection";
import { ScrollToTopButton } from "./components/ScrollToTopButton";
import { AiSettingsModal } from "./components/AiSettingsModal";

interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  isLoggedIn: boolean;
}

/**
 * The app is single-user. There used to be a PRESET_USERS array with a switcher
 * in the header, but the localStorage backup keys were not scoped by uid, so
 * switching accounts auto-imported one account's data into another. Pinning the
 * identity removes that path entirely rather than papering over it.
 */
// 15-Min Timer Phase Durations (in seconds). Module scope so the object is not
// rebuilt on every render (the timer re-renders once a second).
const PHASE_DURATIONS = {
  "3min_review": 180,
  "7min_study": 420,
  "5min_check": 300,
} as const;

/** Phases in the order the 15-minute cycle runs them. */
const PHASE_ORDER = ["3min_review", "7min_study", "5min_check"] as const;

/**
 * Seconds actually spent in the cycle so far: the phases already finished, plus
 * however far into the current phase the timer has run.
 *
 * This used to be `900 - secondsLeft`, mixing the whole cycle's length with the
 * *current phase's* remaining seconds -- so saving during the 3-minute review
 * phase without having started it recorded 720 seconds of study.
 */
function elapsedCycleSeconds(phase: keyof typeof PHASE_DURATIONS, secondsLeft: number): number {
  const idx = PHASE_ORDER.indexOf(phase);
  const before = PHASE_ORDER.slice(0, Math.max(idx, 0)).reduce((sum, p) => sum + PHASE_DURATIONS[p], 0);
  const inCurrent = PHASE_DURATIONS[phase] - secondsLeft;
  return Math.max(0, before + inCurrent);
}

/**
 * Turn a failed Response into something worth showing the user.
 *
 * The server returns `{ error: "..." }` on 4xx/5xx (e.g. the validation
 * messages from saveKnowledge/importAllData), so surface that when present
 * rather than a bare status code.
 */
async function describeApiError(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (body?.error) return `${fallback}: ${body.error}`;
  } catch {
    // Non-JSON body (HTML error page, empty response) -- fall through.
  }
  return `${fallback} (HTTP ${res.status})`;
}

const CURRENT_USER: UserProfile = {
  uid: "user-saa-main",
  email: "saa-main@example.com",
  displayName: "SAA合格目指すエンジニア",
  isLoggedIn: true,
};

export default function App() {
  // Helper to retrieve saved mainMode from localStorage or URL Hash
  const getInitialMainMode = (): "study" | "manage" => {
    try {
      const hash = typeof window !== "undefined" ? window.location.hash.toLowerCase() : "";
      if (hash.includes("manage") || hash.includes("explorer") || hash.includes("generate") || hash.includes("solve") || hash.includes("dedup") || hash.includes("analytics") || hash.includes("curriculum")) {
        return "manage";
      }
      if (hash.includes("study")) {
        return "study";
      }
      const saved = localStorage.getItem("saa_app_main_mode");
      if (saved === "study" || saved === "manage") {
        return saved;
      }
    } catch (_) {}
    return "study";
  };

  const getInitialActiveTab = (): ManageTab => {
    try {
      const hash = typeof window !== "undefined" ? window.location.hash.toLowerCase() : "";
      if (hash.includes("generate")) return "generate";
      if (hash.includes("solve")) return "solve";
      if (hash.includes("dedup")) return "dedup";
      if (hash.includes("analytics")) return "analytics";
      if (hash.includes("curriculum")) return "curriculum";
      if (hash.includes("explorer")) return "explorer";

      const saved = localStorage.getItem("saa_app_active_tab");
      if (saved && ["explorer", "generate", "solve", "dedup", "analytics", "curriculum"].includes(saved)) {
        return saved as ManageTab;
      }
    } catch (_) {}
    return "explorer";
  };

  // Main Layout Mode: "study" (本日の15分学習) vs "manage" (ナレッジ・AI問題管理)
  const [mainMode, setMainMode] = useState<"study" | "manage">(getInitialMainMode);

  const [activeTab, setActiveTab] = useState<ManageTab>(getInitialActiveTab);

  // Sync mainMode & activeTab to localStorage & URL hash for persistence across reloads
  useEffect(() => {
    try {
      localStorage.setItem("saa_app_main_mode", mainMode);
      localStorage.setItem("saa_app_active_tab", activeTab);
      const newHash = mainMode === "study" ? "#study" : `#manage-${activeTab}`;
      if (typeof window !== "undefined" && window.location.hash !== newHash) {
        window.history.replaceState(null, "", newHash);
      }
    } catch (_) {}
  }, [mainMode, activeTab]);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes("manage") || hash.includes("explorer") || hash.includes("generate") || hash.includes("solve") || hash.includes("dedup") || hash.includes("analytics") || hash.includes("curriculum")) {
        setMainMode("manage");
        if (hash.includes("generate")) setActiveTab("generate");
        else if (hash.includes("solve")) setActiveTab("solve");
        else if (hash.includes("dedup")) setActiveTab("dedup");
        else if (hash.includes("analytics")) setActiveTab("analytics");
        else if (hash.includes("curriculum")) setActiveTab("curriculum");
        else if (hash.includes("explorer")) setActiveTab("explorer");
      } else if (hash.includes("study")) {
        setMainMode("study");
      }
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);
  
  // AI Settings Modal State & Helper
  const [showAiSettingsModal, setShowAiSettingsModal] = useState<boolean>(false);

  const getAiHeaders = () => {
    const provider = localStorage.getItem("aiProvider") || "openrouter";
    const openRouterKey = localStorage.getItem("openRouterKey") || "";
    const openRouterModel = localStorage.getItem("openRouterModel") || DEFAULT_OPENROUTER_MODEL;

    return {
      "Content-Type": "application/json",
      "x-openrouter-key": provider === "openrouter" ? openRouterKey : "",
      "x-openrouter-model": openRouterModel,
    };
  };
  
  // Auth State
  const currentUser = CURRENT_USER;
  const [authNotification, setAuthNotification] = useState<string | null>(null);

  // Failures used to be logged to the console and nothing else, so a failed
  // guide fetch opened an empty modal and a failed search silently left the
  // previous results on screen. One channel for all of them.
  const [appError, setAppError] = useState<string | null>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notifyError = (message: string) => {
    console.error(message);
    setAppError(message);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setAppError(null), 8000);
  };

  useEffect(() => () => {
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
  }, []);

  // Knowledge Base State
  const [knowledgeList, setKnowledgeList] = useState<KnowledgeItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedDomain, setSelectedDomain] = useState<string>("");
  const [selectedTag, setSelectedTag] = useState<string>("");
  const [sortOrder, setSortOrder] = useState<string>("similarity");

  // Expand state & Bookmark state for questions
  const [expandedAnswers, setExpandedAnswers] = useState<Record<string, boolean>>({});
  const [bookmarkedIds, setBookmarkedIds] = useState<Record<string, boolean>>({});
  const [onlyBookmarked, setOnlyBookmarked] = useState<boolean>(false);
  const [typeFilter, setTypeFilter] = useState<"all" | "problem" | "guide">("problem");
  const [showRandomQuizModal, setShowRandomQuizModal] = useState<boolean>(false);

  // Step 3: Vector Search Engine & Export Notification State
  const [vectorEngineMode, setVectorEngineMode] = useState<"hnsw" | "cosine">("hnsw");
  const [exportNotification, setExportNotification] = useState<string | null>(null);

  // Helper function to trigger browser file download
  const downloadFile = (filename: string, content: string, contentType: string) => {
    const blob = new Blob([content], { type: contentType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Export 1: Complete JSON Export
  const handleExportJSON = (itemsToExport: KnowledgeItem[]) => {
    const dataStr = JSON.stringify(itemsToExport, null, 2);
    downloadFile(`SAA-C03_Knowledge_v2_${todayJst()}.json`, dataStr, "application/json");
    setExportNotification(`JSONエクスポート完了: ${itemsToExport.length}件のナレッジを出力しました`);
    setTimeout(() => setExportNotification(null), 3500);
  };

  // Export 2: CSV Export for Excel / Spreadsheets
  const handleExportCSV = (itemsToExport: KnowledgeItem[]) => {
    const headers = ["ID", "ドメイン", "メインタグ", "難易度", "バージョン", "問題文", "正解インデックス", "解説"];
    const rows = itemsToExport.map((k) => [
      `"${k.id}"`,
      `"${k.domain}"`,
      `"${k.tags?.[0] || 'T01'}"`,
      k.difficulty || 2,
      k.quality?.version || 1,
      `"${(k.question || "").replace(/"/g, '""')}"`,
      k.correctAnswer ?? 0,
      `"${(k.explanation || "").replace(/"/g, '""')}"`
    ]);

    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    downloadFile(`SAA-C03_Knowledge_${todayJst()}.csv`, csvContent, "text/csv;charset=utf-8;");
    setExportNotification(`CSVエクスポート完了: ${itemsToExport.length}件を出力しました（BOM付き文字化け対策済）`);
    setTimeout(() => setExportNotification(null), 3500);
  };

  // Export 3: Anki Compatible TSV Export
  const handleExportAnki = (itemsToExport: KnowledgeItem[]) => {
    const rows = itemsToExport.map((k) => {
      const choicesStr = k.choices.map((c, i) => `${String.fromCharCode(65 + i)}. ${c}`).join("<br>");
      const mainTag = k.tags?.[0] || "T01";
      const front = `<b>【${k.domain} - ${mainTag}】</b><br>${k.question}<br><br><b>[選択肢]</b><br>${choicesStr}`;
      const correctChoiceChar = String.fromCharCode(65 + (k.correctAnswer ?? 0));
      const back = `<b>正解: ${correctChoiceChar}</b><br><br><b>【解説】</b><br>${(k.explanation || "").replace(/\n/g, "<br>")}`;
      const tags = `SAA-C03 ${k.domain} ${mainTag}`;
      return `${front.replace(/\t/g, " ")}\t${back.replace(/\t/g, " ")}\t${tags}`;
    });

    const tsvContent = rows.join("\n");
    downloadFile(`Anki_SAA-C03_Cards_${todayJst()}.txt`, tsvContent, "text/plain;charset=utf-8;");
    setExportNotification(`Anki用TSVエクスポート完了: ${itemsToExport.length}カードを作成しました`);
    setTimeout(() => setExportNotification(null), 3500);
  };

  // Generation Form State
  const [genTopic, setGenTopic] = useState<string>("S3ストレージクラス7種の使い分け");
  const [genDomain, setGenDomain] = useState<"D1" | "D2" | "D3" | "D4">("D2");
  const [genTags, setGenTags] = useState<string[]>(["T02"]);
  const [genDifficulty, setGenDifficulty] = useState<number>(2);
  const [genSourceSession, setGenSourceSession] = useState<string>("S022");
  const [generating, setGenerating] = useState<boolean>(false);
  const [generatedDraft, setGenDraft] = useState<{ problem: any; embedding: number[]; embeddingKind?: string } | null>(null);
  const [saveStatus, setSaveStatus] = useState<{ duplicate?: boolean; message?: string; warning?: string; knowledgeId?: string } | null>(null);

  // Solve & Refine State
  const [activeSolveItem, setActiveSolveItem] = useState<KnowledgeItem | null>(null);
  const [userChoice, setUserChoice] = useState<number | null>(null);
  const [choiceReasonNote, setChoiceReasonNote] = useState<string>("");
  const [answerTime, setAnswerTime] = useState<number>(30);
  const [userConfidence, setUserConfidence] = useState<"◎" | "○" | "△">("○");
  const [refineResult, setRefineResult] = useState<any>(null);
  const [refining, setRefining] = useState<boolean>(false);
  const [showOldExplanation, setShowOldExplanation] = useState<boolean>(false);

  // Deduplication Simulator State
  const [simScore, setSimScore] = useState<number>(0.94);

  // A2 & A3: 15-Min Cycle Timer & Progress State
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    try {
      return localStorage.getItem("saa_active_session_id") || "S022";
    } catch (_) {
      return "S022";
    }
  });

  useEffect(() => {
    try {
      if (activeSessionId) {
        localStorage.setItem("saa_active_session_id", activeSessionId);
      }
    } catch (_) {}
  }, [activeSessionId]);
  const [timerPhase, setTimerPhase] = useState<"3min_review" | "7min_study" | "5min_check">("3min_review");
  const [secondsLeft, setSecondsLeft] = useState<number>(180); // 3分 = 180秒
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [floatingTimerMinimized, setFloatingTimerMinimized] = useState<boolean>(false);
  const [timerBarInView, setTimerBarInView] = useState<boolean>(true);
  const timerBarRef = useRef<HTMLDivElement>(null);
  const pendingScrollToTimerRef = useRef(false);
  const [notificationPermission, setNotificationPermission] = useState<string>(
    typeof Notification !== "undefined" ? Notification.permission : "default"
  );
  const [sessionProgressMap, setSessionProgressMap] = useState<Record<string, UserProgress>>({});
  const [recentStudyLogs, setRecentStudyLogs] = useState<StudyLog[]>([]);
  const [showProgressSaveModal, setShowProgressSaveModal] = useState<boolean>(false);
  const [saveConfidence, setSaveConfidence] = useState<"◎" | "○" | "△">("○");
  const [saveStatusVal, setSaveStatusVal] = useState<"done" | "△" | "incomplete">("done");
  const [saveNotes, setSaveNotes] = useState<string>("");
  const [savingProgress, setSavingProgress] = useState<boolean>(false);

  // 15分サイクル自動化: 復習対象セッションの静音ガイド取得・想起確認状態
  const [reviewGuideData, setReviewGuideData] = useState<SessionGuide | null>(null);
  const [reviewGuideLoading, setReviewGuideLoading] = useState<boolean>(false);
  const [reviewWordsRevealed, setReviewWordsRevealed] = useState<boolean>(false);
  const chainOnProgressModalCloseRef = useRef(false);
  const lastReviewSessionKeyRef = useRef<string>("");

  // Alarm Sound Effect (Web Audio API)
  const playAlarmSound = () => {
    if (!soundEnabled) return;
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const now = ctx.currentTime;
      [0, 0.22, 0.44].forEach((delay) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(880, now + delay);
        gain.gain.setValueAtTime(0.2, now + delay);
        gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + 0.18);
      });
    } catch (e) {
      console.error("Audio playback error:", e);
    }
  };

  // Web Notification Trigger
  const triggerDesktopNotification = (title: string, body: string) => {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(title, {
          body,
          icon: "/favicon.ico",
        });
      } catch (e) {
        console.error("Notification error:", e);
      }
    }
  };

  const requestNotificationPermission = async () => {
    if (typeof Notification !== "undefined") {
      const perm = await Notification.requestPermission();
      setNotificationPermission(perm);
    }
  };

  // A4 & A5: Queue & Streak State
  const [dailyQueueData, setDailyQueueData] = useState<DailyQueueData | null>(null);
  const [loadingQueue, setLoadingQueue] = useState<boolean>(false);

  // 15分サイクル自動化: 今日のキュー先頭にある未完了「復習」項目を復習対象として自動選出
  // 本日すでに復習ブロック(全復習項目の消化)を完了しているか（サーバー進捗ログで判定）
  const reviewAlreadyDoneToday = useMemo(() => {
    // Must use the same JST boundary as the server's queueDate. Slicing the UTC
    // timestamp made 00:00-09:00 JST count as the previous day, so the review
    // phase was hidden for the whole morning.
    const todayStr = todayJst();
    return recentStudyLogs.some(
      (log) => log.phase === "review_block_completed" && toJstDateString(log.timestamp) === todayStr
    );
  }, [recentStudyLogs]);

  const reviewTargetItem = useMemo(() => {
    if (!dailyQueueData || reviewAlreadyDoneToday) return null;
    return dailyQueueData.queue.find((item) => item.type === "review" && !(item.isDone || item.status === "done")) || null;
  }, [dailyQueueData, reviewAlreadyDoneToday]);

  // 本日の未完了「新規」セッション（学習対象チェーンの次候補）
  const nextPendingNewItem = useMemo(() => {
    if (!dailyQueueData) return null;
    return dailyQueueData.queue.find((item) => item.type === "new" && !(item.isDone || item.status === "done")) || null;
  }, [dailyQueueData]);

  // 本日の復習・新規学習が両方とも残っていない状態
  const allTodayDone = dailyQueueData !== null && !reviewTargetItem && !nextPendingNewItem;

  // B1 & B3: Curriculum & Milestone Test State
  const [selectedDomainFilter, setSelectedDomainFilter] = useState<"ALL" | "D1" | "D2" | "D3" | "D4">("ALL");
  const [selectedWeekFilter, setSelectedWeekFilter] = useState<number | "ALL">("ALL");
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>("ALL");
  const [searchQuery250, setSearchQuery250] = useState<string>("");
  const [targetPace, setTargetPace] = useState<"standard" | "light" | "heavy">(
    () => {
      try {
        const saved = localStorage.getItem("saa_target_pace");
        if (saved === "standard" || saved === "light" || saved === "heavy") return saved as any;
      } catch (_) {}
      return "standard";
    }
  );

  useEffect(() => {
    try {
      localStorage.setItem("saa_target_pace", targetPace);
    } catch (_) {}
  }, [targetPace]);
  const [expandedWeeks, setExpandedWeeks] = useState<Record<number, boolean>>({ 1: true, 2: true });
  const [activeMilestone, setActiveMilestone] = useState<{ id: number; title: string; desc: string; target: string } | null>(null);
  const [milestoneTestData, setMilestoneTestData] = useState<any | null>(null);
  const [loadingMilestoneTest, setLoadingMilestoneTest] = useState<boolean>(false);
  const [milestoneAnswers, setMilestoneAnswers] = useState<Record<string, number>>({});
  const [milestoneSubmitted, setMilestoneSubmitted] = useState<boolean>(false);
  const [milestoneScore, setMilestoneScore] = useState<number | null>(null);

  // Session Guide Modal State
  const [showGuideModal, setShowGuideModal] = useState<boolean>(false);
  const [guideLoading, setGuideLoading] = useState<boolean>(false);
  const [activeGuideData, setActiveGuideData] = useState<SessionGuide | null>(null);

  // Session Quiz Modal State (問題自動生成・演習)
  const [showQuizModal, setShowQuizModal] = useState<boolean>(false);
  const [loadingQuiz, setLoadingQuiz] = useState<boolean>(false);
  const [quizCreatedNew, setQuizCreatedNew] = useState<boolean>(false);
  const [quizQuestions, setQuizQuestions] = useState<KnowledgeItem[]>([]);
  const [quizSessionMeta, setQuizSessionMeta] = useState<{ id: string; theme: string; domain: string; tag: string }>({
    id: "S001",
    theme: "IAM基礎",
    domain: "D1",
    tag: "T04",
  });

  // Fetch or Auto-Create Session Quiz (3 Questions)
  const handleFetchSessionQuiz = async (
    sessionId: string,
    customTheme?: string,
    customDomain?: string,
    customTag?: string,
    forceRegenerate: boolean = false
  ) => {
    const sessionMeta = ALL_250_SESSIONS.find((s) => s.id === sessionId);
    const theme = customTheme || sessionMeta?.theme || `セッション ${sessionId}`;
    const domain = customDomain || sessionMeta?.domain || "D1";
    const tag = customTag || sessionMeta?.tag || "T01";

    setQuizSessionMeta({ id: sessionId, theme, domain, tag });
    setShowQuizModal(true);
    setLoadingQuiz(true);
    setQuizQuestions([]);

    try {
      const res = await fetch("/api/getOrCreateSessionQuiz", {
        method: "POST",
        headers: getAiHeaders(),
        body: JSON.stringify({
          sessionId,
          theme,
          domain,
          tag,
          numQuestions: 3,
          forceRegenerate,
          uid: currentUser.uid,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setQuizQuestions(data.questions || []);
        setQuizCreatedNew(!!data.createdNew);
        fetchKnowledge();
      } else {
        notifyError(await describeApiError(res, `${sessionId} の問題を取得できませんでした`));
      }
    } catch (err) {
      notifyError(`${sessionId} の問題取得に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingQuiz(false);
    }
  };

  // Delete Session Quiz
  const handleDeleteSessionQuiz = async (sessionId: string) => {
    try {
      const res = await fetch("/api/deleteSessionQuiz", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, uid: currentUser.uid }),
      });
      if (res.ok) {
        setQuizQuestions([]);
        fetchKnowledge();
      } else {
        notifyError(await describeApiError(res, "問題の削除に失敗しました"));
      }
    } catch (err) {
      notifyError(`問題の削除に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Delete Individual Knowledge Item or Guide
  const handleDeleteKnowledge = async (id: string) => {
    const confirmed = window.confirm(`このナレッジ項目・解説資料（ID: ${id}）を削除しますか？\n※削除後は復元できません。`);
    if (!confirmed) return;

    try {
      const res = await fetch("/api/deleteKnowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, uid: currentUser.uid }),
      });
      if (res.ok) {
        setKnowledgeList((prev) => prev.filter((item) => item.id !== id));
        if (activeSolveItem?.id === id) {
          setActiveSolveItem(null);
        }
        if (activeGuideData && `GUIDE-${activeGuideData.sessionId}` === id) {
          setActiveGuideData(null);
          setShowGuideModal(false);
        }
      } else {
        notifyError(await describeApiError(res, "ナレッジの削除に失敗しました"));
      }
    } catch (err) {
      notifyError(`ナレッジの削除に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // 3問クイズ解答結果の自動ログ記録・進捗・ナレッジstats保存
  const handleSubmitQuizResult = async (
    sessionId: string,
    scorePct: number,
    answersMap: Record<string, number>,
    questions: KnowledgeItem[]
  ) => {
    try {
      // 1. 各問題ナレッジの正答率/回答回数の更新 (refineKnowledge)
      await Promise.all(
        questions.map((q) => {
          const userChoice = answersMap[q.id];
          const isCorrect = userChoice === q.correctAnswer;
          return fetch("/api/refineKnowledge", {
            method: "POST",
            headers: getAiHeaders(),
            body: JSON.stringify({
              uid: currentUser.uid,
              knowledgeId: q.id,
              userResult: {
                correct: isCorrect,
                timeSec: 20,
                confidence: isCorrect ? "○" : "△",
              },
            }),
          });
        })
      );

      // 2. セッションの全体進捗・解答ログの記録 (saveProgress)
      const correctCount = questions.filter((q) => answersMap[q.id] === q.correctAnswer).length;
      await fetch("/api/saveProgress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: currentUser.uid,
          sessionId: sessionId,
          status: scorePct >= 65 ? "done" : "incomplete",
          confidence: scorePct >= 65 ? "○" : "△",
          timeSpentSec: questions.length * 20,
          phase: "3questions_quiz",
          notes: `3問演習解答完了: 得点率 ${scorePct}% (${correctCount}/${questions.length}問正解)`,
        }),
      });

      // 3. 最新データの再取得
      await Promise.all([
        fetchUserProgress(),
        fetchDailyQueue(),
        fetchKnowledge(),
      ]);
    } catch (err) {
      // The answers are already scored on screen; what failed is persisting
      // them, and silently losing a result is exactly what the learner must
      // not be left guessing about.
      notifyError(`解答結果の記録に失敗しました。進捗が保存されていない可能性があります: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Fetch Session Guide (HTML / Visual Diagrams / Mnemonics)
  const handleFetchSessionGuide = async (
    sessionId: string,
    customTheme?: string,
    customDomain?: string,
    customTag?: string,
    forceRegenerate: boolean = false
  ) => {
    // もし customTheme が未定義または引数が少ない場合、ALL_250_SESSIONS から自動検索して補完
    const sessionMeta = ALL_250_SESSIONS.find((s) => s.id === sessionId);
    const theme = customTheme || sessionMeta?.theme || `セッション ${sessionId}`;
    const domain = customDomain || sessionMeta?.domain || "D1";
    const tag = customTag || sessionMeta?.tag || "T01";

    setGuideLoading(true);
    setShowGuideModal(true);
    setActiveGuideData(null);
    try {
      const res = await fetch("/api/generate-session-guide", {
        method: "POST",
        headers: getAiHeaders(),
        body: JSON.stringify({
          sessionId,
          theme,
          domain,
          tag,
          forceRegenerate,
          uid: currentUser.uid,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setActiveGuideData(data.guide);
        fetchKnowledge();
      } else {
        // Without this the modal stays open with activeGuideData=null, which
        // renders as a header and footer around nothing.
        setShowGuideModal(false);
        notifyError(await describeApiError(res, `${sessionId} の解説を生成できませんでした`));
      }
    } catch (err) {
      setShowGuideModal(false);
      notifyError(`${sessionId} の解説生成に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGuideLoading(false);
    }
  };

  // 復習フェーズ用: モーダルを開かずに解説(keyCheckpoints)だけを静かに取得・生成する
  const fetchReviewGuideSilently = async (sessionId: string, theme: string, domain: string, tag: string) => {
    setReviewGuideLoading(true);
    setReviewGuideData(null);
    try {
      const res = await fetch("/api/generate-session-guide", {
        method: "POST",
        headers: getAiHeaders(),
        body: JSON.stringify({ sessionId, theme, domain, tag, uid: currentUser.uid }),
      });
      if (res.ok) {
        const data = await res.json();
        setReviewGuideData(data.guide);
      }
    } catch (err) {
      console.error("Failed to fetch review guide:", err);
    } finally {
      setReviewGuideLoading(false);
    }
  };

  // 復習フェーズ: 「想起した内容を確認する」タップ = ワード一覧を表示するだけ（次フェーズへは進まない）
  const handleConfirmReviewRecall = () => {
    setReviewWordsRevealed(true);
  };

  // 復習フェーズ: 「学習へ進む」タップ = 復習対象を消化完了として進捗保存し、フェーズ2へ進行
  const handleAdvanceFromReview = async () => {
    const finishedSessionId = reviewTargetItem?.sessionId;
    if (finishedSessionId) {
      try {
        await fetch("/api/saveProgress", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            uid: currentUser.uid,
            sessionId: finishedSessionId,
            status: "done",
            confidence: "○",
            timeSpentSec: 180,
            phase: "review_word_check",
            notes: "復習ワード確認（自動フロー）",
          }),
        });
      } catch (err) {
        notifyError(`復習の進捗記録に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const freshQueue = await fetchDailyQueue(targetPace);
    await fetchUserProgress();

    const stillHasReview = freshQueue?.queue.some((item) => item.type === "review" && !(item.isDone || item.status === "done"));
    if (stillHasReview) {
      // 復習A → 復習B... とキュー内の残り復習項目へ連鎖（reviewTargetItemが自動的に次項目を指す）
      setReviewWordsRevealed(false);
      return;
    }

    // 本日の復習ブロックが完了 → 1回だけ完了ログを記録し、以後は本日再表示しない
    try {
      await fetch("/api/saveProgress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: currentUser.uid,
          sessionId: finishedSessionId || activeSessionId,
          status: "done",
          confidence: "○",
          timeSpentSec: 0,
          phase: "review_block_completed",
          notes: "本日の復習ブロック完了",
        }),
      });
      await fetchUserProgress();
    } catch (err) {
      notifyError(`復習ブロック完了の記録に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    }

    // 学習フェーズへ: 本日最初の未完了「新規」セッションへ切り替えて連鎖開始（ボタン操作起点なのでここで解説を開いてよい）
    const nextNew = freshQueue?.queue.find((item) => item.type === "new" && !(item.isDone || item.status === "done"));
    const nextSid = nextNew?.sessionId || activeSessionId;
    if (nextNew) {
      setActiveSessionId(nextNew.sessionId);
      setGenSourceSession(nextNew.sessionId);
    }
    playAlarmSound();
    setTimerPhase("7min_study");
    setSecondsLeft(420);
    setTimerRunning(true);
    triggerDesktopNotification(
      "⏱️ 本日の復習完了！",
      "学習フェーズを開始します。"
    );
    handleFetchSessionGuide(nextSid);
  };

  // 5分チェック完了(進捗保存モーダルを閉じた)後: 本日の次の未完了「新規」セッションへ自動連鎖
  const handleAdvanceToNextSession = () => {
    const nextNew = dailyQueueData?.queue.find((item) => item.type === "new" && !(item.isDone || item.status === "done"));
    if (!nextNew) return;
    setActiveSessionId(nextNew.sessionId);
    setGenSourceSession(nextNew.sessionId);
    setTimerPhase("7min_study");
    setSecondsLeft(420);
    setTimerRunning(true);
    handleFetchSessionGuide(nextNew.sessionId);
  };

  // Milestone Test Handler
  const handleStartMilestoneTest = async (milestone: { id: number; title: string; desc: string; target: string }) => {
    setActiveMilestone(milestone);
    setLoadingMilestoneTest(true);
    setMilestoneAnswers({});
    setMilestoneSubmitted(false);
    setMilestoneScore(null);

    try {
      const res = await fetch("/api/generateMilestoneTest", {
        method: "POST",
        headers: getAiHeaders(),
        body: JSON.stringify({
          milestoneId: milestone.id,
          title: milestone.title,
          desc: milestone.desc,
          numQuestions: 3,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setMilestoneTestData(data);
      } else {
        notifyError(await describeApiError(res, "マイルストーンテストを生成できませんでした"));
      }
    } catch (e) {
      notifyError(`マイルストーンテストの生成に失敗しました: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoadingMilestoneTest(false);
    }
  };

  const handleSubmitMilestoneTest = () => {
    if (!milestoneTestData?.questions) return;
    let correctCount = 0;
    milestoneTestData.questions.forEach((q: any) => {
      if (milestoneAnswers[q.id] === q.correctAnswer) {
        correctCount++;
      }
    });
    const scorePct = Math.round((correctCount / milestoneTestData.questions.length) * 100);
    setMilestoneScore(scorePct);
    setMilestoneSubmitted(true);
  };


  // Fetch Progress & Study Logs (with LocalStorage Auto-Backup & Auto-Restore)
  const fetchUserProgress = async () => {
    try {
      const res = await fetch("/api/getProgress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: currentUser.uid }),
      });
      if (res.ok) {
        const data = await res.json();
        const serverProgress = data.progress || {};
        const serverLogs = data.recentLogs || [];

        const hasProgress = Object.keys(serverProgress).length > 0;
        const hasLogs = serverLogs.length > 0;

        if (hasProgress || hasLogs) {
          setSessionProgressMap(serverProgress);
          setRecentStudyLogs(serverLogs);
          // LocalStorage に自動バックアップ保存
          try {
            localStorage.setItem(
              "saa_user_progress_backup_v2",
              JSON.stringify({ progress: serverProgress, logs: serverLogs })
            );
          } catch (e) {
            console.warn("Failed to backup user progress to localStorage:", e);
          }
        } else {
          // サーバー側の進捗が空の場合（再起動・バージョンアップ後）、LocalStorage から自動復元
          const localBackup = localStorage.getItem("saa_user_progress_backup_v2");
          if (localBackup) {
            try {
              const parsed = JSON.parse(localBackup);
              if (parsed.progress || parsed.logs) {
                console.log("[AutoRestore] Restoring user progress from localStorage...");
                const restProgress = parsed.progress || {};
                const restLogs = parsed.logs || [];
                setSessionProgressMap(restProgress);
                setRecentStudyLogs(restLogs);

                // サーバー側へ復元インポート
                const progressEntries = Object.entries(restProgress);
                await fetch("/api/importAllData", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    progress: progressEntries,
                    logs: restLogs,
                  }),
                });
              }
            } catch (err) {
              console.warn("Auto-restore user progress failed:", err);
            }
          } else {
            setSessionProgressMap({});
            setRecentStudyLogs([]);
          }
        }
      }
    } catch (e) {
      console.error("Failed to fetch user progress:", e);
      // 通信エラー時も LocalStorage キャッシュを利用
      const localBackup = localStorage.getItem("saa_user_progress_backup_v2");
      if (localBackup) {
        try {
          const parsed = JSON.parse(localBackup);
          setSessionProgressMap(parsed.progress || {});
          setRecentStudyLogs(parsed.logs || []);
        } catch (_) {}
      }
    }
  };

  // Fetch A4 Queue & A5 Streak/Heatmap (supports targetPace & forceRegenerate parameters)
  const fetchDailyQueue = async (pace = targetPace, forceRegenerate = false): Promise<DailyQueueData | null> => {
    setLoadingQueue(true);
    try {
      const res = await fetch("/api/generateSessionQueue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: currentUser.uid, targetPace: pace, forceRegenerate }),
      });
      if (res.ok) {
        const data = await res.json();
        setDailyQueueData(data);
        try {
          localStorage.setItem("saa_daily_queue_backup_v2", JSON.stringify(data));
        } catch (_) {}
        return data;
      }
      return null;
    } catch (e) {
      console.error("Failed to fetch session queue:", e);
      const localQueue = localStorage.getItem("saa_daily_queue_backup_v2");
      if (localQueue) {
        try {
          const parsed = JSON.parse(localQueue);
          setDailyQueueData(parsed);
          return parsed;
        } catch (_) {}
      }
      return null;
    } finally {
      setLoadingQueue(false);
    }
  };

  useEffect(() => {
    fetchUserProgress();
    fetchDailyQueue(targetPace);
  }, [currentUser.uid, targetPace]);

  // ---- 今日の分をまとめて事前生成（サーバー側バックグラウンドジョブ） ----
  // 実体はサーバーで走るので、タブを閉じてもリロードしても止まらない。
  // ここが持つのは「今どうなっているか」の表示だけ。
  const [prepJob, setPrepJob] = useState<PrepJob | null>(null);
  const [prepBudget, setPrepBudget] = useState<ThrottleSnapshot | null>(null);
  const [prepStarting, setPrepStarting] = useState<boolean>(false);

  const applyPrepResponse = (data: PrepJobResponse) => {
    setPrepJob(data.job);
    setPrepBudget(data.budget);
  };

  const fetchPrepStatus = async (): Promise<PrepJob | null> => {
    try {
      const res = await fetch(`/api/prepareDailyContentStatus?uid=${encodeURIComponent(currentUser.uid)}`);
      if (!res.ok) return null;
      const data: PrepJobResponse = await res.json();
      applyPrepResponse(data);
      return data.job;
    } catch (err) {
      // Polling failures are not worth a banner -- the next tick retries, and
      // the job keeps running server-side regardless.
      console.warn("Failed to poll daily preparation status:", err);
      return null;
    }
  };

  // リロード後や別タブで開き直したときに、実行中のジョブを拾い直す
  useEffect(() => {
    fetchPrepStatus();
  }, [currentUser.uid]);

  // 実行中のあいだだけポーリングする
  useEffect(() => {
    if (prepJob?.status !== "running") return;
    const interval = setInterval(async () => {
      const job = await fetchPrepStatus();
      if (job && job.status !== "running") {
        // 生成された解説・問題を一覧へ反映
        fetchKnowledge();
      }
    }, 2500);
    return () => clearInterval(interval);
  }, [prepJob?.status, prepJob?.id]);

  const handleStartPrepareDaily = async () => {
    setPrepStarting(true);
    try {
      const res = await fetch("/api/prepareDailyContent", {
        method: "POST",
        headers: getAiHeaders(),
        body: JSON.stringify({ uid: currentUser.uid, targetPace }),
      });
      if (!res.ok) {
        notifyError(await describeApiError(res, "今日の分の一括生成を開始できませんでした"));
        return;
      }
      const data: PrepJobResponse = await res.json();
      applyPrepResponse(data);
      if (!data.job && data.message) {
        // 作るものが無い場合。ジョブは作られないので、その理由をそのまま出す。
        notifyError(data.message);
      }
    } catch (err) {
      notifyError(`今日の分の一括生成を開始できませんでした: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPrepStarting(false);
    }
  };

  const handleCancelPrepareDaily = async () => {
    try {
      const res = await fetch("/api/cancelPrepareDailyContent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: currentUser.uid }),
      });
      if (!res.ok) {
        notifyError(await describeApiError(res, "一括生成の中断に失敗しました"));
        return;
      }
      applyPrepResponse(await res.json());
    } catch (err) {
      notifyError(`一括生成の中断に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Track whether the main TimerBar card is scrolled into view, so the
  // FloatingTimer only appears once it would otherwise be off-screen.
  useEffect(() => {
    if (mainMode !== "study") return;
    const el = timerBarRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setTimerBarInView(entry.isIntersecting),
      { threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [mainMode]);

  // Scroll to TimerBar once studyモードへの切り替えが反映された後 (handleSelectSession用)
  useEffect(() => {
    if (mainMode === "study" && pendingScrollToTimerRef.current) {
      pendingScrollToTimerRef.current = false;
      requestAnimationFrame(() => {
        timerBarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [mainMode]);

  // Timer Tick Effect (A3)
  // The updater is pure. It used to call handlePhaseAutoSwitch() from inside
  // setSecondsLeft, but a state updater must have no side effects: React 19's
  // StrictMode invokes updaters twice, so in development the alarm sounded
  // twice, /api/saveProgress was POSTed twice (duplicating the study log),
  // the desktop notification fired twice and the AI guide was generated twice
  // (paying for the call twice).
  useEffect(() => {
    if (!timerRunning) return;
    const interval = setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [timerRunning]);

  // Phase transition is driven by observing the clock reaching zero, not by the
  // tick itself.
  const phaseCompletionKeyRef = useRef<string>("");
  useEffect(() => {
    if (secondsLeft > 0) {
      // Clock has time on it again -- re-arm for the next completion.
      phaseCompletionKeyRef.current = "";
      return;
    }
    if (!timerRunning) return;

    // StrictMode mounts effects twice, and handlePhaseAutoSwitch's
    // setTimerRunning(false) has not been applied yet on the second pass, so
    // guard on the transition itself rather than relying on state.
    const key = `${activeSessionId}:${timerPhase}`;
    if (phaseCompletionKeyRef.current === key) return;
    phaseCompletionKeyRef.current = key;

    handlePhaseAutoSwitch();
  }, [secondsLeft, timerRunning, timerPhase, activeSessionId]);

  // Automatic Phase Switch (A3)
  // タイマー満了 or 「スキップ」ボタンで呼ばれる: どちらも明示的な操作起点のため、
  // 次フェーズの解説/クイズをここで直接開いてよい（ページ読み込み時の受動的な自動オープンはしない）
  const handlePhaseAutoSwitch = () => {
    setTimerRunning(false);
    playAlarmSound();
    setShowGuideModal(false);
    setShowQuizModal(false);

    if (timerPhase === "3min_review") {
      setTimerPhase("7min_study");
      setSecondsLeft(420);
      autoRecordPhaseLog("3min_review_done");
      triggerDesktopNotification(
        "⏱️ 3分復習フェーズ終了！",
        "次は7分間のインプット学習フェーズ（公式ドキュメント・1概念1図作成）を開始してください。"
      );
      handleFetchSessionGuide(activeSessionId);
    } else if (timerPhase === "7min_study") {
      setTimerPhase("5min_check");
      setSecondsLeft(300);
      autoRecordPhaseLog("7min_study_done");
      triggerDesktopNotification(
        "⏱️ 7分インプット学習終了！",
        "次は5分間のアウトプット（3問演習・自己評価）フェーズです。"
      );
      handleOpenProblemForSession(activeSessionId);
    } else if (timerPhase === "5min_check") {
      autoRecordPhaseLog("15min_cycle_completed");
      chainOnProgressModalCloseRef.current = true;
      setShowProgressSaveModal(true);
      triggerDesktopNotification(
        "🎉 15分学習サイクル達成！",
        "15分サイクルを完遂しました！学習内容のメモと理解度を記録しましょう。"
      );
    }
  };

  const autoRecordPhaseLog = async (phaseTag: string) => {
    try {
      await fetch("/api/saveProgress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: currentUser.uid,
          sessionId: activeSessionId,
          status: "incomplete",
          confidence: "○",
          timeSpentSec: PHASE_DURATIONS[timerPhase],
          phase: phaseTag,
        }),
      });
      fetchUserProgress();
    } catch (err) {
      // A dropped phase log leaves a gap in the heatmap and can break the
      // streak, so it must not fail quietly.
      notifyError(`学習ログ (${phaseTag}) の記録に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Manual Phase Switch
  // フェーズタブの手動クリック起点（明示的な操作）: 対象フェーズの解説/クイズをその場で開く
  const switchPhase = (phase: "3min_review" | "7min_study" | "5min_check") => {
    setTimerPhase(phase);
    setSecondsLeft(PHASE_DURATIONS[phase]);
    setTimerRunning(false);
    setShowGuideModal(false);
    setShowQuizModal(false);
    if (phase === "7min_study") {
      handleFetchSessionGuide(activeSessionId);
    } else if (phase === "5min_check") {
      handleOpenProblemForSession(activeSessionId);
    }
  };

  // Select Session (タイマーは自動起動せず、手動開始にする)
  const handleSelectSession = (sid: string) => {
    setActiveSessionId(sid);
    setTimerPhase("3min_review");
    setSecondsLeft(180);
    setTimerRunning(false); // タイマー自動起動しないように変更
    setGenSourceSession(sid);
    if (mainMode !== "study") {
      // TimerBarはstudyモードでしかDOMに存在しないため、切り替え後にスクロールする
      pendingScrollToTimerRef.current = true;
      setMainMode("study");
    } else {
      timerBarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // Start 7-Min Input Study Timer without closing modal
  const handleStartStudyTimer = (sid: string) => {
    setActiveSessionId(sid);
    setTimerPhase("7min_study");
    setSecondsLeft(420); // 7分 (420秒)
    setTimerRunning(true);
    setGenSourceSession(sid);
  };

  // Open Problem for a specific Session ID (Auto-fetches existing or generates 3 new problems)
  const handleOpenProblemForSession = (sessionId: string) => {
    handleFetchSessionQuiz(sessionId);
  };

  // 15分サイクル自動化 1: 復習フェーズに入ったら、復習対象セッションが変わったタイミングで
  // ワード表示状態をリセットし、裏で解説(keyCheckpoints)を静かに取得・生成しておく
  useEffect(() => {
    if (mainMode !== "study" || timerPhase !== "3min_review") return;
    const key = reviewTargetItem?.sessionId || "";
    if (!key || lastReviewSessionKeyRef.current === key) return;
    lastReviewSessionKeyRef.current = key;
    setReviewWordsRevealed(false);
    if (reviewTargetItem) {
      fetchReviewGuideSilently(reviewTargetItem.sessionId, reviewTargetItem.theme, reviewTargetItem.domain, reviewTargetItem.tag);
    }
  }, [mainMode, timerPhase, reviewTargetItem]);

  // ボタン操作でのみ呼ばれる: 学習フェーズの解説を読み終えた → チェックフェーズへ進み、クイズを開く
  const handleAdvanceFromStudyPhase = () => {
    setShowGuideModal(false);
    setTimerRunning(false);
    playAlarmSound();
    setTimerPhase("5min_check");
    setSecondsLeft(300);
    autoRecordPhaseLog("7min_study_done");
    triggerDesktopNotification(
      "⏱️ 7分インプット学習終了！",
      "次は5分間のアウトプット（3問演習・自己評価）フェーズです。"
    );
    handleOpenProblemForSession(activeSessionId);
  };

  // ボタン操作でのみ呼ばれる: チェックフェーズのクイズが終わった → 進捗保存モーダルへ
  const handleAdvanceFromQuizPhase = () => {
    setShowQuizModal(false);
    setTimerRunning(false);
    playAlarmSound();
    autoRecordPhaseLog("15min_cycle_completed");
    chainOnProgressModalCloseRef.current = true;
    setShowProgressSaveModal(true);
    triggerDesktopNotification(
      "🎉 15分学習サイクル達成！",
      "15分サイクルを完遂しました！学習内容のメモと理解度を記録しましょう。"
    );
  };

  // ボタン操作でのみ呼ばれる: 本日の復習項目が無い場合に「学習へ進む」を押した時の遷移
  const handleStartStudyDirectly = () => {
    const sid = nextPendingNewItem?.sessionId || activeSessionId;
    if (nextPendingNewItem && activeSessionId !== nextPendingNewItem.sessionId) {
      setActiveSessionId(nextPendingNewItem.sessionId);
      setGenSourceSession(nextPendingNewItem.sessionId);
    }
    setTimerRunning(false);
    setTimerPhase("7min_study");
    setSecondsLeft(420);
    handleFetchSessionGuide(sid);
  };

  // Save Progress Final
  const handleSaveProgressSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProgress(true);
    try {
      const spentTotal = elapsedCycleSeconds(timerPhase, secondsLeft);
      const res = await fetch("/api/saveProgress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: currentUser.uid,
          sessionId: activeSessionId,
          status: saveStatusVal,
          confidence: saveConfidence,
          // No `|| 900` fallback: 0 seconds means 0 seconds.
          timeSpentSec: spentTotal,
          phase: "session_completed",
          notes: saveNotes,
        }),
      });
      if (res.ok) {
        await fetchUserProgress();
        await fetchDailyQueue();
        setShowProgressSaveModal(false);
        setSaveNotes("");
        // 15分サイクル完了(チェックフェーズ経由)による保存の場合のみ、次の未完了セッションへ連鎖する
        if (chainOnProgressModalCloseRef.current) {
          chainOnProgressModalCloseRef.current = false;
          handleAdvanceToNextSession();
        }
      } else {
        // The modal deliberately stays open so the notes are not lost, but the
        // user has to be told why it did not close.
        notifyError(await describeApiError(res, "進捗の保存に失敗しました"));
      }
    } catch (err) {
      notifyError(`進捗の保存に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingProgress(false);
    }
  };

  // Fetch / Search Knowledge Items (With LocalStorage auto-backup & auto-restore)
  const fetchKnowledge = async (query = searchQuery) => {
    setLoading(true);
    try {
      const res = await fetch("/api/searchKnowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: currentUser.uid,
          query: query,
          filters: {
            domain: selectedDomain || undefined,
            tags: selectedTag ? [selectedTag] : undefined,
          },
          sort: sortOrder,
          topK: 100
        }),
      });
      const data = await res.json();
      if (data.results && Array.isArray(data.results)) {
        if (data.results.length > 0) {
          setKnowledgeList(data.results);
          // サーバーにデータがある場合は localStorage に自動同期バックアップ
          try {
            localStorage.setItem("saa_knowledge_backup_v2", JSON.stringify(data.results));
          } catch (e) {
            console.warn("Failed to update localStorage backup:", e);
          }
        } else {
          // サーバーが0件の場合（バージョンアップやサーバー再起動後）、localStorage のバックアップから自動復元を試みる
          const localCache = localStorage.getItem("saa_knowledge_backup_v2");
          if (localCache) {
            try {
              const items: KnowledgeItem[] = JSON.parse(localCache);
              if (Array.isArray(items) && items.length > 0) {
                console.log(`[AutoRestore] Restoring ${items.length} items to server from localStorage...`);
                const formattedEntries = items.map((item) => [item.id, item]);
                const importRes = await fetch("/api/importAllData", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ knowledge: formattedEntries }),
                });
                if (importRes.ok) {
                  setAuthNotification(`🎉 自動復元完了: ブラウザローカル保存データから ${items.length}件のナレッジを自動復旧しました！`);
                  setTimeout(() => setAuthNotification(null), 6000);
                  // 復元後にもう一度取得
                  const retryRes = await fetch("/api/searchKnowledge", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      uid: currentUser.uid,
                      query: "",
                      topK: 100
                    }),
                  });
                  const retryData = await retryRes.json();
                  if (retryData.results) {
                    setKnowledgeList(retryData.results);
                  }
                  return;
                }
              }
            } catch (err) {
              console.warn("Auto-restore from localStorage failed:", err);
            }
          }
          setKnowledgeList([]);
        }
      }
    } catch (err) {
      // The list keeps showing the previous results, so say so rather than
      // letting stale data pass for fresh.
      notifyError(`ナレッジの取得に失敗しました (表示は前回の内容のままです): ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchKnowledge();
  }, [selectedDomain, selectedTag, sortOrder, currentUser.uid]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchKnowledge(searchQuery);
  };

  // Generate Knowledge Call
  const handleGenerate = async () => {
    setGenerating(true);
    setGenDraft(null);
    setSaveStatus(null);
    try {
      const res = await fetch("/api/generateKnowledge", {
        method: "POST",
        headers: getAiHeaders(),
        body: JSON.stringify({
          topic: genTopic,
          domain: genDomain,
          tags: genTags,
          difficulty: genDifficulty,
          sourceSession: genSourceSession,
        }),
      });
      if (!res.ok) {
        notifyError(await describeApiError(res, "問題の生成に失敗しました"));
        return;
      }
      const data = await res.json();
      if (data.problem) {
        setGenDraft(data);
      } else {
        notifyError("問題の生成に失敗しました: 応答に problem が含まれていません");
      }
    } catch (err) {
      notifyError(`問題の生成に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGenerating(false);
    }
  };

  // Save Knowledge Call
  const handleSaveDraft = async () => {
    if (!generatedDraft) return;
    setSaveStatus(null);
    try {
      const res = await fetch("/api/saveKnowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: currentUser.uid,
          problem: generatedDraft.problem,
          embedding: generatedDraft.embedding,
          // Forwarded so the server stores how the vector was produced; without
          // it the document would be labelled "dummy" and never compare against
          // real embeddings.
          embeddingKind: generatedDraft.embeddingKind,
          domain: genDomain,
          tags: genTags,
          difficulty: genDifficulty,
          sourceSession: genSourceSession,
        }),
      });
      const data = await res.json();
      if (res.status === 409) {
        setSaveStatus({ duplicate: true, message: data.message });
      } else {
        setSaveStatus({
          duplicate: false,
          warning: data.warning,
          knowledgeId: data.knowledgeId,
        });
        fetchKnowledge();
      }
    } catch (err) {
      notifyError(`ナレッジの保存に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Submit Answer & Trigger Refine
  const handleSubmitAnswer = async () => {
    if (!activeSolveItem || userChoice === null) return;
    setRefining(true);
    setRefineResult(null);

    const isCorrect = userChoice === activeSolveItem.correctAnswer;

    try {
      const res = await fetch("/api/refineKnowledge", {
        method: "POST",
        headers: getAiHeaders(),
        body: JSON.stringify({
          uid: currentUser.uid,
          knowledgeId: activeSolveItem.id,
          userResult: {
            correct: isCorrect,
            timeSec: answerTime,
            confidence: userConfidence,
          },
        }),
      });
      if (!res.ok) {
        notifyError(await describeApiError(res, "解答結果の記録に失敗しました"));
        return;
      }
      const data = await res.json();
      setRefineResult(data);
      fetchKnowledge();
    } catch (err) {
      notifyError(`解答結果の記録に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRefining(false);
    }
  };

  const toggleAnswer = (id: string) => {
    setExpandedAnswers((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Stats calculation
  const totalItems = knowledgeList.length;
  const avgRate = totalItems > 0
    ? Math.round(
        (knowledgeList.reduce((acc, cur) => acc + (cur.stats?.correctRate || 0), 0) / totalItems) * 100
      )
    : 0;

  const handleMobileNavSelect = (target: "study" | "solve" | "analytics" | "manage") => {
    if (target === "study") {
      setMainMode("study");
    } else if (target === "solve") {
      setMainMode("manage");
      setActiveTab("solve");
    } else if (target === "analytics") {
      setMainMode("manage");
      setActiveTab("analytics");
    } else if (target === "manage") {
      setMainMode("manage");
      setActiveTab("explorer");
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Export All Data (JSON Backup Download)
  const handleExportAllData = async () => {
    try {
      const res = await fetch("/api/exportAllData");
      if (!res.ok) throw new Error("Export failed");
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `saa_c03_knowledge_backup_${todayJst()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setAuthNotification("進捗・ナレッジデータをJSONファイルとしてダウンロード保存しました！");
      setTimeout(() => setAuthNotification(null), 4000);
    } catch (err) {
      console.error("Failed to export data:", err);
      alert("データのバックアップ出力に失敗しました。");
    }
  };

  // Import All Data (JSON Restoration Upload)
  const handleImportAllData = async (file: File) => {
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      if (!json || (!json.knowledge && !json.progress)) {
        alert("無効なバックアップJSONファイルです。");
        return;
      }
      const res = await fetch("/api/importAllData", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(json),
      });
      if (!res.ok) throw new Error("Import failed");
      const result = await res.json();
      fetchKnowledge();
      fetchUserProgress();
      fetchDailyQueue(targetPace);
      setAuthNotification(`バックアップからデータ復元完了！ (${result.knowledgeCount || 0}件のナレッジ, ${result.progressCount || 0}件の進捗)`);
      setTimeout(() => setAuthNotification(null), 5000);
    } catch (err) {
      console.error("Failed to import data:", err);
      alert("データの復元に失敗しました。正しいJSONファイルかご確認ください。");
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      {/* Header Bar Component */}
      <Header
        currentUser={currentUser}
        authNotification={authNotification}
        errorNotification={appError}
        onDismissError={() => setAppError(null)}
        onExportData={handleExportAllData}
        onImportData={handleImportAllData}
        onOpenAiSettings={() => setShowAiSettingsModal(true)}
      />

      {/* Floating Top / Mode Switch Jump Button */}
      <ScrollToTopButton />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6 pb-32 md:pb-8">
        {/* 2-Main Mode Navigation Tabs */}
        <ModeTabs
          mainMode={mainMode}
          setMainMode={setMainMode}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
        />

        {/* Modal: A2 Progress Save Modal */}
        <ProgressSaveModal
          showProgressSaveModal={showProgressSaveModal}
          setShowProgressSaveModal={setShowProgressSaveModal}
          activeSessionId={activeSessionId}
          saveStatusVal={saveStatusVal}
          setSaveStatusVal={setSaveStatusVal}
          saveConfidence={saveConfidence}
          setSaveConfidence={setSaveConfidence}
          saveNotes={saveNotes}
          setSaveNotes={setSaveNotes}
          handleSaveProgressSubmit={handleSaveProgressSubmit}
          savingProgress={savingProgress}
          uid={currentUser.uid}
        />

        {/* MODE 1: 15-Minute Study Cycle Sections */}
        {mainMode === "study" && (
          <div className="space-y-6 animate-fadeIn">
            {/* 今日の学習: フェーズ自動化(復習ワード/AI解説/クイズ)を統合したタイマー+今日のキュー */}
            <div ref={timerBarRef}>
              <TodayStudyPanel
                activeSessionId={activeSessionId}
                sessionProgressMap={sessionProgressMap}
                timerPhase={timerPhase}
                switchPhase={switchPhase}
                secondsLeft={secondsLeft}
                timerRunning={timerRunning}
                setTimerRunning={setTimerRunning}
                handlePhaseAutoSwitch={handlePhaseAutoSwitch}
                soundEnabled={soundEnabled}
                setSoundEnabled={setSoundEnabled}
                notificationPermission={notificationPermission}
                requestNotificationPermission={requestNotificationPermission}
                setShowProgressSaveModal={(show: boolean) => {
                  // 手動で開いた場合は「完了による連鎖」フラグを必ずクリアしておく
                  if (show) chainOnProgressModalCloseRef.current = false;
                  setShowProgressSaveModal(show);
                }}
                guideLoading={guideLoading}
                showGuideModal={showGuideModal}
                handleFetchSessionGuide={handleFetchSessionGuide}
                loadingQuiz={loadingQuiz}
                showQuizModal={showQuizModal}
                handleOpenProblemForSession={handleOpenProblemForSession}
                reviewTargetItem={reviewTargetItem}
                reviewGuideData={reviewGuideData}
                reviewGuideLoading={reviewGuideLoading}
                reviewWordsRevealed={reviewWordsRevealed}
                onConfirmReviewRecall={handleConfirmReviewRecall}
                onAdvanceFromReview={handleAdvanceFromReview}
                onStartStudyDirectly={handleStartStudyDirectly}
                allTodayDone={allTodayDone}
                dailyQueueData={dailyQueueData}
                targetPace={targetPace}
                setTargetPace={setTargetPace}
                fetchDailyQueue={fetchDailyQueue}
                loadingQueue={loadingQueue}
                handleSelectSession={handleSelectSession}
                prepJob={prepJob}
                prepBudget={prepBudget}
                prepStarting={prepStarting}
                onStartPrepareDaily={handleStartPrepareDaily}
                onCancelPrepareDaily={handleCancelPrepareDaily}
              />
            </div>

            {/* A5 継続支援 (ストリーク & GitHub草風ヒートマップ) */}
            <StreakSection
              dailyQueueData={dailyQueueData}
              currentUser={currentUser}
              recentStudyLogs={recentStudyLogs}
            />
          </div>
        )}

        {/* Modal: B3 中間テスト Gemini生成・受験モーダル */}
        {activeMilestone && (
          <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-slate-900 border border-amber-500/50 rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-5 my-8">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Award className="w-5 h-5 text-amber-400" />
                  <div>
                    <h3 className="text-base font-bold text-white">
                      マイルストーン中間テスト {activeMilestone.title}
                    </h3>
                    <p className="text-xs text-slate-400">{activeMilestone.desc}</p>
                  </div>
                </div>
                <button
                  onClick={() => setActiveMilestone(null)}
                  className="text-slate-400 hover:text-white text-xs px-2 py-1 bg-slate-800 rounded"
                >
                  ✕ 閉じる
                </button>
              </div>

              {loadingMilestoneTest ? (
                <div className="py-12 text-center space-y-3">
                  <RefreshCw className="w-8 h-8 text-amber-400 animate-spin mx-auto" />
                  <p className="text-sm font-bold text-slate-200">
                    Gemini 2.0 Flash が未出題の新問題を自動生成中...
                  </p>
                  <p className="text-xs text-slate-400">
                    SAA-C03本番試験の最新問題傾向を反映しています
                  </p>
                </div>
              ) : milestoneTestData?.questions ? (
                <div className="space-y-6">
                  {/* AI Generated Badge */}
                  <div className="flex items-center justify-between text-xs bg-amber-950/50 border border-amber-800 p-2.5 rounded-xl">
                    <span className="text-amber-300 font-semibold flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      Gemini 2.0 Flash 出題: 3問テスト
                    </span>
                    {milestoneSubmitted && milestoneScore !== null && (
                      <span className={`font-mono font-black text-sm px-3 py-1 rounded-lg ${
                        milestoneScore >= 65 ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"
                      }`}>
                        得点: {milestoneScore}% ({milestoneScore >= 65 ? "合格レベル" : "要復習"})
                      </span>
                    )}
                  </div>

                  {/* Question List */}
                  <div className="space-y-5 max-h-[60vh] overflow-y-auto pr-2">
                    {milestoneTestData.questions.map((q: any, qIdx: number) => (
                      <div key={q.id || qIdx} className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-3">
                        <div className="font-bold text-xs text-slate-200 leading-relaxed">
                          問{qIdx + 1}. {q.question}
                        </div>

                        {/* Choices */}
                        <div className="space-y-2">
                          {q.choices.map((c: string, cIdx: number) => {
                            const isSelected = milestoneAnswers[q.id] === cIdx;
                            const isCorrect = q.correctAnswer === cIdx;

                            let choiceStyle = "bg-slate-900 border-slate-800 hover:border-slate-700 text-slate-300";
                            if (isSelected) {
                              choiceStyle = "bg-indigo-950 border-indigo-500 text-white font-semibold";
                            }
                            if (milestoneSubmitted) {
                              if (isCorrect) choiceStyle = "bg-emerald-950/80 border-emerald-500 text-emerald-200 font-bold";
                              else if (isSelected && !isCorrect) choiceStyle = "bg-rose-950/80 border-rose-500 text-rose-200";
                            }

                            return (
                              <button
                                key={cIdx}
                                type="button"
                                disabled={milestoneSubmitted}
                                onClick={() => setMilestoneAnswers((prev) => ({ ...prev, [q.id]: cIdx }))}
                                className={`w-full text-left p-2.5 rounded-lg border text-xs transition flex items-start gap-2 ${choiceStyle}`}
                              >
                                <span className="font-mono text-[11px] opacity-70">[{cIdx}]</span>
                                <span>{c}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Explanation on Submission */}
                        {milestoneSubmitted && (
                          <div className="mt-3 p-3 bg-slate-900 rounded-lg border border-slate-800 space-y-2 text-xs">
                            <div className="text-emerald-400 font-bold flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              正解: 選択肢 [{q.correctAnswer}]
                            </div>
                            <div className="text-slate-300">{q.explanation}</div>
                            {q.trapNote && (
                              <div className="bg-amber-950/40 border border-amber-800/60 p-2 rounded text-amber-300 text-[11px]">
                                💡 SAA Trap注意: {q.trapNote}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                    <button
                      onClick={() => handleStartMilestoneTest(activeMilestone)}
                      className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      別の新問題を全問リトライ
                    </button>

                    {!milestoneSubmitted ? (
                      <button
                        onClick={handleSubmitMilestoneTest}
                        disabled={Object.keys(milestoneAnswers).length === 0}
                        className="bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-bold px-5 py-2 rounded-xl text-xs transition shadow-lg shadow-amber-900/50"
                      >
                        採点する
                      </button>
                    ) : (
                      <button
                        onClick={() => setActiveMilestone(null)}
                        className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-5 py-2 rounded-xl text-xs transition"
                      >
                        完了して閉じる
                      </button>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {/* Banner: 5 Step Loop Explanation (管理モード専用) */}
        {mainMode === "manage" && (
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-wrap gap-4 items-center justify-between shadow-inner">
            <div className="flex items-center gap-3">
              <Sparkles className="w-5 h-5 text-amber-400 shrink-0" />
              <div className="text-xs text-slate-300">
                <span className="font-semibold text-white">ナレッジ蓄積の5ステップ実装確認: </span>
                <span className="text-blue-400 font-mono">1.生成</span> ➔{" "}
                <span className="text-indigo-400 font-mono">2.Embedding化</span> ➔{" "}
                <span className="text-emerald-400 font-mono">3.重複チェック</span> ➔{" "}
                <span className="text-amber-400 font-mono">4.保存</span> ➔{" "}
                <span className="text-purple-400 font-mono">5.精錬</span>
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <div className="bg-slate-800 px-3 py-1 rounded-lg border border-slate-700">
                総蓄積数: <span className="font-bold text-blue-400 font-mono text-sm">{totalItems}問</span>
              </div>
              <div className="bg-slate-800 px-3 py-1 rounded-lg border border-slate-700">
                平均正答率: <span className="font-bold text-emerald-400 font-mono text-sm">{avgRate}%</span>
              </div>
            </div>
          </div>
        )}

        {/* TAB 1: KNOWLEDGE EXPLORER */}
        {mainMode === "manage" && activeTab === "explorer" && (
          <div className="space-y-6">
            {/* Search & Filters */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4 shadow-lg">
              <form onSubmit={handleSearchSubmit} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="自然文クエリ入力 (例: 「WAFが必要なロードバランサーは？」「KMSの監査ログ」)..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition"
                >
                  <Search className="w-3.5 h-3.5" />
                  ベクトル検索
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-800/80 text-xs text-slate-300">
                <div className="flex items-center gap-1.5 text-slate-400">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>フィルタ:</span>
                </div>

                {/* Domain filter */}
                <select
                  value={selectedDomain}
                  onChange={(e) => setSelectedDomain(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
                >
                  <option value="">全ドメイン (D1-D4)</option>
                  <option value="D1">D1: 安全 (30%)</option>
                  <option value="D2">D2: 回復力 (26%)</option>
                  <option value="D3">D3: 高性能 (24%)</option>
                  <option value="D4">D4: コスト (20%)</option>
                </select>

                {/* Tag filter */}
                <select
                  value={selectedTag}
                  onChange={(e) => setSelectedTag(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none max-w-[180px]"
                >
                  <option value="">全タグ (T01-T14)</option>
                  {SAA_TAGS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id}: {t.name}
                    </option>
                  ))}
                </select>

                {/* Type Filter (All / Problem / Guide) */}
                <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setTypeFilter("all")}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                      typeFilter === "all" ? "bg-slate-800 text-white shadow-sm" : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    すべて
                  </button>
                  <button
                    type="button"
                    onClick={() => setTypeFilter("problem")}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition flex items-center gap-1 ${
                      typeFilter === "problem" ? "bg-blue-950 border border-blue-700/60 text-blue-300 shadow-sm" : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <HelpCircle className="w-3 h-3 text-blue-400" />
                    <span>問題</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTypeFilter("guide")}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition flex items-center gap-1 ${
                      typeFilter === "guide" ? "bg-amber-950 border border-amber-700/60 text-amber-300 shadow-sm" : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <BookOpen className="w-3 h-3 text-amber-400" />
                    <span>AI直感解説</span>
                  </button>
                </div>

                {/* Bookmark filter toggle button */}
                <button
                  type="button"
                  onClick={() => setOnlyBookmarked(!onlyBookmarked)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition flex items-center gap-1.5 ${
                    onlyBookmarked
                      ? "bg-amber-950 border-amber-500 text-amber-300 shadow"
                      : "bg-slate-950 border-slate-700 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {onlyBookmarked ? <BookmarkCheck className="w-3.5 h-3.5 text-amber-400 fill-amber-400/20" /> : <Bookmark className="w-3.5 h-3.5" />}
                  <span>🚩 見直しフラグ付きのみ</span>
                </button>

                {/* Random Quiz Start Button */}
                <button
                  type="button"
                  onClick={() => setShowRandomQuizModal(true)}
                  className="px-3.5 py-1.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-xs rounded-lg transition shadow-md flex items-center gap-1.5 active:scale-95"
                  title="現在の検索結果・フィルター条件から問題をランダム抽出して連続演習します"
                >
                  <Shuffle className="w-3.5 h-3.5 text-indigo-200 animate-pulse" />
                  <span>🎲 検索結果からランダム出題</span>
                </button>

                {/* Sort order */}
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none ml-auto"
                >
                  <option value="similarity">類似度が高い順</option>
                  <option value="correctRateAsc">正答率が低い順 (苦手優先)</option>
                  <option value="newest">作成日時が新しい順</option>
                </select>
              </div>

              {/* Data Export & Vector Search HNSW Toolbar (Step 3) */}
              <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                {/* Export Buttons Group */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-400 flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>データ出力:</span>
                  </span>

                  <button
                    type="button"
                    onClick={() => handleExportJSON(knowledgeList)}
                    className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg text-slate-200 font-bold flex items-center gap-1.5 transition"
                    title="メタデータ・品質情報を含む完全JSONを出力"
                  >
                    <FileJson className="w-3.5 h-3.5 text-blue-400" />
                    <span>JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportCSV(knowledgeList)}
                    className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg text-slate-200 font-bold flex items-center gap-1.5 transition"
                    title="ExcelやGoogleスプレッドシート用CSV出力 (BOM付き)"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                    <span>CSV</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportAnki(knowledgeList)}
                    className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg text-slate-200 font-bold flex items-center gap-1.5 transition"
                    title="暗記アプリ Anki 互換用 TSVカードを出力"
                  >
                    <Layers className="w-3.5 h-3.5 text-amber-400" />
                    <span>Anki用TSV</span>
                  </button>
                </div>

                {/* Firestore Native Vector Search Status Badge & Engine Toggle */}
                <div className="flex items-center gap-2 bg-slate-950 p-1.5 px-3 rounded-lg border border-slate-800 text-[11px]">
                  <span className="text-slate-400 flex items-center gap-1">
                    <Zap className="w-3 h-3 text-amber-400" />
                    <span>ベクトル検索エンジン:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setVectorEngineMode(vectorEngineMode === "hnsw" ? "cosine" : "hnsw")}
                    className={`font-mono font-bold px-2 py-0.5 rounded border transition flex items-center gap-1 ${
                      vectorEngineMode === "hnsw"
                        ? "bg-purple-950 border-purple-500 text-purple-300"
                        : "bg-blue-950 border-blue-500 text-blue-300"
                    }`}
                    title="Firestore Vector Search (HNSW Indexing) インデックス検索へ自動拡張可能"
                  >
                    <span>{vectorEngineMode === "hnsw" ? "⚡ Firestore HNSW Vector Index (ネイティブ)" : "🧮 全件コサイン類似度"}</span>
                  </button>
                </div>
              </div>

              {/* Toast notification for exports */}
              {exportNotification && (
                <div className="p-2.5 bg-emerald-950/90 border border-emerald-500/80 rounded-xl text-emerald-200 text-xs font-bold flex items-center gap-2 animate-fadeIn">
                  <Sparkles className="w-4 h-4 text-emerald-400 animate-bounce" />
                  <span>{exportNotification}</span>
                </div>
              )}
            </div>

            {/* List of Knowledge Cards */}
            {loading ? (
              <div className="p-12 text-center text-slate-400 text-xs">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-400" />
                検索中... ベクトル類似度スコアを計算しています
              </div>
            ) : knowledgeList.filter((item) => {
                const passBookmark = !onlyBookmarked || bookmarkedIds[item.id];
                const passType = typeFilter === "all" || (typeFilter === "guide" ? item.type === "guide" : item.type !== "guide");
                return passBookmark && passType;
              }).length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center text-slate-400 space-y-3">
                <Database className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-sm font-medium text-slate-300">該当するナレッジが見つかりませんでした。</p>
                <p className="text-xs text-slate-500">
                  {onlyBookmarked ? "見直しフラグ（🚩）の付いた問題はありません。" : "「問題生成 & 保存」タブで新しい問題を蓄積してみましょう。"}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {knowledgeList
                  .filter((item) => {
                    const passBookmark = !onlyBookmarked || bookmarkedIds[item.id];
                    const passType = typeFilter === "all" || (typeFilter === "guide" ? item.type === "guide" : item.type !== "guide");
                    return passBookmark && passType;
                  })
                  .map((item) => {
                  const domainConfig = DOMAIN_INFO[item.domain] || DOMAIN_INFO.D1;
                  const isExpanded = !!expandedAnswers[item.id];
                  const isBookmarked = !!bookmarkedIds[item.id];
                  const isGuideType = item.type === "guide";

                  return (
                    <div
                      key={item.id}
                      className={`bg-slate-900 border rounded-2xl p-5 space-y-4 transition shadow-md ${
                        isGuideType ? "border-amber-800/60 hover:border-amber-600/80" : "border-slate-800 hover:border-slate-700"
                      }`}
                    >
                      {/* Card Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-bold text-slate-400 px-2 py-0.5 rounded bg-slate-950 border border-slate-800">
                            {item.id}
                          </span>

                          {/* Easy Badge (📖 解説 vs 📝 問題) */}
                          {isGuideType ? (
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-700/60 flex items-center gap-1">
                              <BookOpen className="w-3 h-3 text-amber-400" />
                              <span>📖 AI直感解説</span>
                            </span>
                          ) : (
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-950 text-blue-300 border border-blue-700/60 flex items-center gap-1">
                              <HelpCircle className="w-3 h-3 text-blue-400" />
                              <span>📝 問題演習</span>
                            </span>
                          )}

                          <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${domainConfig.lightBg}`}>
                            {domainConfig.label}
                          </span>
                          {item.tags.map((tg) => (
                            <span
                              key={tg}
                              className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700"
                            >
                              {tg}
                            </span>
                          ))}
                          <span className="text-xs text-amber-400 font-mono">
                            {"★".repeat(item.difficulty || 2)}
                          </span>

                          {/* Card level bookmark button */}
                          <button
                            type="button"
                            onClick={() => {
                              setBookmarkedIds((prev) => ({
                                ...prev,
                                [item.id]: !prev[item.id],
                              }));
                            }}
                            className={`px-2 py-0.5 rounded text-[11px] font-bold border transition flex items-center gap-1 ${
                              isBookmarked
                                ? "bg-amber-950 border-amber-500 text-amber-300"
                                : "bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300"
                            }`}
                            title="あとで見直すフラグ"
                          >
                            {isBookmarked ? <BookmarkCheck className="w-3 h-3 text-amber-400 fill-amber-400/20" /> : <Bookmark className="w-3 h-3" />}
                            <span>{isBookmarked ? "見直し🚩" : "フラグ"}</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-2.5 text-xs">
                          {item.similarityScore !== undefined && item.similarityScore > 0 && (
                            <span className="text-emerald-400 font-mono font-semibold bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800/60">
                              類似度: {(item.similarityScore * 100).toFixed(1)}%
                            </span>
                          )}
                          <span className="text-slate-400">出典: {item.sourceSession || "S001"}</span>
                          <span className="text-slate-400 font-mono">v{item.quality?.version || 1}</span>

                          {/* Delete Knowledge Button */}
                          <button
                            type="button"
                            onClick={() => handleDeleteKnowledge(item.id)}
                            className="p-1 text-slate-500 hover:text-rose-400 hover:bg-rose-950/60 rounded-lg transition border border-transparent hover:border-rose-800/60 ml-1"
                            title="この不要なナレッジ/解説を削除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Question Text */}
                      <div>
                        <p className="text-sm font-medium text-slate-100 leading-relaxed">{item.question}</p>
                      </div>

                      {/* Answer Choices & Toggle Button */}
                      <div className="space-y-2">
                        <button
                          onClick={() => toggleAnswer(item.id)}
                          className="text-xs font-medium text-blue-400 hover:text-blue-300 flex items-center gap-1 bg-blue-950/40 px-3 py-1.5 rounded-lg border border-blue-900/40 transition"
                        >
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          <span>{isExpanded ? "解説・TrapNoteを閉じる" : "答えと詳細解説を見る"}</span>
                        </button>

                        {isExpanded && (
                          <div className="space-y-3 pt-2 animate-fadeIn">
                            {/* Choices list */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                              {item.choices.map((choiceText, idx) => {
                                const isCorrect = idx === item.correctAnswer;
                                return (
                                  <div
                                    key={idx}
                                    className={`p-2.5 rounded-xl border flex items-start gap-2 ${
                                      isCorrect
                                        ? "bg-emerald-950/40 border-emerald-500/50 text-emerald-200"
                                        : "bg-slate-950 border-slate-800 text-slate-400"
                                    }`}
                                  >
                                    <span className={`font-mono font-bold px-1.5 py-0.5 rounded text-[10px] ${
                                      isCorrect ? "bg-emerald-500 text-slate-950" : "bg-slate-800 text-slate-400"
                                    }`}>
                                      {String.fromCharCode(65 + idx)}
                                    </span>
                                    <span className="flex-1">{choiceText}</span>
                                    {isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
                                  </div>
                                );
                              })}
                            </div>

                            {/* Detailed Explanation */}
                            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs leading-relaxed space-y-2">
                              <div className="font-semibold text-blue-400 flex items-center gap-1.5">
                                <Brain className="w-3.5 h-3.5" />
                                <span>正解の理由 & 他が不正解の理由:</span>
                              </div>
                              <MarkdownContent content={item.explanation} className="text-slate-300" />
                            </div>

                            {/* Trap Note */}
                            {item.trapNote && (
                              <div className="bg-amber-950/30 border border-amber-800/40 rounded-xl p-3.5 text-xs text-amber-200 space-y-1">
                                <div className="font-semibold text-amber-400 flex items-center gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  <span>SAA-C03 罠ポイント (TrapNote):</span>
                                </div>
                                <MarkdownContent content={item.trapNote} className="text-amber-100/90" />
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Footer Stats & Solve trigger */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/80 text-xs">
                        <div className="flex items-center gap-4 text-slate-400 font-mono text-[11px]">
                          <div>試行: <span className="text-white font-bold">{item.stats?.attempts || 0}</span>回</div>
                          <div>
                            正答率:{" "}
                            <span className={`font-bold ${
                              (item.stats?.correctRate || 0) < 0.5 ? "text-red-400" : "text-emerald-400"
                            }`}>
                              {Math.round((item.stats?.correctRate || 0) * 100)}%
                            </span>
                          </div>
                          <div>平均解答: <span className="text-white">{item.stats?.avgTimeSec || 0}</span>秒</div>
                        </div>

                        {isGuideType ? (
                          <button
                            type="button"
                            onClick={() => {
                              handleFetchSessionGuide(item.sourceSession || "S001");
                            }}
                            className="px-3.5 py-1.5 bg-amber-600/90 hover:bg-amber-500 text-white rounded-lg font-semibold flex items-center gap-1.5 transition text-xs shadow active:scale-95"
                          >
                            <BookOpen className="w-3.5 h-3.5 text-amber-200" />
                            <span>AI直感解説を見る</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSolveItem(item);
                              setUserChoice(null);
                              setActiveTab("solve");
                            }}
                            className="px-3.5 py-1.5 bg-blue-600/90 hover:bg-blue-500 text-white rounded-lg font-semibold flex items-center gap-1.5 transition text-xs shadow active:scale-95"
                          >
                            <span>この問題を解く・精錬テスト</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: GENERATE & SAVE */}
        {mainMode === "manage" && activeTab === "generate" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Form */}
            <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 shadow-lg">
              <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
                <h2 className="font-bold text-sm text-white flex items-center gap-2">
                  <PlusCircle className="w-4 h-4 text-blue-400" />
                  <span>[Step 1 & 2] 問題自動生成</span>
                </h2>
                <span className="text-[10px] font-mono bg-blue-950 text-blue-300 px-2 py-0.5 rounded border border-blue-800">
                  Gemini + text-embedding-004
                </span>
              </div>

              <div className="space-y-4 text-xs">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">学習トピック</label>
                  <input
                    type="text"
                    value={genTopic}
                    onChange={(e) => setGenTopic(e.target.value)}
                    placeholder="例: ALB vs NLBのL7/L4使い分け"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 font-medium mb-1">ドメイン</label>
                    <select
                      value={genDomain}
                      onChange={(e) => setGenDomain(e.target.value as any)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none"
                    >
                      <option value="D1">D1 安全 (30%)</option>
                      <option value="D2">D2 回復力 (26%)</option>
                      <option value="D3">D3 高性能 (24%)</option>
                      <option value="D4">D4 コスト (20%)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-300 font-medium mb-1">難易度</label>
                    <select
                      value={genDifficulty}
                      onChange={(e) => setGenDifficulty(Number(e.target.value))}
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none"
                    >
                      <option value={1}>★1 (基本)</option>
                      <option value={2}>★2 (本番レベル)</option>
                      <option value={3}>★3 (Trap多めの難問)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-300 font-medium mb-1">タグ (最大2つ)</label>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 bg-slate-950 border border-slate-800 rounded-xl">
                    {SAA_TAGS.map((t) => {
                      const isSelected = genTags.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            if (isSelected) {
                              setGenTags(genTags.filter((x) => x !== t.id));
                            } else {
                              if (genTags.length < 2) setGenTags([...genTags, t.id]);
                            }
                          }}
                          className={`text-[10px] font-mono px-2 py-1 rounded-lg border transition ${
                            isSelected
                              ? "bg-blue-600 border-blue-500 text-white font-bold"
                              : "bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700"
                          }`}
                        >
                          {t.id}: {t.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-slate-300 font-medium mb-1">出典セッションID</label>
                  <input
                    type="text"
                    value={genSourceSession}
                    onChange={(e) => setGenSourceSession(e.target.value)}
                    placeholder="例: S022"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:outline-none"
                  />
                </div>

                <button
                  onClick={handleGenerate}
                  disabled={generating}
                  className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 disabled:opacity-50 transition"
                >
                  {generating ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Gemini 3.6 Flash で問題作成 & Vector化中...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-amber-300" />
                      <span>Geminiで問題を生成する</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Right Generated Draft & Save Section */}
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 shadow-lg">
              <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
                <h2 className="font-bold text-sm text-white flex items-center gap-2">
                  <BookmarkPlus className="w-4 h-4 text-emerald-400" />
                  <span>生成プレビュー & [Step 3 & 4] ナレッジ保存 (saveKnowledge)</span>
                </h2>
              </div>

              {!generatedDraft ? (
                <div className="p-12 text-center text-slate-500 text-xs border border-dashed border-slate-800 rounded-xl">
                  左のフォームから「Geminiで問題を生成する」をクリックすると、ここに問題と768次元ベクトルプレビューが表示されます。
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  {/* Generated Question Box */}
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-blue-400">【生成された問題】</span>
                      <span className="font-mono text-[10px] text-emerald-400 bg-emerald-950 px-2 py-0.5 rounded border border-emerald-800">
                        text-embedding-004: 768次元ベクトル取得済
                      </span>
                    </div>
                    <p className="text-slate-200 leading-relaxed font-medium">{generatedDraft.problem.question}</p>

                    <div className="space-y-1.5 pt-2">
                      {generatedDraft.problem.choices?.map((ch: string, i: number) => (
                        <div
                          key={i}
                          className={`p-2 rounded-lg border text-[11px] ${
                            i === generatedDraft.problem.correctAnswer
                              ? "bg-emerald-950/60 border-emerald-500/60 text-emerald-200 font-medium"
                              : "bg-slate-900 border-slate-800 text-slate-400"
                          }`}
                        >
                          <span className="font-bold mr-2">{String.fromCharCode(65 + i)}:</span>
                          {ch}
                        </div>
                      ))}
                    </div>

                    <div className="bg-slate-900 p-3 rounded-lg border border-slate-800 text-slate-300">
                      <div className="font-semibold text-slate-200 mb-1">解説:</div>
                      <MarkdownContent content={generatedDraft.problem.explanation} className="text-slate-300" />
                    </div>

                    {generatedDraft.problem.trapNote && (
                      <div className="bg-amber-950/40 p-3 rounded-lg border border-amber-800/40 text-amber-200">
                        <div className="font-semibold text-amber-300 mb-1">TrapNote:</div>
                        <MarkdownContent content={generatedDraft.problem.trapNote} className="text-amber-100/90" />
                      </div>
                    )}
                  </div>

                  {/* Save Status / Deduplication Feedback */}
                  {saveStatus && (
                    <div
                      className={`p-4 rounded-xl border flex items-start gap-3 ${
                        saveStatus.duplicate
                          ? "bg-red-950/60 border-red-500/60 text-red-200"
                          : saveStatus.warning
                          ? "bg-amber-950/60 border-amber-500/60 text-amber-200"
                          : "bg-emerald-950/60 border-emerald-500/60 text-emerald-200"
                      }`}
                    >
                      {saveStatus.duplicate ? (
                        <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                      ) : saveStatus.warning ? (
                        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                      )}

                      <div className="space-y-1">
                        <div className="font-bold">
                          {saveStatus.duplicate
                            ? "重複ブロック (類似度 >= 0.92)"
                            : saveStatus.warning
                            ? "警告付き保存完了 (類似度 0.85 〜 0.92)"
                            : "Firestoreへ正常保存完了 (saveKnowledge)"}
                        </div>
                        <p className="text-[11px] opacity-90">
                          {saveStatus.message || saveStatus.warning || `ナレッジID: ${saveStatus.knowledgeId}`}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Save Button */}
                  <button
                    onClick={handleSaveDraft}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition"
                  >
                    <Database className="w-4 h-4" />
                    <span>ナレッジベースに保存 (重複チェックを実行)</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: SOLVE & REFINE TEST */}
        {mainMode === "manage" && activeTab === "solve" && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6 shadow-lg">
            <div className="border-b border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-base text-white flex items-center gap-2">
                  <Brain className="w-5 h-5 text-purple-400" />
                  <span>[Step 5: 精錬] 解答テスト & Gemini解説自動改善</span>
                </h2>
                <p className="text-xs text-slate-400">
                  正答率が50%未満または自信度「△」が続いた場合、Geminiが解説を「図解＋覚え方のコツ」で自動更新(v2へ昇格)します。
                </p>
              </div>

              <div className="flex items-center gap-2">
                {activeSolveItem && (
                  <span className="font-mono text-xs px-3 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300">
                    選択中: {activeSolveItem.id}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSolveItem(null);
                    setActiveTab("explorer");
                  }}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow active:scale-95"
                  title="画面を閉じてナレッジ一覧に戻る"
                >
                  <X className="w-4 h-4 text-slate-400" />
                  <span>閉じる (ナレッジ一覧へ)</span>
                </button>
              </div>
            </div>

            {!activeSolveItem ? (
              <div className="p-12 text-center text-slate-400 text-xs space-y-3">
                <HelpCircle className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-sm font-medium text-slate-300">ナレッジ一覧から問題を選択してください。</p>
                <button
                  onClick={() => setActiveTab("explorer")}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-lg"
                >
                  ナレッジ一覧を開く
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Question Box */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 space-y-4 shadow-lg">
                    {/* Header with Bookmark / Flag toggle */}
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                      <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                        <Brain className="w-4 h-4 text-purple-400" />
                        <span>本番形式 演習・白紙想起メモ</span>
                      </span>

                      {/* Bookmark Flag Button */}
                      <button
                        type="button"
                        onClick={() => {
                          if (activeSolveItem) {
                            setBookmarkedIds((prev) => ({
                              ...prev,
                              [activeSolveItem.id]: !prev[activeSolveItem.id],
                            }));
                          }
                        }}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-bold transition flex items-center gap-1.5 ${
                          bookmarkedIds[activeSolveItem.id]
                            ? "bg-amber-950/90 border-amber-500 text-amber-300 shadow"
                            : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                        }`}
                        title="あとで見直すフラグ (Bookmark/Flag)"
                      >
                        {bookmarkedIds[activeSolveItem.id] ? (
                          <>
                            <BookmarkCheck className="w-4 h-4 text-amber-400 fill-amber-400/20" />
                            <span>🚩 あとで見直す (ON)</span>
                          </>
                        ) : (
                          <>
                            <Bookmark className="w-4 h-4 text-slate-400" />
                            <span>🏳️ あとで見直す</span>
                          </>
                        )}
                      </button>
                    </div>

                    <p className="text-sm text-slate-100 font-medium leading-relaxed">{activeSolveItem.question}</p>

                    {/* Choices List */}
                    <div className="space-y-2">
                      {activeSolveItem.choices.map((choiceText, idx) => (
                        <button
                          key={idx}
                          onClick={() => setUserChoice(idx)}
                          className={`w-full text-left min-h-[44px] p-3 rounded-xl border flex items-center justify-between text-xs transition ${
                            userChoice === idx
                              ? "bg-blue-600/30 border-blue-500 text-white font-semibold ring-1 ring-blue-400"
                              : "bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800"
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono font-bold px-2 py-1 rounded bg-slate-800 text-slate-300 text-xs">
                              {String.fromCharCode(65 + idx)}
                            </span>
                            <span className="leading-snug">{choiceText}</span>
                          </div>
                        </button>
                      ))}
                    </div>

                    {/* Reasoning Note Area ("なぜこの選択肢を選んだか") */}
                    <div className="space-y-1.5 pt-1">
                      <label className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                        <MessageSquareQuote className="w-4 h-4 text-purple-400" />
                        <span>選んだ理由・解答根拠メモ (白紙想起 & 思考プロセスの記述):</span>
                      </label>
                      <textarea
                        value={choiceReasonNote}
                        onChange={(e) => setChoiceReasonNote(e.target.value)}
                        placeholder="例: S3 One Zone-IAは1AZ保持のため障害耐性は低いが、本要件は再生成可能かつ即時取得が必要と明記されているため選択..."
                        className="w-full bg-slate-900 text-slate-200 border border-slate-800 rounded-xl p-2.5 text-xs outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 h-16 leading-relaxed"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-800/80 text-xs">
                      <div>
                        <label className="block text-slate-400 mb-1 font-medium">解答にかかった時間 (秒)</label>
                        <input
                          type="number"
                          value={answerTime}
                          onChange={(e) => setAnswerTime(Number(e.target.value))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-white outline-none focus:border-purple-500"
                        />
                      </div>

                      <div>
                        <label className="block text-slate-400 mb-1 font-medium">自己評価 (自信度)</label>
                        <div className="flex gap-2">
                          {(["◎", "○", "△"] as const).map((conf) => (
                            <button
                              key={conf}
                              type="button"
                              onClick={() => setUserConfidence(conf)}
                              className={`flex-1 min-h-[38px] py-1.5 rounded-lg border font-bold text-xs transition ${
                                userConfidence === conf
                                  ? "bg-purple-600 border-purple-500 text-white shadow"
                                  : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              {conf}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={handleSubmitAnswer}
                      disabled={userChoice === null || refining}
                      className="w-full min-h-[46px] py-3 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 disabled:opacity-50 transition shadow-lg shadow-purple-600/20 text-xs"
                    >
                      {refining ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Geminiで解説精錬 & 統計更新中...</span>
                        </>
                      ) : (
                        <>
                          <Brain className="w-4 h-4" />
                          <span>解答を送信し、精錬判定 (refineKnowledge)</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Right Result & Improved Explanation */}
                <div className="lg:col-span-5 space-y-4 text-xs">
                  {!refineResult ? (
                    <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-xl">
                      解答と自信度を選択して送信すると、更新された正答率とGeminiの精錬結果(解説改善)が表示されます。
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Stats update card */}
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                        <div className="flex items-center justify-between font-bold text-sm">
                          <span className={userChoice === activeSolveItem.correctAnswer ? "text-emerald-400" : "text-red-400"}>
                            {userChoice === activeSolveItem.correctAnswer ? "正解！🎉" : "不正解..."}
                          </span>
                          <span className="font-mono text-xs text-slate-400">
                            Version: v{refineResult.updatedKnowledge.quality.version}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-center text-slate-300">
                          <div className="bg-slate-900 p-2 rounded-lg">
                            <div className="text-[10px] text-slate-400">更新後の正答率</div>
                            <div className="text-base font-bold text-emerald-400 font-mono">
                              {Math.round(refineResult.updatedKnowledge.stats.correctRate * 100)}%
                            </div>
                          </div>
                          <div className="bg-slate-900 p-2 rounded-lg">
                            <div className="text-[10px] text-slate-400">試行回数</div>
                            <div className="text-base font-bold text-white font-mono">
                              {refineResult.updatedKnowledge.stats.attempts}回
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Refined explanation alert with comparison */}
                      {refineResult.shouldReview ? (
                        <div className="bg-purple-950/70 border border-purple-500/70 rounded-2xl p-4 space-y-3.5 text-purple-200 shadow-xl">
                          <div className="flex items-center justify-between border-b border-purple-900/60 pb-2.5">
                            <div className="font-bold text-sm text-purple-300 flex items-center gap-2">
                              <Sparkles className="w-4 h-4 text-amber-300 animate-spin" />
                              <span>💡 AI解説精錬完了 (v{refineResult.updatedKnowledge.quality.version} へ昇格)</span>
                            </div>
                            <span className="text-[10px] font-mono bg-purple-900/80 text-purple-200 px-2 py-0.5 rounded border border-purple-700">
                              history退避完了
                            </span>
                          </div>

                          {/* Highlighted New Tips Badge */}
                          <div className="bg-amber-950/90 border border-amber-600/80 rounded-xl p-3 text-amber-100 space-y-1.5 shadow-md">
                            <div className="font-bold text-amber-300 text-xs flex items-center gap-1.5">
                              <Lightbulb className="w-4 h-4 text-amber-400 fill-current" />
                              <span>✨ 追加・強化された暗記のコツ & 罠回避テクニック:</span>
                            </div>
                            <div className="text-xs leading-relaxed font-medium">
                              {refineResult.memorizationTip || "引っかかりやすい選択肢の比較表と暗記の語呂合わせを自動追加しました。"}
                            </div>
                          </div>

                          {/* Before / After Comparison Toggle */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-300">解説比較プレビュー:</span>
                              <div className="flex bg-slate-900 p-0.5 rounded-lg border border-slate-800 font-mono text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => setShowOldExplanation(false)}
                                  className={`px-2.5 py-1 rounded-md font-bold transition ${
                                    !showOldExplanation
                                      ? "bg-purple-600 text-white shadow"
                                      : "text-slate-400 hover:text-white"
                                  }`}
                                >
                                  ✨ 精錬後 (v{refineResult.updatedKnowledge.quality.version})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setShowOldExplanation(true)}
                                  className={`px-2.5 py-1 rounded-md font-bold transition ${
                                    showOldExplanation
                                      ? "bg-slate-700 text-amber-300 shadow"
                                      : "text-slate-400 hover:text-white"
                                  }`}
                                >
                                  📜 精錬前 (旧解説)
                                </button>
                              </div>
                            </div>

                            {!showOldExplanation ? (
                              <div className="bg-slate-950/90 p-3.5 rounded-xl border border-purple-800/60 space-y-2">
                                <div className="text-[10px] text-purple-300 font-mono font-bold flex items-center justify-between">
                                  <span>【精錬後のAI強化解説】</span>
                                  <span className="text-emerald-400 bg-emerald-950 px-1.5 py-0.5 rounded">対比構造化済</span>
                                </div>
                                <MarkdownContent content={refineResult.improvedExplanation} className="text-purple-100" />
                              </div>
                            ) : (
                              <div className="bg-slate-950/70 p-3.5 rounded-xl border border-slate-800 space-y-2 opacity-80">
                                <div className="text-[10px] text-slate-400 font-mono font-bold">【精錬前の元解説 (v1)】</div>
                                <MarkdownContent content={activeSolveItem.explanation} className="text-slate-400" />
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-slate-400 text-xs">
                          正答率が高く安定しているため、解説の自動精錬はスキップされました。
                        </div>
                      )}

                      {/* Back to list button */}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSolveItem(null);
                          setActiveTab("explorer");
                        }}
                        className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl font-bold text-xs transition flex items-center justify-center gap-1.5 shadow"
                      >
                        <X className="w-4 h-4 text-slate-400" />
                        <span>画面を閉じてナレッジ一覧に戻る (他の問題を選ぶ)</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: DEDUPLICATION SIMULATOR */}
        {mainMode === "manage" && activeTab === "dedup" && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6 shadow-lg">
            <div className="border-b border-slate-800 pb-4">
              <h2 className="font-bold text-base text-white flex items-center gap-2">
                <Shield className="w-5 h-5 text-emerald-400" />
                <span>🔍 [Step 3: 重複チェック] 重複検知リアルタイム検証コンソール</span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                同一ユーザーかつタグが重複する既存ナレッジとのコサイン類似度に基づいて、重複ブロック・警告・自動保存の3段階判定を行います。
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Controls */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 space-y-4">
                <label className="block text-xs font-semibold text-slate-200">
                  コサイン類似度スコア: <span className="text-blue-400 font-mono text-sm">{simScore.toFixed(3)}</span>
                </label>
                <input
                  type="range"
                  min="0.50"
                  max="1.00"
                  step="0.01"
                  value={simScore}
                  onChange={(e) => setSimScore(Number(e.target.value))}
                  className="w-full accent-blue-500"
                />

                <div className="flex gap-2 pt-2">
                  <button
                    onClick={() => setSimScore(0.95)}
                    className="flex-1 py-1.5 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg text-xs text-slate-300"
                  >
                    極高 (0.95)
                  </button>
                  <button
                    onClick={() => setSimScore(0.88)}
                    className="flex-1 py-1.5 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg text-xs text-slate-300"
                  >
                    警告 (0.88)
                  </button>
                  <button
                    onClick={() => setSimScore(0.70)}
                    className="flex-1 py-1.5 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg text-xs text-slate-300"
                  >
                    許可 (0.70)
                  </button>
                </div>
              </div>

              {/* Live Decision Display */}
              <div
                className={`p-6 rounded-xl border flex flex-col justify-center space-y-3 transition ${
                  simScore >= 0.92
                    ? "bg-red-950/60 border-red-500/60 text-red-100"
                    : simScore >= 0.85
                    ? "bg-amber-950/60 border-amber-500/60 text-amber-100"
                    : "bg-emerald-950/60 border-emerald-500/60 text-emerald-100"
                }`}
              >
                <div className="flex items-center gap-3">
                  {simScore >= 0.92 ? (
                    <XCircle className="w-8 h-8 text-red-400" />
                  ) : simScore >= 0.85 ? (
                    <AlertTriangle className="w-8 h-8 text-amber-400" />
                  ) : (
                    <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                  )}

                  <div>
                    <div className="font-bold text-base">
                      {simScore >= 0.92
                        ? "保存ブロック (duplicate: true)"
                        : simScore >= 0.85
                        ? "警告付き保存可能 (warning)"
                        : "自動保存 (Normal Save)"}
                    </div>
                    <div className="text-xs opacity-90 font-mono">
                      閾値: {simScore >= 0.92 ? "≥ 0.92" : simScore >= 0.85 ? "0.85 〜 0.92" : "< 0.85"}
                    </div>
                  </div>
                </div>

                <p className="text-xs leading-relaxed opacity-90 pt-2 border-t border-white/10">
                  {simScore >= 0.92
                    ? "「既に同傾向の問題が存在します」というモーダルを表示し、無駄なナレッジの重複作成を防ぎます。"
                    : simScore >= 0.85
                    ? "「類似問題が存在しますが保存しますか？」のダイアログを表示して確認を促します。"
                    : "重複の心配がない新規問題としてそのままFirestoreに永続化されます。"}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: WEAKNESS ANALYTICS */}
        {mainMode === "manage" && activeTab === "analytics" && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-6 shadow-lg">
            <div className="border-b border-slate-800 pb-4">
              <h2 className="font-bold text-base text-white flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-blue-400" />
                <span>14タグ 弱点ヒートマップ & 中間テスト推薦</span>
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-3">
              {SAA_TAGS.map((t) => {
                // Mock rate calculation from stored items
                const matching = knowledgeList.filter((k) => k.tags.includes(t.id));
                const rate = matching.length > 0
                  ? Math.round(
                      (matching.reduce((acc, cur) => acc + (cur.stats?.correctRate || 0), 0) / matching.length) * 100
                    )
                  : 50;

                const colorClass =
                  rate < 40
                    ? "bg-red-950/60 border-red-800 text-red-300"
                    : rate < 70
                    ? "bg-amber-950/60 border-amber-800 text-amber-300"
                    : "bg-emerald-950/60 border-emerald-800 text-emerald-300";

                return (
                  <div key={t.id} className={`p-3 rounded-xl border space-y-1.5 ${colorClass}`}>
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-xs">{t.id}</span>
                      <span className="font-mono text-xs font-bold">{rate}%</span>
                    </div>
                    <div className="text-[11px] font-semibold truncate text-slate-100">{t.name}</div>
                    <div className="text-[10px] opacity-75 truncate">{t.description}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 6: CURRICULUM PLANNING (B群 カリキュラム(B1), 中間テスト5回(B3), 1日タイムライン(B4)) */}
        {mainMode === "manage" && activeTab === "curriculum" && (
          <CurriculumSection
            ALL_250_SESSIONS={ALL_250_SESSIONS}
            selectedDomainFilter={selectedDomainFilter}
            setSelectedDomainFilter={setSelectedDomainFilter}
            selectedWeekFilter={selectedWeekFilter}
            setSelectedWeekFilter={setSelectedWeekFilter}
            selectedTagFilter={selectedTagFilter}
            setSelectedTagFilter={setSelectedTagFilter}
            searchQuery250={searchQuery250}
            setSearchQuery250={setSearchQuery250}
            expandedWeeks={expandedWeeks}
            setExpandedWeeks={setExpandedWeeks}
            sessionProgressMap={sessionProgressMap}
            activeSessionId={activeSessionId}
            handleFetchSessionGuide={handleFetchSessionGuide}
            handleSelectSession={handleSelectSession}
            handleStartMilestoneTest={handleStartMilestoneTest}
            handleOpenProblemForSession={handleOpenProblemForSession}
          />
        )}
        {/* SESSION GUIDE MODAL (直感理解・構成図説・暗記のコツ解説資料) */}
        <SessionGuideModal
          showGuideModal={showGuideModal}
          setShowGuideModal={setShowGuideModal}
          guideLoading={guideLoading}
          activeGuideData={activeGuideData}
          activeSessionId={activeSessionId}
          onSelectSession={(sessionId) => {
            handleSelectSession(sessionId);
            setShowGuideModal(false);
          }}
          onRegenerateGuide={(sessionId) => {
            handleFetchSessionGuide(sessionId, undefined, undefined, undefined, true);
          }}
          onDeleteGuide={handleDeleteKnowledge}
          timerRunning={timerRunning}
          secondsLeft={secondsLeft}
          onStart7MinTimer={handleStartStudyTimer}
          onAdvanceToNextPhase={
            mainMode === "study" && timerPhase === "7min_study" && activeGuideData?.sessionId === activeSessionId
              ? handleAdvanceFromStudyPhase
              : undefined
          }
        />

        {/* SESSION QUIZ MODAL (自動問題生成・演習 3問) */}
        <SessionQuizModal
          showQuizModal={showQuizModal}
          setShowQuizModal={setShowQuizModal}
          activeSessionId={quizSessionMeta.id}
          activeSessionTheme={quizSessionMeta.theme}
          activeSessionDomain={quizSessionMeta.domain}
          activeSessionTag={quizSessionMeta.tag}
          quizQuestions={quizQuestions}
          loadingQuiz={loadingQuiz}
          createdNew={quizCreatedNew}
          handleFetchSessionQuiz={handleFetchSessionQuiz}
          handleFetchSessionGuide={handleFetchSessionGuide}
          handleDeleteSessionQuiz={handleDeleteSessionQuiz}
          onSubmitQuizResult={handleSubmitQuizResult}
          handleOpenKnowledgeExplorer={(sid) => {
            setSearchQuery(sid);
            setMainMode("manage");
            setActiveTab("explorer");
          }}
          onAdvanceToNextPhase={
            mainMode === "study" && timerPhase === "5min_check" && quizSessionMeta.id === activeSessionId
              ? handleAdvanceFromQuizPhase
              : undefined
          }
        />

        {/* Random Quiz Modal */}
        <RandomQuizModal
          isOpen={showRandomQuizModal}
          onClose={() => setShowRandomQuizModal(false)}
          knowledgeItems={knowledgeList.filter((item) => {
            const passBookmark = !onlyBookmarked || bookmarkedIds[item.id];
            const passType = typeFilter === "all" || (typeFilter === "guide" ? item.type === "guide" : item.type !== "guide");
            return passBookmark && passType;
          })}
          currentUserUid={currentUser.uid}
          getAiHeaders={getAiHeaders}
          onRefreshKnowledge={fetchKnowledge}
        />

        {/* Floating Mini Timer Component (TimerBar本体がスクロールで見えなくなった時だけ表示) */}
        {(mainMode !== "study" || !timerBarInView) && (
          <FloatingTimer
            secondsLeft={secondsLeft}
            timerRunning={timerRunning}
            timerPhase={timerPhase}
            activeSessionId={activeSessionId}
            soundEnabled={soundEnabled}
            setSoundEnabled={setSoundEnabled}
            floatingTimerMinimized={floatingTimerMinimized}
            setFloatingTimerMinimized={setFloatingTimerMinimized}
            setTimerRunning={setTimerRunning}
            handlePhaseAutoSwitch={handlePhaseAutoSwitch}
          />
        )}
      </main>

      {/* AI Settings Modal */}
      <AiSettingsModal
        isOpen={showAiSettingsModal}
        onClose={() => setShowAiSettingsModal(false)}
        onSaved={() => {
          fetchKnowledge();
        }}
      />

      {/* Mobile Bottom Navigation Bar */}
      <BottomNav
        mainMode={mainMode}
        activeTab={activeTab}
        onSelectNav={handleMobileNavSelect}
      />
    </div>
  );
}
