import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface MarkdownContentProps {
  content: string;
  className?: string;
}

export function MarkdownContent({ content, className = "text-slate-300" }: MarkdownContentProps) {
  if (!content) return null;

  // Convert escaped literal '\n' string to real newline characters
  const formattedContent = typeof content === "string" ? content.replace(/\\n/g, "\n") : content;

  return (
    <div className={`markdown-body text-xs leading-relaxed space-y-2 whitespace-pre-wrap break-words ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div className="overflow-x-auto my-2 rounded-lg border border-slate-700/80 whitespace-normal">
              <table className="w-full text-left text-xs border-collapse bg-slate-900/90">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-slate-800/90 text-slate-200 border-b border-slate-700 font-semibold">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-3 py-2 border-r border-slate-700/60 last:border-r-0 font-bold text-slate-200">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2 border-t border-slate-800 border-r border-slate-800/60 last:border-r-0 text-slate-300">
              {children}
            </td>
          ),
          p: ({ children }) => (
            <p className="mb-2 last:mb-0 leading-relaxed whitespace-pre-wrap font-sans">{children}</p>
          ),
          pre: ({ children }) => (
            <pre className="bg-slate-950/90 p-3 rounded-lg border border-slate-800/80 font-mono text-[11px] text-amber-200/90 overflow-x-auto whitespace-pre my-2 leading-snug">
              {children}
            </pre>
          ),
          ul: ({ children }) => (
            <ul className="list-disc list-inside space-y-1 my-1 pl-1 text-slate-300 whitespace-normal">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal list-inside space-y-1 my-1 pl-1 text-slate-300 whitespace-normal">{children}</ol>
          ),
          li: ({ children }) => (
            <li className="text-slate-300 leading-relaxed">{children}</li>
          ),
          code: ({ children }) => (
            <code className="bg-slate-800/90 text-amber-300 px-1.5 py-0.5 rounded font-mono text-[11px] whitespace-pre-wrap">
              {children}
            </code>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-slate-100">{children}</strong>
          )
        }}
      >
        {formattedContent}
      </ReactMarkdown>
    </div>
  );
}
