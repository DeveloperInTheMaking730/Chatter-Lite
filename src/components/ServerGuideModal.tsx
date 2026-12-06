import { useState } from 'react';
import { Check, Copy, Terminal, X } from 'lucide-react';
import { STANDALONE_PACKAGE_JSON, STANDALONE_SERVER_CODE } from '../data/standaloneServerCode';

interface ServerGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentWsUrl: string;
  onApplyLocalServerUrl: (url: string) => void;
}

export function ServerGuideModal({
  isOpen,
  onClose,
  currentWsUrl,
  onApplyLocalServerUrl,
}: ServerGuideModalProps) {
  const [activeTab, setActiveTab] = useState<'server' | 'package'>('server');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!isOpen) return null;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard might be blocked
    }
  };

  const codeToDisplay = activeTab === 'server' ? STANDALONE_SERVER_CODE : STANDALONE_PACKAGE_JSON;
  const localUrl = 'ws://localhost:8080';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px] dark:bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="server-guide-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Terminal className="h-4 w-4" />
            </div>
            <div>
              <h2 id="server-guide-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Chatter Lite Standalone Server
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Included in <span className="font-mono">standalone-server/server.js</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close server guide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">01. Install dependency</p>
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                <code className="truncate font-mono text-xs text-slate-800 dark:text-slate-200">
                  cd standalone-server && npm install
                </code>
                <button
                  type="button"
                  onClick={() => copyText('cmd1', 'cd standalone-server && npm install')}
                  className="shrink-0 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  aria-label="Copy install command"
                >
                  {copiedKey === 'cmd1' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">02. Start WebSocket server</p>
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                <code className="truncate font-mono text-xs text-slate-800 dark:text-slate-200">npm start</code>
                <button
                  type="button"
                  onClick={() => copyText('cmd2', 'npm start')}
                  className="shrink-0 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  aria-label="Copy start command"
                >
                  {copiedKey === 'cmd2' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">03. Point frontend URL</p>
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                <code className="truncate font-mono text-xs text-slate-800 dark:text-slate-200">{localUrl}</code>
                <button
                  type="button"
                  onClick={() => {
                    onApplyLocalServerUrl(localUrl);
                    onClose();
                  }}
                  className="shrink-0 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 whitespace-nowrap"
                >
                  {currentWsUrl === localUrl ? 'Active' : 'Use URL'}
                </button>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('server')}
                  className={`rounded-md px-3 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                    activeTab === 'server'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  server.js
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('package')}
                  className={`rounded-md px-3 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                    activeTab === 'package'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  package.json
                </button>
              </div>

              <button
                type="button"
                onClick={() => copyText('file', codeToDisplay)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'file' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy File
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-72 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
              <code>{codeToDisplay}</code>
            </pre>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-slate-200 bg-slate-50 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Note: In this preview, <span className="font-medium text-slate-700 dark:text-slate-200">WebSocket</span> mode also works directly via the built-in <span className="font-mono">/ws</span> server.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
