import React, { useState, useEffect } from "react";
import { ChevronUp, Layers } from "lucide-react";

export const ScrollToTopButton: React.FC = () => {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 120) {
        setShow(true);
      } else {
        setShow(false);
      }
    };

    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  if (!show) return null;

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <button
      type="button"
      onClick={scrollToTop}
      className="fixed top-18 right-3 sm:right-6 z-40 bg-slate-900/95 hover:bg-slate-800 text-indigo-400 border border-indigo-500/50 p-2 sm:px-3 sm:py-2 rounded-full sm:rounded-xl shadow-2xl backdrop-blur-md transition-all active:scale-90 flex items-center gap-1.5 touch-manipulation group"
      aria-label="最上部へ移動"
      title="最上部（モード選択）へ移動"
    >
      <div className="bg-indigo-600/30 p-1 rounded-full border border-indigo-400/40 group-hover:bg-indigo-600 transition">
        <ChevronUp className="w-4 h-4 text-white" />
      </div>
      <span className="hidden sm:inline text-xs font-bold text-slate-200 pr-0.5">
        モード切替
      </span>
    </button>
  );
};
