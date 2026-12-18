import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Coffee,
  Flag,
  Hand,
  LayoutGrid,
  Leaf,
  Lightbulb,
  Loader2,
  Plane,
  Search,
  Smile,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { AnimatedEmoji } from '../lib/emojiAnim';
import { BUILTIN_EMOJI_CATALOG, EMOJI_GROUP_LABELS } from '../lib/emojiData';
import type { EmojiCategoryId, EmojiItem } from '../types/chat';

const RECENT_EMOJIS_STORAGE_KEY = 'chatterlite_recent_emojis_v1';
const MAX_RECENT_EMOJIS = 24;

const DEFAULT_RECENT_EMOJIS: EmojiItem[] = [
  { slug: 'thumbs-up-default', character: '👍', name: 'thumbs up', group: 'people-body' },
  { slug: 'red-heart-default', character: '❤️', name: 'red heart', group: 'smileys-emotion' },
  { slug: 'face-with-tears-of-joy-default', character: '😂', name: 'face with tears of joy', group: 'smileys-emotion' },
  { slug: 'fire-default', character: '🔥', name: 'fire', group: 'animals-nature' },
  { slug: 'party-popper-default', character: '🎉', name: 'party popper', group: 'activities' },
  { slug: 'smiling-face-with-heart-eyes-default', character: '😍', name: 'smiling face with heart-eyes', group: 'smileys-emotion' },
  { slug: 'raising-hands-default', character: '🙌', name: 'raising hands', group: 'people-body' },
  { slug: 'thinking-face-default', character: '🤔', name: 'thinking face', group: 'smileys-emotion' },
  { slug: 'hundred-points-default', character: '💯', name: 'hundred points', group: 'smileys-emotion' },
  { slug: 'sparkles-default', character: '✨', name: 'sparkles', group: 'symbols' },
  { slug: 'rocket-default', character: '🚀', name: 'rocket', group: 'travel-places' },
  { slug: 'clapping-hands-default', character: '👏', name: 'clapping hands', group: 'people-body' },
];

function readRecentEmojis(): EmojiItem[] {
  try {
    const raw = localStorage.getItem(RECENT_EMOJIS_STORAGE_KEY);
    if (!raw) return DEFAULT_RECENT_EMOJIS;
    const parsed = JSON.parse(raw) as EmojiItem[];
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_RECENT_EMOJIS;
    return parsed.filter(
      (item) =>
        item &&
        typeof item.character === 'string' &&
        item.character.length > 0 &&
        typeof item.name === 'string'
    );
  } catch {
    return DEFAULT_RECENT_EMOJIS;
  }
}

