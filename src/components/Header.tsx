import React, { useRef } from "react";
import { Zap, ShieldCheck, Download, Upload, Cpu, AlertTriangle, X } from "lucide-react";

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  isLoggedIn: boolean;
}

interface HeaderProps {
  currentUser: UserProfile;
  authNotification: string | null;
  /** Failure message. Rendered distinctly from authNotification (success). */
  errorNotification?: string | null;
  onDismissError?: () => void;
  onExportData?: () => void;
  onImportData?: (file: File) => void;
  onOpenAiSettings?: () => void;
}

export function Header({
  currentUser,
  authNotification,
  errorNotification,
  onDismissError,
  onExportData,
  onImportData,
  onOpenAiSettings,
}: HeaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onImportData) {
      onImportData(file);
    }
    // Clear the input so picking the same file twice in a row still fires
    // onChange. Without this, a restore that failed (or that the user wants to
    // repeat) looks like the button simply does nothing.
    e.target.value = "";
  };

  return (
    <header className="space-y-3">
      {/* App Top Title Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 sm:p-3 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl shadow-lg shadow-indigo-500/20 text-white">
            <Zap className="w-5 h-5 sm:w-6 sm:h-6 fill-current" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono font-bold text-indigo-400 bg-indigo-950 px-2 py-0.5 rounded border border-indigo-800">
                AWS SAA-C03
              </span>
            </div>
            <h1 className="text-base sm:text-lg font-black text-white mt-0.5 tracking-tight">
              SAA-C03 15分学習 & ナレッジ精錬アプリ
            </h1>
          </div>
        </div>

        {/* User Profile / Auth Switcher & Data Backup */}
        <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap">
          {onOpenAiSettings && (
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="flex items-center gap-1 bg-slate-950 hover:bg-slate-800 border border-purple-800/70 rounded-xl px-2.5 py-2 text-xs text-purple-300 transition"
              title="OpenRouter / Gemini API設定"
            >
              <Cpu className="w-3.5 h-3.5 text-purple-400" />
              <span className="font-medium">AI設定</span>
            </button>
          )}

          {onExportData && (
            <button
              type="button"
              onClick={onExportData}
              className="flex items-center gap-1 bg-slate-950 hover:bg-slate-800 border border-slate-700/70 rounded-xl px-2.5 py-2 text-xs text-indigo-300 transition"
              title="進捗とナレッジをJSONファイルとしてバックアップ保存"
            >
              <Download className="w-3.5 h-3.5 text-indigo-400" />
              <span className="hidden md:inline font-medium">バックアップ</span>
            </button>
          )}

          {onImportData && (
            <>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".json"
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 bg-slate-950 hover:bg-slate-800 border border-slate-700/70 rounded-xl px-2.5 py-2 text-xs text-emerald-300 transition"
                title="バックアップ済みのJSONファイルから進捗・ナレッジを復元"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden md:inline font-medium">データ復元</span>
              </button>
            </>
          )}

          {/* Single-user app: an identity badge, not a switcher. */}
          <div
            className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200"
            title={`${currentUser.email} / users/${currentUser.uid}`}
          >
            <div className="w-6 h-6 rounded-full bg-indigo-600 flex items-center justify-center font-bold text-[11px] text-white">
              {currentUser.displayName.charAt(0)}
            </div>
            <span className="font-semibold max-w-[100px] sm:max-w-[140px] truncate">
              {currentUser.displayName}
            </span>
          </div>
        </div>
      </div>

      {authNotification && (
        <div className="bg-emerald-950/80 border border-emerald-500/50 text-emerald-200 text-xs p-3 rounded-xl animate-fadeIn flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>{authNotification}</span>
        </div>
      )}

      {errorNotification && (
        <div
          role="alert"
          className="bg-rose-950/80 border border-rose-500/50 text-rose-200 text-xs p-3 rounded-xl animate-fadeIn flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="flex-1 break-words">{errorNotification}</span>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              aria-label="エラー通知を閉じる"
              className="text-rose-400 hover:text-rose-200 transition shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </header>
  );
}
