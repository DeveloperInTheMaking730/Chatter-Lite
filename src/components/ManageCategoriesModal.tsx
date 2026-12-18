import { useEffect, useState, type FormEvent } from 'react';
import { FolderKanban, Plus, Trash2, Users, User, X } from 'lucide-react';
import {
  CATEGORY_COLOR_META,
  getCategoriesForScope,
  type CategoryColorId,
  type CategoryScope,
  type ChatCategory,
} from '../lib/chatCategories';
import type { ChatThread } from '../types/chat';

interface ManageCategoriesModalProps {
  isOpen: boolean;
  categories: ChatCategory[];
  threads: ChatThread[];
  assignments: Record<string, string>;
  initialScope?: CategoryScope;
  onClose: () => void;
  onCreateCategory: (name: string, color: CategoryColorId, appliesTo: CategoryScope) => string;
  onDeleteCustomCategory: (categoryId: string) => void;
  onAssignThreadCategory: (threadCode: string, categoryId: string | null) => void;
}

const COLOR_KEYS = Object.keys(CATEGORY_COLOR_META) as CategoryColorId[];

export function ManageCategoriesModal({
  isOpen,
  categories,
  threads,
  assignments,
  initialScope = 'all',
  onClose,
  onCreateCategory,
  onDeleteCustomCategory,
  onAssignThreadCategory,
}: ManageCategoriesModalProps) {
  const [tab, setTab] = useState<'contacts' | 'groups'>(
    initialScope === 'groups' ? 'groups' : 'contacts'
  );
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<CategoryColorId>('blue');
  const [newScope, setNewScope] = useState<CategoryScope>(initialScope);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTab(initialScope === 'groups' ? 'groups' : 'contacts');
    setNewScope(initialScope);
    setNewName('');
    setNewColor('blue');
    setError(null);
  }, [isOpen, initialScope]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const contacts = threads.filter((t) => !t.isGroup);
  const groups = threads.filter((t) => Boolean(t.isGroup));
  const visibleThreads = tab === 'groups' ? groups : contacts;
  const scopedCategories = getCategoriesForScope(categories, tab);
  const customCategories = categories.filter((c) => !c.builtIn);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim().slice(0, 24);
    if (!trimmed) {
      setError('Enter a category name.');
      return;
    }
    const duplicate = categories.some(
      (c) => c.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      setError(`Category "${trimmed}" already exists.`);
      return;
    }
    onCreateCategory(trimmed, newColor, newScope);
    setNewName('');
    setError(null);
  };

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manage-categories-title"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="animate-overlay-enter flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
              <FolderKanban className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2
                id="manage-categories-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Categories for Contacts &amp; Groups
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Create custom categories and organize your chats
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close categories manager"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Create New Category Form */}
          <form
            onSubmit={handleCreate}
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
          >
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="new-category-name"
                className="text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                New Category
              </label>
              <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
                {(['contacts', 'groups', 'all'] as CategoryScope[]).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => setNewScope(scope)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      newScope === scope
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {scope === 'contacts' ? 'Contacts' : scope === 'groups' ? 'Groups' : 'Both'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                id="new-category-name"
                type="text"
                maxLength={24}
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Roommates, Design Team, VIP..."
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Color:
              </span>
              {COLOR_KEYS.map((colorId) => {
                const meta = CATEGORY_COLOR_META[colorId];
                const active = newColor === colorId;
                return (
                  <button
                    key={colorId}
                    type="button"
                    onClick={() => setNewColor(colorId)}
                    title={meta.label}
                    aria-label={`${meta.label} color`}
                    aria-pressed={active}
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full border transition-transform ${
                      active
                        ? 'scale-110 border-slate-900 ring-2 ring-blue-500/30 dark:border-white'
                        : 'border-transparent hover:scale-105'
                    }`}
                  >
                    <span className={`h-3.5 w-3.5 rounded-full ${meta.dotClass}`} />
                  </button>
                );
              })}
            </div>

            {error && (
              <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
          </form>

          {/* Custom Categories List */}
          {customCategories.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Custom Categories
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {customCategories.map((cat) => {
                  const meta = CATEGORY_COLOR_META[cat.color];
                  return (
                    <span
                      key={cat.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                      <span>{cat.name}</span>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        ({cat.appliesTo === 'all' ? 'Both' : cat.appliesTo})
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteCustomCategory(cat.id)}
                        aria-label={`Delete ${cat.name} category`}
                        className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Assign Categories to Contacts & Groups */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Assign Chats
              </h3>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setTab('contacts')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    tab === 'contacts'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <User className="h-3 w-3" />
                  <span>Contacts ({contacts.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('groups')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    tab === 'groups'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Users className="h-3 w-3" />
                  <span>Groups ({groups.length})</span>
                </button>
              </div>
            </div>

            {visibleThreads.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No {tab === 'groups' ? 'groups' : 'contacts'} yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {visibleThreads.map((thread) => {
                  const assignedId = assignments[thread.code] ?? '';
                  const label = thread.isGroup
                    ? thread.name
                    : thread.name !== thread.code
                      ? thread.name
                      : `Peer ${thread.code}`;
                  return (
                    <div
                      key={thread.code}
                      className="flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {label}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                          {thread.code}
                        </p>
                      </div>
                      <select
                        value={assignedId}
                        aria-label={`Category for ${label}`}
                        onChange={(e) =>
                          onAssignThreadCategory(
                            thread.code,
                            e.target.value ? e.target.value : null
                          )
                        }
                        className="w-40 shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <option value="">Uncategorized</option>
                        {scopedCategories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-slate-100 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[38px] items-center rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
