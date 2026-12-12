import { useEffect, useState, type FormEvent } from 'react';
import { BarChart3, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import type { PollData } from '../types/chat';

interface CreatePollModalProps {
  isOpen: boolean;
  groupName: string;
  onClose: () => void;
  onCreatePoll: (poll: PollData) => Promise<void> | void;
}

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 8;

interface DraftPollOption {
  id: string;
  text: string;
}

function createDraftPollOptions(): DraftPollOption[] {
  return [
    { id: crypto.randomUUID(), text: '' },
    { id: crypto.randomUUID(), text: '' },
  ];
}

export function CreatePollModal({
  isOpen,
  groupName,
  onClose,
  onCreatePoll,
}: CreatePollModalProps) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<DraftPollOption[]>(createDraftPollOptions);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setQuestion('');
    setOptions(createDraftPollOptions());
    setAllowMultiple(false);
    setError(null);
    setIsSubmitting(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleOptionChange = (id: string, value: string) => {
    setOptions((prev) => prev.map((opt) => (opt.id === id ? { ...opt, text: value } : opt)));
    if (error) setError(null);
  };

  const handleAddOption = () => {
    if (options.length >= MAX_OPTIONS) return;
    setOptions((prev) => [...prev, { id: crypto.randomUUID(), text: '' }]);
    if (error) setError(null);
  };

  const handleRemoveOption = (id: string) => {
    if (options.length <= MIN_OPTIONS) return;
    setOptions((prev) => prev.filter((opt) => opt.id !== id));
    if (error) setError(null);
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (isSubmitting) return;

    const cleanQuestion = question.trim().slice(0, 200);
    if (!cleanQuestion) {
      setError('Enter a poll question.');
      return;
    }

    const cleanedOptions: string[] = [];
    const seenLower = new Set<string>();
    for (const rawOpt of options) {
      const clean = rawOpt.text.trim().slice(0, 100);
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seenLower.has(lower)) {
        setError('Poll options must be distinct.');
        return;
      }
      seenLower.add(lower);
      cleanedOptions.push(clean);
    }

    if (cleanedOptions.length < MIN_OPTIONS) {
      setError('Add at least 2 poll options.');
      return;
    }

    const poll: PollData = {
      question: cleanQuestion,
      allowMultiple,
      closed: false,
      options: cleanedOptions.map((text, idx) => ({
        id: `opt_${idx + 1}`,
        text,
        votes: [],
      })),
    };

    setError(null);
    setIsSubmitting(true);
    try {
      await onCreatePoll(poll);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create poll.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-poll-title"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div className="animate-overlay-enter flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
              <BarChart3 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="create-poll-title"
                className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Create Community Poll
              </h2>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Post to {groupName}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close create poll modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="poll-question-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Question
                </label>
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {question.length}/200
                </span>
              </div>
              <input
                id="poll-question-input"
                type="text"
                maxLength={200}
                autoFocus
                value={question}
                onChange={(e) => {
                  setQuestion(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Where should we meet this weekend?"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Options ({options.length}/{MAX_OPTIONS})
                </span>
                {options.length < MAX_OPTIONS && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleAddOption}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-600 transition-colors hover:bg-blue-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400 dark:hover:bg-slate-700"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Option</span>
                  </button>
                )}
              </div>

              <div className="mt-2 space-y-2">
                {options.map((opt, idx) => (
                  <div key={opt.id} className="animate-panel-enter flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={100}
                      value={opt.text}
                      onChange={(e) => handleOptionChange(opt.id, e.target.value)}
                      placeholder={`Option ${idx + 1}`}
                      aria-label={`Poll option ${idx + 1}`}
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                    />
                    {options.length > MIN_OPTIONS && (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => handleRemoveOption(opt.id)}
                        aria-label={`Remove option ${idx + 1}`}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Allow multiple choices
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Let group members pick more than one option
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={allowMultiple}
                aria-label="Allow multiple choices"
                disabled={isSubmitting}
                onClick={() => setAllowMultiple((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  allowMultiple
                    ? 'bg-blue-600'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
                    allowMultiple ? 'translate-x-5.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {error && (
              <p
                role="alert"
                className="animate-banner-enter rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                {error}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5 dark:border-slate-800">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Posting...</span>
                </>
              ) : (
                <>
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span>Post Poll</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
