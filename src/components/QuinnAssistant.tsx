import { useMemo, useRef, useState, type FormEvent } from 'react';
import { RotateCcw, Send, Sparkles, X } from 'lucide-react';
import { QuinnLoader } from './QuinnLoader';

export interface QuinnMessage {
  id: string;
  role: 'user' | 'quinn';
  text: string;
  intensity?: number;
}

interface QuinnAssistantProps {
  isOpen: boolean;
  onClose: () => void;
}

const DEEP_PROMPT_REGEX =
  /\b(explain|analyze|compare|contrast|architect|architecture|tradeoff|trade-offs|strategy|optimize|debug|refactor|design|why|how does|step by step|deep dive|pros and cons)\b/i;

export function computeThinkingIntensity(prompt: string): number {
  const trimmed = prompt.trim();
  if (!trimmed) return 18;

  const lengthScore = Math.min(55, (trimmed.length / 220) * 55);
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const wordScore = Math.min(25, (words / 35) * 25);
  const depthBonus = DEEP_PROMPT_REGEX.test(trimmed) ? 20 : 0;
  const multiClauseBonus = (trimmed.match(/[,.;:?]/g)?.length ?? 0) >= 2 ? 10 : 0;

  return Math.max(8, Math.min(100, Math.round(10 + lengthScore + wordScore + depthBonus + multiClauseBonus)));
}
const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', 'n': 'ⁿ',
};

function formatCleanMath(text: string): string {
  return text
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+?)\$/g, '$1')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\cdot/g, '·')
    .replace(/\\approx/g, '≈')
    .replace(/\\pm/g, '±')
    .replace(/\^\{([0-9+\-=()n]+)\}/g, (_, exp: string) =>
      exp.split('').map((ch) => SUPERSCRIPTS[ch] ?? ch).join('')
    )
    .replace(/\^([0-9n])/g, (_, ch: string) => SUPERSCRIPTS[ch] ?? `^${ch}`);
}


const QUICK_PROMPTS = [
  {
    label: 'Short prompt',
    text: 'hey quinn, quick tip for staying focused?',
  },
  {
    label: 'Deep prompt',
    text: 'Compare WebSockets vs Server-Sent Events for real-time chat architecture, including scaling tradeoffs and reconnect handling.',
  },
];

export function QuinnAssistant({ isOpen, onClose }: QuinnAssistantProps) {
  const [messages, setMessages] = useState<QuinnMessage[]>([
    {
      id: 'quinn-welcome',
      role: 'quinn',
      text: "I'm Quinn. Ask anything—I'll keep it short, reliable, and match your vibe.",
    },
  ]);
  const [prompt, setPrompt] = useState('');
  const [manualIntensity, setManualIntensity] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeIntensity, setActiveIntensity] = useState(20);
  const [error, setError] = useState<string | null>(null);
  const [previousInteractionId, setPreviousInteractionId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const computedIntensity = useMemo(() => computeThinkingIntensity(prompt), [prompt]);
  const displayIntensity = isLoading
    ? activeIntensity
    : manualIntensity !== null
      ? manualIntensity
      : computedIntensity;

  if (!isOpen) return null;

  const sendPrompt = async (rawText: string, overrideIntensity?: number) => {
    const clean = rawText.trim();
    if (!clean || isLoading) return;

    const intensity = overrideIntensity ?? manualIntensity ?? computeThinkingIntensity(clean);
    const userMsg: QuinnMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      intensity,
    };

    const recentUserSamples = messages
      .filter((m) => m.role === 'user')
      .slice(-3)
      .map((m) => m.text);

    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setError(null);
    setActiveIntensity(intensity);
    setIsLoading(true);

    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    });

    try {
      const response = await fetch('/api/quinn/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: clean,
          previousInteractionId,
          styleSamples: recentUserSamples,
        }),
      });

      const data = (await response.json()) as {
        reply?: string;
        interactionId?: string;
        error?: string;
      };

      if (!response.ok || !data.reply) {
        throw new Error(data.error || 'Quinn could not respond right now.');
      }

      if (data.interactionId) {
        setPreviousInteractionId(data.interactionId);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `q-${Date.now()}`,
          role: 'quinn',
          text: data.reply!,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setIsLoading(false);
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      });
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendPrompt(prompt);
  };

  const handleReset = () => {
    setMessages([
      {
        id: 'quinn-welcome',
        role: 'quinn',
        text: "I'm Quinn. Ask anything—I'll keep it short, reliable, and match your vibe.",
      },
    ]);
    setPreviousInteractionId(null);
    setError(null);
    setManualIntensity(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Quinn AI Assistant"
    >
      <div className="animate-overlay-enter flex h-[min(680px,92vh)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600/10 text-blue-600 dark:bg-sky-500/15 dark:text-sky-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Quinn</h2>
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  Adaptive AI
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Short, reliable answers • Adapts to your style
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Reset conversation"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Quinn"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 3D Loader & Thinking Intensity Demo Strip */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-200/80 bg-slate-950 shadow-inner dark:border-slate-800">
              <QuinnLoader
                thinkingIntensity={displayIntensity}
                size={76}
                label={isLoading ? 'Quinn is thinking' : 'Quinn loader preview'}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {isLoading ? 'Quinn is thinking…' : '3D Orbit Loader'}
                </span>
                <span className="rounded bg-blue-600/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-blue-700 dark:bg-sky-500/15 dark:text-sky-300">
                  intensity: {displayIntensity}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {displayIntensity < 35
                  ? 'Slow & wide orbit for quick prompts'
                  : displayIntensity < 70
                    ? 'Balanced orbit for standard prompts'
                    : 'Fast & tight orbit for deep prompts'}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setManualIntensity(null);
                      setPrompt(item.text);
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-500 dark:hover:text-sky-300"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1 sm:w-44">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <label htmlFor="quinn-intensity-slider">Intensity demo</label>
              {manualIntensity !== null && (
                <button
                  type="button"
                  onClick={() => setManualIntensity(null)}
                  className="text-blue-600 hover:underline dark:text-sky-400"
                >
                  Auto
                </button>
              )}
            </div>
            <input
              id="quinn-intensity-slider"
              type="range"
              min={0}
              max={100}
              value={displayIntensity}
              onChange={(e) => setManualIntensity(Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer accent-blue-600 dark:accent-sky-400"
            />
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`animate-msg-enter flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white dark:bg-sky-600'
                    : 'border border-slate-200 bg-slate-100 text-slate-800 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-100'
                }`}
              >
                {msg.role === 'quinn' && (
                  <div className="mb-0.5 text-[11px] font-semibold tracking-wide text-blue-600 uppercase dark:text-sky-400">
                    Quinn
                  </div>
                )}
                <p className="whitespace-pre-wrap">{formatCleanMath(msg.text)}</p>
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="animate-msg-enter flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-950">
                <QuinnLoader thinkingIntensity={activeIntensity} size={46} />
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                Quinn is thinking… (intensity {activeIntensity}/100)
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Quick Prompt Input */}
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
        >
          <input
            type="text"
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              if (manualIntensity !== null) setManualIntensity(null);
            }}
            placeholder="Ask Quinn anything—short or deep…"
            aria-label="Prompt for Quinn"
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-500"
          />
          <button
            type="submit"
            disabled={!prompt.trim() || isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
          >
            <Send className="h-4 w-4" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
}
