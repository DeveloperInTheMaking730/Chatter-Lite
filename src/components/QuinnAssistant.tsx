import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import {
  Clock,
  GripHorizontal,
  Mic,
  Minimize2,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { QuinnAutomationSettings } from '../types/chat';
import { renderTextWithAnimatedEmojis } from '../lib/emojiAnim';
import { QuinnLoader } from './QuinnLoader';

export interface QuinnMessage {
  id: string;
  role: 'user' | 'quinn';
  text: string;
  intensity?: number;
}

interface QuinnAssistantProps {
  isOpen: boolean;
  initialTab?: 'chat' | 'controls';
  settings: QuinnAutomationSettings;
  autoAwayText?: string;
  onUpdateSetting: <K extends keyof QuinnAutomationSettings>(
    key: K,
    value: QuinnAutomationSettings[K]
  ) => void;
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

export function QuinnAssistant({
  isOpen,
  initialTab = 'chat',
  settings,
  autoAwayText,
  onUpdateSetting,
  onClose,
}: QuinnAssistantProps) {
  const [activeTab, setActiveTab] = useState<'chat' | 'controls'>(initialTab);
  const [messages, setMessages] = useState<QuinnMessage[]>([
    {
      id: 'quinn-welcome',
      role: 'quinn',
      text: "I'm Quinn. Ask anything—or switch to Auto & AI Controls to manage voice captions, away replies, style matching, and call automation.",
    },
  ]);
  const [prompt, setPrompt] = useState('');
  const [manualIntensity, setManualIntensity] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeIntensity, setActiveIntensity] = useState(20);
  const [error, setError] = useState<string | null>(null);
  const [previousInteractionId, setPreviousInteractionId] = useState<string | null>(null);
  const [panelOffset, setPanelOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDraggingPanel, setIsDraggingPanel] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const suppressBackdropCloseRef = useRef(false);
  const dragSessionRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    minDx: number;
    maxDx: number;
    minDy: number;
    maxDy: number;
    latestX: number;
    latestY: number;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setIsDraggingPanel(false);
      dragSessionRef.current = null;
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    const clampPanelIntoViewport = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      let adjustX = 0;
      let adjustY = 0;
      const margin = 8;
      if (rect.left < margin) adjustX = margin - rect.left;
      else if (rect.right > window.innerWidth - margin) adjustX = window.innerWidth - margin - rect.right;
      if (rect.top < margin) adjustY = margin - rect.top;
      else if (rect.bottom > window.innerHeight - margin) adjustY = window.innerHeight - margin - rect.bottom;
      if (adjustX !== 0 || adjustY !== 0) {
        setPanelOffset((prev) => ({
          x: Math.round(prev.x + adjustX),
          y: Math.round(prev.y + adjustY),
        }));
      }
    };
    requestAnimationFrame(clampPanelIntoViewport);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', clampPanelIntoViewport);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', clampPanelIntoViewport);
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
    };
  }, [isOpen, onClose]);

  const computedIntensity = useMemo(() => computeThinkingIntensity(prompt), [prompt]);
  const displayIntensity = isLoading
    ? activeIntensity
    : manualIntensity !== null
      ? manualIntensity
      : computedIntensity;

  const controlItems: Array<{
    key: keyof QuinnAutomationSettings;
    title: string;
    description: string;
    icon: typeof Wand2;
  }> = [
    {
      key: 'liveVoiceCaptions',
      title: 'Live AI Voice Captions',
      description: 'Automatically transcribe speech into text while playing voice messages.',
      icon: Mic,
    },
    {
      key: 'autoAwayReply',
      title: 'Away Auto-Reply Automation',
      description: settings.autoAwayReply && autoAwayText
        ? `Active reply: "${autoAwayText}"`
        : 'Automatically send your away message once per chat when someone messages you.',
      icon: Clock,
    },
    {
      key: 'adaptiveChatStyle',
      title: 'Quinn Adaptive Style Matching',
      description: 'Mirror your tone, formality, and pacing when chatting with Quinn.',
      icon: Wand2,
    },
    {
      key: 'autoMinimizeCalls',
      title: 'Auto-Minimize Video Calls on Switch',
      description: 'Automatically shrink video calls into a floating window when you switch apps or tabs.',
      icon: Minimize2,
    },
  ];

  const activeControlCount = controlItems.filter((item) => settings[item.key]).length;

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
          adaptiveStyle: settings.adaptiveChatStyle,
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
        text: "I'm Quinn. Ask anything—or switch to Auto & AI Controls to manage voice captions, away replies, style matching, and call automation.",
      },
    ]);
    setPreviousInteractionId(null);
    setError(null);
    setManualIntensity(null);
  };

  const handleHeaderPointerDown = (ev: PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    const target = ev.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, a, [role="tab"]')) {
      return;
    }
    const panel = panelRef.current;
    if (!panel) return;

    const rect = panel.getBoundingClientRect();
    const margin = 8;
    const minDx = Math.min(margin - rect.left, window.innerWidth - margin - rect.right);
    const maxDx = Math.max(margin - rect.left, window.innerWidth - margin - rect.right);
    const minDy = Math.min(margin - rect.top, window.innerHeight - margin - rect.bottom);
    const maxDy = Math.max(margin - rect.top, window.innerHeight - margin - rect.bottom);

    dragSessionRef.current = {
      pointerId: ev.pointerId,
      startClientX: ev.clientX,
      startClientY: ev.clientY,
      originX: panelOffset.x,
      originY: panelOffset.y,
      minDx,
      maxDx,
      minDy,
      maxDy,
      latestX: panelOffset.x,
      latestY: panelOffset.y,
    };
    setIsDraggingPanel(true);

    try {
      ev.currentTarget.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
  };

  const handleHeaderPointerMove = (ev: PointerEvent<HTMLDivElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== ev.pointerId) return;

    const rawDx = ev.clientX - session.startClientX;
    const rawDy = ev.clientY - session.startClientY;
    const clampedDx = Math.min(session.maxDx, Math.max(session.minDx, rawDx));
    const clampedDy = Math.min(session.maxDy, Math.max(session.minDy, rawDy));

    session.latestX = Math.round(session.originX + clampedDx);
    session.latestY = Math.round(session.originY + clampedDy);

    if (dragRafRef.current === null) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        const cur = dragSessionRef.current;
        const panel = panelRef.current;
        if (!cur || !panel) return;
        panel.style.transform = `translate3d(${cur.latestX}px, ${cur.latestY}px, 0)`;
      });
    }
  };

  const finishHeaderDrag = (ev: PointerEvent<HTMLDivElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== ev.pointerId) return;

    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }

    try {
      if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
        ev.currentTarget.releasePointerCapture(ev.pointerId);
      }
    } catch {
      // Ignore pointer capture errors
    }

    setPanelOffset({ x: session.latestX, y: session.latestY });

    suppressBackdropCloseRef.current = true;
    window.setTimeout(() => {
      suppressBackdropCloseRef.current = false;
    }, 80);

    dragSessionRef.current = null;
    setIsDraggingPanel(false);
  };

  const isMovedFromCenter = Math.abs(panelOffset.x) > 4 || Math.abs(panelOffset.y) > 4;

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Quinn AI & Automation Hub"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !suppressBackdropCloseRef.current) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        style={{ transform: `translate3d(${panelOffset.x}px, ${panelOffset.y}px, 0)` }}
        className={`w-full max-w-2xl will-change-transform ${
          isDraggingPanel ? 'transition-none' : 'transition-transform duration-200 ease-out'
        }`}
      >
        <div
          className={`animate-overlay-enter flex h-[min(700px,92vh)] w-full flex-col overflow-hidden rounded-2xl border bg-white shadow-2xl dark:bg-slate-900 ${
            isDraggingPanel
              ? 'border-blue-400 ring-2 ring-blue-500/25 dark:border-sky-500 dark:ring-sky-400/25'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          {/* Header (drag handle) */}
          <div
            onPointerDown={handleHeaderPointerDown}
            onPointerMove={handleHeaderPointerMove}
            onPointerUp={finishHeaderDrag}
            onPointerCancel={finishHeaderDrag}
            onDoubleClick={(e) => {
              const target = e.target as HTMLElement | null;
              if (!target?.closest('button, input, textarea, select, a, [role="tab"]')) {
                setPanelOffset({ x: 0, y: 0 });
              }
            }}
            title="Drag to move Quinn anywhere on screen (double-click to re-center)"
            className={`relative flex flex-col gap-2.5 border-b border-slate-200 px-4 pt-2 pb-3 touch-none select-none dark:border-slate-800 ${
              isDraggingPanel ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <div className="pointer-events-none flex w-full items-center justify-center text-slate-300 dark:text-slate-600">
              <GripHorizontal className="h-3.5 w-4" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600/10 text-blue-600 dark:bg-sky-500/15 dark:text-sky-400">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Quinn</h2>
                    <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      {activeControlCount}/{controlItems.length} Active
                    </span>
                  </div>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    Assistant, safety moderation &amp; automation hub
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {isMovedFromCenter && (
                  <button
                    type="button"
                    onClick={() => setPanelOffset({ x: 0, y: 0 })}
                    className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    title="Re-center Quinn window"
                  >
                    Center
                  </button>
                )}
                {activeTab === 'chat' && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    title="Reset conversation"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                )}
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

          {/* Mode Tabs */}
          <div
            role="tablist"
            aria-label="Quinn tabs"
            className="grid w-full grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'chat'}
              onClick={() => setActiveTab('chat')}
              className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                activeTab === 'chat'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Chat with Quinn</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'controls'}
              onClick={() => setActiveTab('controls')}
              className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                activeTab === 'controls'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Auto &amp; AI Controls ({activeControlCount}/{controlItems.length})</span>
            </button>
          </div>
        </div>

        {activeTab === 'controls' ? (
          <div key="controls" className="animate-panel-enter flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50/75 px-3.5 py-2.5 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/35 dark:text-blue-200">
              Username &amp; avatar safety moderation and 4K/8K image compression are always active to protect the community and save storage. Manage optional automation below.
            </div>

            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/40">
              {controlItems.map((item) => {
                const Icon = item.icon;
                const enabled = settings[item.key];
                return (
                  <div key={item.key} className="flex items-center justify-between gap-4 py-3.5">
                    <div className="flex min-w-0 items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                          enabled
                            ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={item.title}
                      onClick={() => onUpdateSetting(item.key, !enabled)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        enabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          enabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div key="chat" className="animate-panel-enter flex min-h-0 flex-1 flex-col">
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
                    className={`max-w-[85%] min-w-0 overflow-hidden rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'rounded-tr-md bg-blue-600 text-white dark:bg-sky-600'
                        : 'rounded-tl-md border border-slate-200 bg-slate-100 text-slate-800 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-100'
                    }`}
                  >
                    {msg.role === 'quinn' && (
                      <div className="mb-0.5 text-[11px] font-semibold tracking-wide text-blue-600 uppercase dark:text-sky-400">
                        Quinn
                      </div>
                    )}
                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                      {renderTextWithAnimatedEmojis(formatCleanMath(msg.text), 'chat', `quinn-${msg.id}`)}
                    </p>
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
                <div className="animate-banner-enter rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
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
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-500"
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
        )}
        </div>
      </div>
    </div>
  );
}