export function recordRecentEmoji(emoji: EmojiItem): EmojiItem[] {
  const current = readRecentEmojis();
  const next = [emoji, ...current.filter((item) => item.character !== emoji.character)].slice(
    0,
    MAX_RECENT_EMOJIS
  );
  try {
    localStorage.setItem(RECENT_EMOJIS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

interface CategoryTab {
  id: EmojiCategoryId;
  label: string;
  Icon: typeof Smile;
}

const CATEGORY_TABS: CategoryTab[] = [
  { id: 'recent', label: 'Recent', Icon: Clock },
  { id: 'smileys-emotion', label: EMOJI_GROUP_LABELS['smileys-emotion'], Icon: Smile },
  { id: 'people-body', label: EMOJI_GROUP_LABELS['people-body'], Icon: Hand },
  { id: 'animals-nature', label: EMOJI_GROUP_LABELS['animals-nature'], Icon: Leaf },
  { id: 'food-drink', label: EMOJI_GROUP_LABELS['food-drink'], Icon: Coffee },
  { id: 'activities', label: EMOJI_GROUP_LABELS.activities, Icon: Trophy },
  { id: 'travel-places', label: EMOJI_GROUP_LABELS['travel-places'], Icon: Plane },
  { id: 'objects', label: EMOJI_GROUP_LABELS.objects, Icon: Lightbulb },
  { id: 'symbols', label: EMOJI_GROUP_LABELS.symbols, Icon: Sparkles },
  { id: 'flags', label: EMOJI_GROUP_LABELS.flags, Icon: Flag },
  { id: 'all', label: 'All', Icon: LayoutGrid },
];

interface CachedPage {
  items: EmojiItem[];
  total: number;
  hasMore: boolean;
}

interface EmojiPickerProps {
  isOpen: boolean;
  variant?: 'composer' | 'modal' | 'call';
  title?: string;
  onClose: () => void;
  onSelectEmoji: (emoji: EmojiItem) => void;
}

export function EmojiPicker({
  isOpen,
  variant = 'composer',
  title = 'Emoji Library',
  onClose,
  onSelectEmoji,
}: EmojiPickerProps) {
  const isDarkSurface = variant === 'call';
  const pageSize = 120;

  const [activeCategory, setActiveCategory] = useState<EmojiCategoryId>('smileys-emotion');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [recentEmojis, setRecentEmojis] = useState<EmojiItem[]>(readRecentEmojis);

  const [items, setItems] = useState<EmojiItem[]>(() =>
    BUILTIN_EMOJI_CATALOG.filter((e) => e.group === 'smileys-emotion')
  );
  const [totalCount, setTotalCount] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredEmoji, setHoveredEmoji] = useState<EmojiItem | null>(null);

  const cacheRef = useRef<Map<string, CachedPage>>(new Map());
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      setDebouncedQuery('');
      setHoveredEmoji(null);
      setError(null);
      return;
    }
    setRecentEmojis(readRecentEmojis());
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchQuery, isOpen]);

  const effectiveCategory: EmojiCategoryId = debouncedQuery ? 'all' : activeCategory;

  const fetchEmojiPage = useCallback(
    async (
      category: EmojiCategoryId,
      query: string,
      offset: number,
      signal?: AbortSignal
    ): Promise<CachedPage> => {
      const params = new URLSearchParams();
      if (query) params.set('q', query);
      if (category !== 'all' && category !== 'recent') {
        params.set('category', category);
      }
      params.set('limit', String(pageSize));
      params.set('offset', String(offset));

      const res = await fetch(`/api/emojis?${params.toString()}`, { signal });
      const data = (await res.json().catch(() => ({}))) as {
        items?: EmojiItem[];
        total?: number;
        hasMore?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to load emojis right now.');
      }
      return {
        items: Array.isArray(data.items) ? data.items : [],
        total: typeof data.total === 'number' ? data.total : 0,
        hasMore: Boolean(data.hasMore),
      };
    },
    [pageSize]
  );

  useEffect(() => {
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = null;
    setIsLoadingMore(false);

    if (!isOpen) return;
    if (effectiveCategory === 'recent' && !debouncedQuery) {
      setError(null);
      setIsLoading(false);
      return;
    }

    const cacheKey = `${effectiveCategory}:${debouncedQuery.toLowerCase()}:${pageSize}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setItems(cached.items);
      setTotalCount(cached.total);
      setHasMore(cached.hasMore);
      setError(null);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    fetchEmojiPage(effectiveCategory, debouncedQuery, 0, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        if (cacheRef.current.size >= 20) {
          const oldestKey = cacheRef.current.keys().next().value;
          if (oldestKey) cacheRef.current.delete(oldestKey);
        }
        cacheRef.current.set(cacheKey, page);
        setItems(page.items);
        setTotalCount(page.total);
        setHasMore(page.hasMore);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : 'Unable to load emojis right now.';
        setError(msg);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      controller.abort();
      loadMoreControllerRef.current?.abort();
      loadMoreControllerRef.current = null;
    };
  }, [isOpen, effectiveCategory, debouncedQuery, pageSize, fetchEmojiPage]);

  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore || effectiveCategory === 'recent') return;
    loadMoreControllerRef.current?.abort();
    const controller = new AbortController();
    loadMoreControllerRef.current = controller;
    const reqCategory = effectiveCategory;
    const reqQuery = debouncedQuery;
    const reqOffset = items.length;
    setIsLoadingMore(true);
    try {
      const nextPage = await fetchEmojiPage(reqCategory, reqQuery, reqOffset, controller.signal);
      if (controller.signal.aborted) return;
      const mergedItems = [...items, ...nextPage.items];
      const cacheKey = `${reqCategory}:${reqQuery.toLowerCase()}:${pageSize}`;
      cacheRef.current.set(cacheKey, {
        items: mergedItems,
        total: nextPage.total,
        hasMore: nextPage.hasMore,
      });
      setItems(mergedItems);
      setTotalCount(nextPage.total);
      setHasMore(nextPage.hasMore);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Unable to load more emojis.');
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingMore(false);
      }
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null;
      }
    }
  };

  const visibleEmojis = useMemo(() => {
    if (effectiveCategory === 'recent' && !debouncedQuery) {
      return recentEmojis;
    }
    return items;
  }, [effectiveCategory, debouncedQuery, recentEmojis, items]);

  const handlePick = (emoji: EmojiItem) => {
    const updatedRecent = recordRecentEmoji(emoji);
    setRecentEmojis(updatedRecent);
    onSelectEmoji(emoji);
  };

  if (!isOpen) return null;

  const positionWrapperClass =
    variant === 'modal'
      ? 'fixed inset-x-3 bottom-20 z-50 mx-auto w-auto max-w-sm sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[25rem] sm:-translate-x-1/2 sm:-translate-y-1/2'
      : variant === 'call'
      ? 'fixed bottom-24 left-1/2 z-40 w-[21rem] max-w-[calc(100vw-1.5rem)] -translate-x-1/2 sm:w-[24rem]'
      : 'absolute bottom-full right-0 z-40 mb-3 w-[21.5rem] max-w-full sm:w-[25rem]';

  const enterAnimClass = variant === 'modal' ? 'animate-overlay-enter' : 'animate-popover-enter';

  const surfaceClass = isDarkSurface
    ? 'border-white/15 bg-slate-900/95 text-white backdrop-blur-xl'
    : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

  const headerSurfaceClass = isDarkSurface
    ? 'border-white/10 bg-slate-950/60'
    : 'border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/60';

  const activePreview = hoveredEmoji ?? visibleEmojis[0] ?? null;

  return (
    <div className={positionWrapperClass} data-emoji-picker>
      <div
        role="dialog"
        aria-label={title}
        className={`${enterAnimClass} flex w-full flex-col overflow-hidden rounded-2xl border shadow-2xl ${surfaceClass}`}
      >
      {/* Header */}
      <div className={`flex items-center justify-between gap-2 border-b px-3 py-2 ${headerSurfaceClass}`}>
        <div className="flex min-w-0 items-center gap-2">
          <Smile
            className={`h-4 w-4 shrink-0 ${
              isDarkSurface ? 'text-blue-400' : 'text-blue-600 dark:text-blue-400'
            }`}
          />
          <span className="truncate text-xs font-semibold">{title}</span>
          {totalCount > 0 && effectiveCategory !== 'recent' && (
            <span
              className={`font-mono text-[11px] tabular-nums ${
                isDarkSurface ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              ({totalCount})
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close emoji library"
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors sm:h-7 sm:w-7 ${
            isDarkSurface
              ? 'text-slate-400 hover:bg-white/10 hover:text-white'
              : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Live Search */}
      <div
        className={`border-b px-3 py-2 ${
          isDarkSurface ? 'border-white/10' : 'border-slate-100 dark:border-slate-800'
        }`}
      >
        <div className="relative">
          <Search
            className={`pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${
              isDarkSurface ? 'text-slate-400' : 'text-slate-400 dark:text-slate-500'
            }`}
          />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search emojis (smile, fire, party...)"
            aria-label="Search emojis"
            className={`w-full rounded-xl border py-2 pl-8 pr-8 text-xs focus:outline-none focus:ring-2 [&::-webkit-search-cancel-button]:hidden ${
              isDarkSurface
                ? 'border-white/15 bg-slate-950/80 text-white placeholder:text-slate-400 focus:border-blue-400 focus:ring-blue-500/20'
                : 'border-slate-200 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900'
            }`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear emoji search"
              className={`absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 ${
                isDarkSurface
                  ? 'text-slate-400 hover:bg-white/10 hover:text-white'
                  : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Category Tabs */}
      <div
        role="tablist"
        aria-label="Emoji categories"
        className={`flex items-center gap-1 overflow-x-auto border-b px-2.5 py-1.5 ${
          isDarkSurface
            ? 'border-white/10 bg-slate-950/40'
            : 'border-slate-100 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
        }`}
      >
        {CATEGORY_TABS.map((tab) => {
          const Icon = tab.Icon;
          const selected = !debouncedQuery && activeCategory === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              title={tab.label}
              aria-label={tab.label}
              onClick={() => {
                setActiveCategory(tab.id);
                if (searchQuery) {
                  setSearchQuery('');
                  setDebouncedQuery('');
                }
              }}
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors sm:h-8 sm:w-8 whitespace-nowrap ${
                selected
                  ? 'bg-blue-600 text-white shadow-sm'
                  : isDarkSurface
                  ? 'text-slate-300 hover:bg-white/10 hover:text-white'
                  : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </div>

      {/* Emoji Grid */}
      <div className="h-56 max-h-[42dvh] overflow-y-auto p-2.5 sm:h-64">
        {isLoading && visibleEmojis.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
            <span>Loading emojis...</span>
          </div>
        ) : error && visibleEmojis.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <AlertCircle className="h-6 w-6 text-amber-500" />
            <p className="mt-2 text-xs font-medium">{error}</p>
          </div>
        ) : visibleEmojis.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <Search
              className={`h-6 w-6 ${
                isDarkSurface ? 'text-slate-600' : 'text-slate-300 dark:text-slate-600'
              }`}
            />
            <p className="mt-2 text-xs font-medium">No matching emojis</p>
            <p
              className={`mt-1 text-[11px] ${
                isDarkSurface ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Try searching for a feeling, object, or symbol.
            </p>
          </div>
        ) : (
          <div key={effectiveCategory} className="animate-panel-enter space-y-2.5">
            <div className="grid grid-cols-7 gap-1 sm:grid-cols-8">
              {visibleEmojis.map((emoji, idx) => (
                <button
                  key={`${emoji.slug}-${emoji.character}`}
                  type="button"
                  onClick={() => handlePick(emoji)}
                  onMouseEnter={() => setHoveredEmoji(emoji)}
                  onFocus={() => setHoveredEmoji(emoji)}
                  title={emoji.name}
                  aria-label={emoji.name}
                  className={`flex h-10 w-full items-center justify-center rounded-lg text-xl leading-none transition-colors sm:h-9 ${
                    isDarkSurface
                      ? 'hover:bg-white/15 focus:bg-white/15'
                      : 'hover:bg-slate-100 focus:bg-slate-100 dark:hover:bg-slate-800 dark:focus:bg-slate-800'
                  }`}
                >
                  <AnimatedEmoji
                    emoji={emoji.character}
                    variant="picker"
                    delayMs={(idx % 16) * 75}
                  />
                </button>
              ))}
            </div>

            {hasMore && effectiveCategory !== 'recent' && (
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={() => void handleLoadMore()}
                className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition-colors disabled:opacity-60 sm:min-h-[36px] whitespace-nowrap ${
                  isDarkSurface
                    ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Loading...</span>
                  </>
                ) : (
                  <span>Load more emojis</span>
                )}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Preview Footer */}
      <div
        className={`flex min-h-[38px] items-center justify-between gap-2 border-t px-3 py-1.5 text-xs ${headerSurfaceClass}`}
      >
        {activePreview ? (
          <div className="flex min-w-0 items-center gap-2">
            <AnimatedEmoji
              emoji={activePreview.character}
              variant="reaction"
              className="text-lg leading-none shrink-0"
            />
            <span
              className={`truncate capitalize ${
                isDarkSurface ? 'text-slate-300' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {activePreview.name}
            </span>
          </div>
        ) : (
          <span className={isDarkSurface ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}>
            Pick an emoji
          </span>
        )}
      </div>
      </div>
    </div>
  );
}
