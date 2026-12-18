import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Disc,
  LayoutGrid,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  X,
  Zap,
} from 'lucide-react';

export type QuickMessagesViewMode = 'wheel' | 'buttons';

export const MAX_QUICK_MESSAGES_PER_CHAT = 12;
export const MAX_QUICK_MESSAGE_LENGTH = 120;

export const DEFAULT_QUICK_MESSAGES: readonly string[] = [
  'On my way!',
  'Sounds good',
  'Be right there',
  'Give me 5 mins',
  'Running a bit late',
  'Got it, thanks!',
  'Can I call you?',
  'Talk soon!',
];

const QUICK_MESSAGES_BY_CHAT_STORAGE_KEY = 'chatterlite_quick_messages_by_chat_v1';

export function readQuickMessagesByChat(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(QUICK_MESSAGES_BY_CHAT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};

    const clean: Record<string, string[]> = {};
    for (const [code, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      const sanitized = list
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().slice(0, MAX_QUICK_MESSAGE_LENGTH))
        .filter((item) => item.length > 0)
        .slice(0, MAX_QUICK_MESSAGES_PER_CHAT);
      if (sanitized.length > 0) {
        clean[code] = sanitized;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function persistQuickMessagesByChat(map: Record<string, string[]>): void {
  try {
    localStorage.setItem(QUICK_MESSAGES_BY_CHAT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function resolveQuickMessagesForChat(
  byChat: Record<string, string[]>,
  chatCode: string | null | undefined
): { messages: string[]; isCustomized: boolean } {
  if (chatCode && Array.isArray(byChat[chatCode]) && byChat[chatCode].length > 0) {
    return { messages: byChat[chatCode], isCustomized: true };
  }
  return { messages: [...DEFAULT_QUICK_MESSAGES], isCustomized: false };
}

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function buildAnnularSectorPath(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startAngle: number,
  endAngle: number
): string {
  const outerStart = polarToCartesian(cx, cy, outerRadius, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerRadius, endAngle);
  const innerEnd = polarToCartesian(cx, cy, innerRadius, endAngle);
  const innerStart = polarToCartesian(cx, cy, innerRadius, startAngle);
  const largeArcFlag = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArcFlag} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function abbreviateWheelLabel(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(3, maxChars - 1)).trimEnd()}…`;
}

interface QuickMessagePanelProps {
  isOpen: boolean;
  peerName: string;
  peerCode: string;
  mode: QuickMessagesViewMode;
  messages: string[];
  isCustomized: boolean;
  cycledIdx?: number | null;
  onClose: () => void;
  onChangeMode: (mode: QuickMessagesViewMode) => void;
  onSendQuickMessage: (text: string) => void;
  onSaveChatMessages: (messages: string[]) => void;
  onResetChatMessages: () => void;
}

export function QuickMessagePanel({
  isOpen,
  peerName,
  peerCode,
  mode,
  messages,
  isCustomized,
  cycledIdx = null,
  onClose,
  onChangeMode,
  onSendQuickMessage,
  onSaveChatMessages,
  onResetChatMessages,
}: QuickMessagePanelProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftItems, setDraftItems] = useState<string[]>(messages);
  const [newMessageInput, setNewMessageInput] = useState('');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [lastSentLabel, setLastSentLabel] = useState<string | null>(null);
  const newInputId = useId();

  useEffect(() => {
    if (!isOpen) {
      setIsEditing(false);
      setHoveredIdx(null);
      setNewMessageInput('');
      setLastSentLabel(null);
    }
  }, [isOpen]);

  useEffect(() => {
    setIsEditing(false);
    setHoveredIdx(null);
    setNewMessageInput('');
    setLastSentLabel(null);
  }, [peerCode]);

  useEffect(() => {
    if (!isEditing) {
      setDraftItems(messages);
    }
  }, [messages, isEditing]);

  useEffect(() => {
    if (!lastSentLabel) return;
    const timer = window.setTimeout(() => setLastSentLabel(null), 1600);
    return () => window.clearTimeout(timer);
  }, [lastSentLabel]);

  const wheelSlices = useMemo(() => {
    const count = Math.max(1, messages.length);
    const step = 360 / count;
    const cx = 150;
    const cy = 150;
    const outerRadius = 142;
    const innerRadius = 52;
    const labelRadius = count <= 4 ? 97 : count <= 8 ? 100 : 104;
    const maxLabelChars = count <= 4 ? 15 : count <= 6 ? 13 : count <= 9 ? 11 : 9;

    return messages.map((msg, idx) => {
      const startAngle = idx * step - step / 2;
      const endAngle = startAngle + step;
      const midAngle = idx * step;
      const labelPos = polarToCartesian(cx, cy, labelRadius, midAngle);
      const path =
        count === 1
          ? ''
          : buildAnnularSectorPath(cx, cy, innerRadius, outerRadius, startAngle, endAngle);

      return {
        idx,
        msg,
        shortLabel: abbreviateWheelLabel(msg, maxLabelChars),
        path,
        labelX: labelPos.x,
        labelY: labelPos.y,
      };
    });
  }, [messages]);

  if (!isOpen) return null;

  const handleSend = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    onSendQuickMessage(clean);
    setLastSentLabel(clean);
  };

  const commitDraftChanges = (nextItems: string[]) => {
    const cleaned = nextItems
      .map((item) => item.trim().slice(0, MAX_QUICK_MESSAGE_LENGTH))
      .filter((item) => item.length > 0)
      .slice(0, MAX_QUICK_MESSAGES_PER_CHAT);
    setDraftItems(nextItems);
    if (cleaned.length > 0) {
      onSaveChatMessages(cleaned);
    }
  };

  const handleDraftItemChange = (index: number, value: string) => {
    const next = [...draftItems];
    next[index] = value.slice(0, MAX_QUICK_MESSAGE_LENGTH);
    commitDraftChanges(next);
  };

  const handleMoveDraftItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draftItems.length) return;
    const next = [...draftItems];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    commitDraftChanges(next);
  };

  const handleRemoveDraftItem = (index: number) => {
    if (draftItems.length <= 1) return;
    const next = draftItems.filter((_, i) => i !== index);
    commitDraftChanges(next);
  };

  const handleAddDraftItem = (e: FormEvent) => {
    e.preventDefault();
    if (draftItems.length >= MAX_QUICK_MESSAGES_PER_CHAT) return;
    const clean = newMessageInput.trim().slice(0, MAX_QUICK_MESSAGE_LENGTH);
    if (!clean) return;
    const next = [...draftItems, clean];
    setNewMessageInput('');
    commitDraftChanges(next);
  };

  const handleReset = () => {
    onResetChatMessages();
    setDraftItems([...DEFAULT_QUICK_MESSAGES]);
  };

  const activeIdx = hoveredIdx !== null ? hoveredIdx : cycledIdx;
  const activePreviewMessage =
    activeIdx !== null && messages[activeIdx] ? messages[activeIdx] : null;

  return (
    <div
      data-quick-messages-panel
      role="dialog"
      aria-label={`Quick messages for ${peerName}`}
      className="animate-popover-enter absolute bottom-full left-0 z-40 mb-3 flex max-h-[65dvh] w-[calc(100vw-1.5rem)] max-w-[24.5rem] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/85 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/65">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <h3 className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
              Quick Messages
            </h3>
            {isCustomized && (
              <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
                Custom
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {isEditing ? `Editing for ${peerName}` : `One-tap replies for ${peerName}`}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isEditing && (
            <div
              role="group"
              aria-label="Quick message view mode"
              className="grid grid-cols-2 gap-0.5 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
            >
              <button
                type="button"
                onClick={() => onChangeMode('wheel')}
                aria-pressed={mode === 'wheel'}
                title="Wheel view"
                className={`inline-flex min-h-[30px] items-center justify-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  mode === 'wheel'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Disc className="h-3 w-3" />
                <span>Wheel</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('buttons')}
                aria-pressed={mode === 'buttons'}
                title="Buttons view"
                className={`inline-flex min-h-[30px] items-center justify-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  mode === 'buttons'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <LayoutGrid className="h-3 w-3" />
                <span>Buttons</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (isEditing) {
                const cleaned = draftItems
                  .map((item) => item.trim().slice(0, MAX_QUICK_MESSAGE_LENGTH))
                  .filter((item) => item.length > 0);
                if (cleaned.length > 0) {
                  onSaveChatMessages(cleaned);
                } else {
                  setDraftItems(messages);
                }
              } else {
                setDraftItems(messages);
              }
              setIsEditing((prev) => !prev);
            }}
            aria-pressed={isEditing}
            aria-label={isEditing ? 'Finish editing quick messages' : 'Edit quick messages for this chat'}
            title={isEditing ? 'Done editing' : 'Edit messages for this chat'}
            className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              isEditing
                ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {isEditing ? (
              <>
                <Check className="h-3 w-3" />
                <span>Done</span>
              </>
            ) : (
              <>
                <Pencil className="h-3 w-3" />
                <span>Edit</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quick Messages"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5">
        {isEditing ? (
          <div key="editing" className="animate-panel-enter space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {draftItems.length}/{MAX_QUICK_MESSAGES_PER_CHAT} quick replies saved for this chat
              </p>
              {isCustomized && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50 whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              {draftItems.map((item, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="w-4 shrink-0 text-center font-mono text-[10px] font-semibold text-slate-400 tabular-nums">
                    {idx + 1}
                  </span>
                  <input
                    type="text"
                    maxLength={MAX_QUICK_MESSAGE_LENGTH}
                    value={item}
                    onChange={(e) => handleDraftItemChange(idx, e.target.value)}
                    placeholder="Enter quick reply..."
                    aria-label={`Quick message ${idx + 1}`}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveDraftItem(idx, -1)}
                      aria-label={`Move message ${idx + 1} up`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draftItems.length - 1}
                      onClick={() => handleMoveDraftItem(idx, 1)}
                      aria-label={`Move message ${idx + 1} down`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={draftItems.length <= 1}
                      onClick={() => handleRemoveDraftItem(idx)}
                      aria-label={`Delete message ${idx + 1}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {draftItems.length < MAX_QUICK_MESSAGES_PER_CHAT ? (
              <form
                onSubmit={handleAddDraftItem}
                className="flex items-center gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800"
              >
                <label htmlFor={newInputId} className="sr-only">
                  Add a new quick message
                </label>
                <input
                  id={newInputId}
                  type="text"
                  maxLength={MAX_QUICK_MESSAGE_LENGTH}
                  value={newMessageInput}
                  onChange={(e) => setNewMessageInput(e.target.value)}
                  placeholder="Add an everyday message..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!newMessageInput.trim()}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </form>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Maximum of {MAX_QUICK_MESSAGES_PER_CHAT} quick messages reached for this chat.
              </p>
            )}
          </div>
        ) : mode === 'wheel' ? (
          <div key="wheel" className="animate-panel-enter flex flex-col items-center">
            <div className="relative flex w-full max-w-[300px] items-center justify-center">
              {messages.length === 1 ? (
                <button
                  type="button"
                  onClick={() => handleSend(messages[0])}
                  className="flex h-52 w-52 flex-col items-center justify-center gap-2 rounded-full border-2 border-blue-200 bg-blue-50/70 p-6 text-center transition-all hover:scale-[1.02] hover:border-blue-500 hover:bg-blue-100/80 dark:border-blue-800 dark:bg-blue-950/40 dark:hover:border-blue-500 dark:hover:bg-blue-950/70"
                >
                  <Send className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                  <span className="line-clamp-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {messages[0]}
                  </span>
                </button>
              ) : (
                <svg
                  viewBox="0 0 300 300"
                  role="group"
                  aria-label="Quick message wheel"
                  className="h-[280px] w-[280px] select-none sm:h-[296px] sm:w-[296px]"
                >
                  {/* Subtle outer rim */}
                  <circle
                    cx="150"
                    cy="150"
                    r="142"
                    className="fill-slate-50 stroke-slate-200 dark:fill-slate-950 dark:stroke-slate-700"
                    strokeWidth="1.5"
                  />

                  {wheelSlices.map((slice) => {
                    const isActive = activeIdx === slice.idx;
                    const altFill = slice.idx % 2 === 0;
                    return (
                      <g
                        key={`${slice.idx}-${slice.msg}`}
                        role="button"
                        tabIndex={0}
                        aria-label={`Send quick message: ${slice.msg}`}
                        onMouseEnter={() => setHoveredIdx(slice.idx)}
                        onMouseLeave={() =>
                          setHoveredIdx((prev) => (prev === slice.idx ? null : prev))
                        }
                        onFocus={() => setHoveredIdx(slice.idx)}
                        onBlur={() =>
                          setHoveredIdx((prev) => (prev === slice.idx ? null : prev))
                        }
                        onClick={() => handleSend(slice.msg)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            handleSend(slice.msg);
                          }
                        }}
                        className="cursor-pointer outline-none"
                      >
                        <path
                          d={slice.path}
                          strokeWidth="1.5"
                          className={`transition-colors duration-150 ${
                            isActive
                              ? 'fill-blue-600 stroke-white dark:fill-blue-500 dark:stroke-slate-900'
                              : altFill
                              ? 'fill-white stroke-slate-200 hover:fill-blue-50 dark:fill-slate-900 dark:stroke-slate-700 dark:hover:fill-blue-950/60'
                              : 'fill-slate-50 stroke-slate-200 hover:fill-blue-50 dark:fill-slate-800/75 dark:stroke-slate-700 dark:hover:fill-blue-950/60'
                          }`}
                        />
                        <text
                          x={slice.labelX}
                          y={slice.labelY}
                          textAnchor="middle"
                          dominantBaseline="central"
                          className={`pointer-events-none text-[10.5px] font-semibold transition-colors duration-150 ${
                            isActive
                              ? 'fill-white'
                              : 'fill-slate-700 dark:fill-slate-200'
                          }`}
                        >
                          {slice.shortLabel}
                        </text>
                      </g>
                    );
                  })}

                  {/* Center Hub */}
                  <circle
                    cx="150"
                    cy="150"
                    r="48"
                    className="fill-white stroke-slate-200 shadow-sm dark:fill-slate-900 dark:stroke-slate-700"
                    strokeWidth="1.5"
                  />
                </svg>
              )}

              {/* Center Hub Overlay Readout */}
              {messages.length > 1 && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="flex h-[84px] w-[84px] flex-col items-center justify-center rounded-full px-2 text-center">
                    {activePreviewMessage ? (
                      <>
                        <span className="line-clamp-3 text-[10px] font-semibold leading-tight text-slate-900 dark:text-slate-100">
                          {activePreviewMessage}
                        </span>
                        <span className="mt-1 text-[9px] font-medium text-blue-600 dark:text-blue-400">
                          Click to send
                        </span>
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        <span className="mt-1 text-[10px] font-semibold leading-tight text-slate-500 dark:text-slate-400">
                          Tap slice
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Full-text Preview Caption below wheel for longer custom phrases */}
            <div className="mt-2 min-h-[20px] w-full text-center">
              {lastSentLabel ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3 w-3" />
                  <span className="truncate max-w-[300px]">Sent &ldquo;{lastSentLabel}&rdquo;</span>
                </span>
              ) : activePreviewMessage ? (
                <p className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-200">
                  {activePreviewMessage}
                </p>
              ) : (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Click any slice or press Alt to cycle
                </p>
              )}
            </div>
          </div>
        ) : (
          <div key="buttons" className="animate-panel-enter space-y-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {messages.map((msg, idx) => {
                const isCycled = cycledIdx === idx;
                return (
                  <button
                    key={`${idx}-${msg}`}
                    type="button"
                    data-no-press-scale="true"
                    onClick={() => handleSend(msg)}
                    className={`ui-press-subtle hover-lift group flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium sm:min-h-[40px] ${
                      isCycled
                        ? 'border-blue-600 bg-blue-50 text-blue-800 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/60 dark:text-blue-200'
                        : 'border-slate-200 bg-slate-50/75 text-slate-800 hover:border-blue-500 hover:bg-blue-50/70 hover:text-blue-800 dark:border-slate-700 dark:bg-slate-800/75 dark:text-slate-100 dark:hover:border-blue-500 dark:hover:bg-blue-950/50 dark:hover:text-blue-200'
                    }`}
                  >
                    <span className="line-clamp-2 min-w-0 leading-snug">{msg}</span>
                    <Send
                      className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                        isCycled
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-slate-400 group-hover:text-blue-600 dark:text-slate-500 dark:group-hover:text-blue-400'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {lastSentLabel ? (
              <div className="flex items-center justify-center gap-1 pt-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                <Check className="h-3 w-3" />
                <span className="truncate max-w-[300px]">Sent &ldquo;{lastSentLabel}&rdquo;</span>
              </div>
            ) : (
              <p className="text-center text-[11px] text-slate-400 dark:text-slate-500">
                Press Alt to cycle quick messages · Enter to send
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
