import React, { useRef } from "react";
import { Zap, ShieldCheck, Users, ChevronDown, UserCheck, HardDrive, Download, Upload, Cpu } from "lucide-react";

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  isLoggedIn: boolean;
}

interface HeaderProps {
  currentUser: UserProfile;
  presetUsers: UserProfile[];
  showAuthDropdown: boolean;
  setShowAuthDropdown: React.Dispatch<React.SetStateAction<boolean>>;
  onSwitchUser: (user: UserProfile) => void;
  authNotification: string | null;
  onExportData?: () => void;
  onImportData?: (file: File) => void;
  onOpenAiSettings?: () => void;
}

export function Header({
  currentUser,
  presetUsers,
  showAuthDropdown,
  setShowAuthDropdown,
  onSwitchUser,
  authNotification,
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
              <span className="text-[10px] bg-purple-950 text-purple-300 px-2 py-0.5 rounded border border-purple-800 font-mono">
                15分高速サイクル & AI精錬
              </span>
              <span className="text-[10px] bg-emerald-950 text-emerald-300 px-2 py-0.5 rounded border border-emerald-800/80 font-mono flex items-center gap-1">
                <HardDrive className="w-3 h-3 text-emerald-400" />
                自動永続化ON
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

          <div className="relative">
            <button
              onClick={() => setShowAuthDropdown(!showAuthDropdown)}
              className="flex items-center gap-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 transition"
            >
              <div className="w-6 h-6 rounded-full bg-indigo-600 flex items-center justify-center font-bold text-[11px] text-white">
                {currentUser.displayName.charAt(0)}
              </div>
              <span className="font-semibold max-w-[100px] sm:max-w-[140px] truncate">
                {currentUser.displayName}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {showAuthDropdown && (
              <div className="absolute right-0 mt-2 w-64 bg-slate-900 border border-slate-800 rounded-xl shadow-2xl p-2 z-50 text-xs space-y-1">
                <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 border-b border-slate-800">
                  アカウント切り替え (Multi-User Switcher)
                </div>
                {presetUsers.map((u) => (
                  <button
                    key={u.uid}
                    onClick={() => onSwitchUser(u)}
                    className={`w-full text-left p-2 rounded-lg flex items-center justify-between transition ${
                      u.uid === currentUser.uid
                        ? "bg-indigo-600/20 text-indigo-300 font-bold border border-indigo-500/30"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    <div className="truncate pr-2">
                      <div className="truncate font-medium">{u.displayName}</div>
                      <div className="text-[10px] text-slate-500 truncate">{u.email}</div>
                    </div>
                    {u.uid === currentUser.uid && (
                      <UserCheck className="w-4 h-4 text-indigo-400 shrink-0" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Auth State Banner */}
      <div className="bg-slate-900/90 border border-blue-900/50 rounded-2xl p-3 px-4 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="text-slate-300 text-[11px] sm:text-xs">
            <span className="font-bold text-white">認証状態: </span>
            <span className="text-blue-300 font-mono font-medium">{currentUser.displayName}</span>
            <span className="text-slate-500 hidden sm:inline ml-1">({currentUser.email})</span>
          </div>
        </div>
        <div className="text-[11px] text-slate-400 flex items-center gap-1.5 ml-auto sm:ml-0">
          <Users className="w-3.5 h-3.5 text-blue-400" />
          <span className="hidden sm:inline">データ隔離: </span>
          <code className="text-amber-300 font-mono text-[10px] bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800">
            users/{currentUser.uid}
          </code>
        </div>
      </div>

      {authNotification && (
        <div className="bg-emerald-950/80 border border-emerald-500/50 text-emerald-200 text-xs p-3 rounded-xl animate-fadeIn flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>{authNotification}</span>
        </div>
      )}
    </header>
  );
}
