import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { REPO_FILES, RepoFile } from '../data/repoFiles';
import { triggerDownload } from '../lib/zipExport';

interface CodeBrowserSectionProps {
  onDownloadZip: () => void;
}

export function CodeBrowserSection({ onDownloadZip }: CodeBrowserSectionProps) {
  const [activePath, setActivePath] = useState<string>('include/lob/order_book.hpp');
  const [copied, setCopied] = useState(false);

  const activeFile: RepoFile = useMemo(
    () => REPO_FILES.find((f) => f.path === activePath) ?? REPO_FILES[0],
    [activePath],
  );

  const lines = useMemo(() => activeFile.content.split('\n'), [activeFile.content]);
  const groups: Array<RepoFile['group']> = ['Header Library', 'Verification', 'Build & Docs'];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadFile = () => {
    const filename = activeFile.path.split('/').pop() ?? 'file.txt';
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    triggerDownload(blob, filename);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Repository Source Browser
          </h1>
          <p className="text-sm text-slate-600">
            Verbatim C++20 source files compiled and tested with zero warnings. Copy any file or download the full repository archive.
          </p>
        </div>
        <button
          type="button"
          onClick={onDownloadZip}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0B3B66] rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          Download lob-cpp20.zip
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-md overflow-hidden">
        {/* Sidebar */}
        <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50 p-3 space-y-5">
          {groups.map((group) => (
            <div key={group} className="space-y-1">
              <div className="px-2.5 py-1 text-xs font-semibold text-slate-500">
                {group}
              </div>
              {REPO_FILES.filter((f) => f.group === group).map((file) => {
                const active = file.path === activeFile.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => {
                      setActivePath(file.path);
                      setCopied(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 text-xs font-mono rounded transition-colors truncate ${
                      active
                        ? 'bg-[#0F4C81] text-white font-medium'
                        : 'text-slate-700 hover:bg-slate-200/70'
                    }`}
                    title={file.path}
                  >
                    {file.path}
                  </button>
                );
              })}
            </div>
          ))}
        </aside>

        {/* Code Pane */}
        <div className="lg:col-span-9 min-w-0 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
            <div className="min-w-0">
              <div className="text-sm font-mono font-semibold text-slate-900 truncate">
                {activeFile.path}
              </div>
              <div className="text-xs text-slate-500">
                {activeFile.summary} · <span className="font-mono tabular-nums">{lines.length} lines</span> ·{' '}
                <span className="font-mono tabular-nums">{(activeFile.content.length / 1024).toFixed(1)} KB</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownloadFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Save File
              </button>
            </div>
          </div>

          <div className="overflow-auto max-h-[680px] bg-[#0F172A] text-slate-100">
            <pre className="p-4 text-[12px] leading-relaxed font-mono">
              <code>
                {lines.map((line, i) => (
                  <div key={i} className="flex">
                    <span className="select-none w-10 pr-4 text-right text-slate-500 shrink-0 tabular-nums">
                      {i + 1}
                    </span>
                    <span className="whitespace-pre">{line}</span>
                  </div>
                ))}
              </code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
