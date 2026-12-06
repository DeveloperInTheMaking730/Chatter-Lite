import { useState, type FormEvent } from 'react';
import { ArrowRight, Check, Copy, Moon, Pencil, RefreshCw, Sun } from 'lucide-react';
import {
  generateFriendCode,
  isValidFriendCode,
  normalizeFriendCode,
} from '../lib/friendCode';
import type { UserProfile } from '../types/chat';

interface WelcomeScreenProps {
  initialProfile: UserProfile | null;
  isDark: boolean;
  onToggleDark: () => void;
  onEnter: (profile: UserProfile) => void;
}

export function WelcomeScreen({
  initialProfile,
  isDark,
  onToggleDark,
  onEnter,
}: WelcomeScreenProps) {
  const [name, setName] = useState(initialProfile?.name ?? '');
  const [code, setCode] = useState(initialProfile?.code ?? generateFriendCode());
  const [isCustomizingCode, setIsCustomizingCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRegenerate = () => {
    setCode(generateFriendCode());
    setError(null);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const cleanCode = normalizeFriendCode(code);

    if (!trimmedName) {
      setError('Please enter a display name to continue.');
      return;
    }
    if (!isValidFriendCode(cleanCode)) {
      setError('Friend Code must be exactly 6 letters or numbers.');
      return;
    }

    setError(null);
    onEnter({ name: trimmedName, code: cleanCode });
  };

  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-50 px-6 py-10 dark:bg-slate-950">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-8">
        <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
          Chatter Lite
        </span>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="mx-auto my-auto grid w-full max-w-5xl grid-cols-1 items-center gap-12 py-12 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <h1
            className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-4xl"
            style={{ textWrap: 'balance' }}
          >
            Direct 1-on-1 chat, without accounts.
          </h1>
          <p className="text-base leading-relaxed text-slate-600 dark:text-slate-300">
            Pick a display name, claim your 6-character Friend Code, and start private real-time conversations in seconds.
          </p>

          <ol className="space-y-3 border-t border-slate-200 pt-6 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-300">
            <li className="flex items-baseline gap-3">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">01.</span>
              <span>Enter any display name and customize or keep your 6-character code.</span>
            </li>
            <li className="flex items-baseline gap-3">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">02.</span>
              <span>Share your code or send a connection request to a friend&apos;s code.</span>
            </li>
            <li className="flex items-baseline gap-3">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">03.</span>
              <span>Send text or voice messages in real time once your friend accepts.</span>
            </li>
          </ol>
        </div>

        <div className="lg:col-span-7">
          <form
            onSubmit={handleSubmit}
            className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900"
          >
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Create your session</h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                No sign-up or password required.
              </p>
            </div>

            <div className="space-y-2">
              <label htmlFor="display-name" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Display Name
              </label>
              <input
                id="display-name"
                type="text"
                maxLength={32}
                autoFocus
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Alex Morgan"
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="friend-code-input" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  Your Friend Code
                </label>
                <button
                  type="button"
                  onClick={() => setIsCustomizingCode((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                >
                  <Pencil className="h-3 w-3" />
                  {isCustomizingCode ? 'Done editing' : 'Customize code'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <input
                  id="friend-code-input"
                  type="text"
                  maxLength={6}
                  readOnly={!isCustomizingCode}
                  value={code}
                  onChange={(e) => {
                    setCode(normalizeFriendCode(e.target.value));
                    if (error) setError(null);
                  }}
                  aria-label="Your 6-character Friend Code"
                  className={`min-w-0 flex-1 rounded-xl border px-4 py-3 font-mono text-lg font-semibold tracking-[0.25em] transition-colors focus:outline-none ${
                    isCustomizingCode
                      ? 'border-blue-600 bg-white text-slate-900 ring-2 ring-blue-600/15 dark:bg-slate-950 dark:text-slate-100'
                      : 'border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100'
                  }`}
                />

                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex h-[46px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {copiedCode ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                      Copy
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleRegenerate}
                  className="inline-flex h-[46px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  title="Generate a new random Friend Code"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  New
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Share this 6-character code with anyone you want to chat with.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Start Chatting
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>Chatter Lite · Private 1-on-1 messaging</span>
        <span>Real-time text &amp; voice</span>
      </footer>
    </div>
  );
}
