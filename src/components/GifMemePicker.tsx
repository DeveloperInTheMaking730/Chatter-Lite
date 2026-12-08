import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, Search, X } from 'lucide-react';
import type { MediaItem, MediaProvider, PerformanceMode } from '../types/chat';

interface GifMemePickerProps {
  isOpen: boolean;
  perfMode: PerformanceMode;
  onClose: () => void;
  onSelectMedia: (item: MediaItem) => void;
}

const PROVIDER_TABS: Array<{ id: MediaProvider; label: string }> = [
  { id: 'klipy', label: 'KLIPY' },
  { id: 'imgflip', label: 'Memes' },
  { id: 'giphy', label: 'GIPHY' },
];

export function GifMemePicker({
  isOpen,
  perfMode,
  onClose,
  onSelectMedia,
}: GifMemePickerProps) {
  // KLIPY is always selected by default on load/open
  const [activeTab, setActiveTab] = useState<MediaProvider>('klipy');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [klipyItems, setKlipyItems] = useState<MediaItem[]>([]);
  const [giphyItems, setGiphyItems] = useState<MediaItem[]>([]);
  const [imgflipMemes, setImgflipMemes] = useState<MediaItem[]>([]);

  const [loadingTab, setLoadingTab] = useState<MediaProvider | null>(null);
  const [errorByTab, setErrorByTab] = useState<Partial<Record<MediaProvider, string>>>({});
  const [showAllMemes, setShowAllMemes] = useState(false);
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});

  const cacheRef = useRef<Map<string, MediaItem[]>>(new Map());
  const imgflipLoadedRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Reset to KLIPY default tab on close so reopening always starts on KLIPY on frame 1
  // and GIPHY quota is never touched unless user actively switches to the GIPHY tab
  useEffect(() => {
    if (!isOpen) {
      setActiveTab('klipy');
      setSearchQuery('');
      setDebouncedQuery('');
      setShowAllMemes(false);
      return;
    }
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen]);

  // Debounce live search for remote providers (KLIPY / GIPHY)
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchQuery, isOpen]);

  // Fetch KLIPY or GIPHY only for the currently active tab
  useEffect(() => {
    if (!isOpen) return;
    if (activeTab !== 'klipy' && activeTab !== 'giphy') return;

    const normalizedQuery = debouncedQuery.trim();
    const cacheKey = `${activeTab}:${normalizedQuery.toLowerCase()}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      if (activeTab === 'klipy') setKlipyItems(cached);
      else setGiphyItems(cached);
      setErrorByTab((prev) => ({ ...prev, [activeTab]: undefined }));
      setLoadingTab((prev) => (prev === activeTab ? null : prev));
      return;
    }

    const controller = new AbortController();
    setLoadingTab(activeTab);
    setErrorByTab((prev) => ({ ...prev, [activeTab]: undefined }));

    const endpoint = normalizedQuery
      ? `/api/media/${activeTab}?q=${encodeURIComponent(normalizedQuery)}`
      : `/api/media/${activeTab}`;

    fetch(endpoint, { signal: controller.signal })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          items?: MediaItem[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load GIFs.');
        }
        return Array.isArray(data.items) ? data.items : [];
      })
      .then((items) => {
        if (controller.signal.aborted) return;
        if (cacheRef.current.size >= 12) {
          const oldestKey = cacheRef.current.keys().next().value;
          if (oldestKey) cacheRef.current.delete(oldestKey);
        }
        cacheRef.current.set(cacheKey, items);
        if (activeTab === 'klipy') setKlipyItems(items);
        else setGiphyItems(items);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : 'Unable to load GIFs right now.';
        setErrorByTab((prev) => ({ ...prev, [activeTab]: message }));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingTab((prev) => (prev === activeTab ? null : prev));
        }
      });

    return () => controller.abort();
  }, [isOpen, activeTab, debouncedQuery]);

  // Fetch Imgflip memes only once when the Memes tab is actively opened
  useEffect(() => {
    if (!isOpen || activeTab !== 'imgflip') return;
    if (imgflipLoadedRef.current && imgflipMemes.length > 0) return;

    const controller = new AbortController();
    setLoadingTab('imgflip');
    setErrorByTab((prev) => ({ ...prev, imgflip: undefined }));

    fetch('/api/media/imgflip', { signal: controller.signal })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          items?: MediaItem[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load memes.');
        }
        return Array.isArray(data.items) ? data.items : [];
      })
      .then((items) => {
        if (controller.signal.aborted) return;
        imgflipLoadedRef.current = true;
        setImgflipMemes(items);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : 'Unable to load memes right now.';
        setErrorByTab((prev) => ({ ...prev, imgflip: message }));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingTab((prev) => (prev === 'imgflip' ? null : prev));
        }
      });

    return () => controller.abort();
  }, [isOpen, activeTab, imgflipMemes.length]);

  const filteredMemes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return imgflipMemes;
    return imgflipMemes.filter((item) => item.title.toLowerCase().includes(q));
  }, [imgflipMemes, searchQuery]);

  if (!isOpen) return null;

  const isFeather = perfMode === 'feather';
  const MEME_INITIAL_LIMIT = isFeather ? 24 : 48;
  const visibleItems =
    activeTab === 'klipy'
      ? klipyItems
      : activeTab === 'imgflip'
      ? showAllMemes
        ? filteredMemes
        : filteredMemes.slice(0, MEME_INITIAL_LIMIT)
      : giphyItems;
  const hasMoreMemes =
    activeTab === 'imgflip' && !showAllMemes && filteredMemes.length > MEME_INITIAL_LIMIT;

  const isLoading = loadingTab === activeTab;
  const activeError = errorByTab[activeTab];
  const isSearching = searchQuery.trim().length > 0;

  return (
    <div
      role="dialog"
      aria-label="GIF and Meme picker"
      data-gif-picker
      className={`absolute bottom-full right-0 z-40 mb-3 flex w-[22rem] max-w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:w-[26rem] ${
        isFeather ? '' : 'animate-overlay-enter'
      }`}
    >
      {/* Provider Tabs (KLIPY -> Memes -> GIPHY) */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
        <div role="tablist" aria-label="GIF and Meme providers" className="flex items-center gap-1">
          {PROVIDER_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[40px] items-center rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-[34px] whitespace-nowrap ${
                  selected
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close GIF and Meme picker"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-7 sm:w-7"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Live Search Bar */}
      <div className="border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeTab === 'imgflip'
                ? 'Filter popular memes by name...'
                : `Search ${activeTab === 'klipy' ? 'KLIPY' : 'GIPHY'} GIFs...`
            }
            aria-label="Search GIFs and memes"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900 [&::-webkit-search-cancel-button]:hidden"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear GIF search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Media Grid */}
      <div className="h-56 max-h-[45dvh] overflow-y-auto p-3 sm:h-72">
        {isLoading && visibleItems.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600 dark:text-blue-400" />
            <span>
              {activeTab === 'imgflip'
                ? 'Loading popular memes...'
                : isSearching
                ? 'Searching...'
                : 'Loading trending GIFs...'}
            </span>
          </div>
        ) : activeError ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <AlertCircle className="h-6 w-6 text-amber-500" />
            <p className="mt-2 text-xs font-medium text-slate-800 dark:text-slate-200">
              {activeError}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              You can also switch tabs above to browse another provider.
            </p>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <Search className="h-6 w-6 text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              No results found
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {isSearching
                ? `No matches for "${searchQuery.trim()}". Try another keyword.`
                : 'Nothing trending right now.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {visibleItems.map((item) => {
                const itemKey = `${item.provider}-${item.id}`;
                const isBroken = Boolean(brokenIds[itemKey]);
                return (
                  <button
                    key={itemKey}
                    type="button"
                    onClick={() => onSelectMedia(item)}
                    title={`${item.title} — Click to send & copy URL`}
                    className="group relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-100 text-left transition-colors hover:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-600 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-blue-400"
                  >
                    {isBroken ? (
                      <div className="flex h-full w-full items-center justify-center p-2 text-center">
                        <span className="line-clamp-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {item.title}
                        </span>
                      </div>
                    ) : (
                      <img
                        src={item.previewUrl}
                        alt={item.title}
                        loading="lazy"
                        decoding="async"
                        onError={() =>
                          setBrokenIds((prev) => ({ ...prev, [itemKey]: true }))
                        }
                        className={`h-full w-full object-cover ${
                          isFeather ? '' : 'transition-transform duration-200 group-hover:scale-[1.03]'
                        }`}
                      />
                    )}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-slate-950/80 px-2 py-1.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100">
                      <p className="truncate text-[10px] font-medium text-white">
                        {item.title}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
            {hasMoreMemes && (
              <button
                type="button"
                onClick={() => setShowAllMemes(true)}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 sm:min-h-[36px] whitespace-nowrap"
              >
                Show all {filteredMemes.length} memes
              </button>
            )}
          </div>
        )}
      </div>

      {/* Required Attribution Footer */}
      <div className="border-t border-slate-200 bg-slate-50 px-3 py-2 text-center text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
        Powered by KLIPY • Powered by GIPHY • Memes via Imgflip
      </div>
    </div>
  );
}
