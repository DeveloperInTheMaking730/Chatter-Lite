export type CategoryScope = 'all' | 'contacts' | 'groups';

export type CategoryColorId =
  | 'blue'
  | 'rose'
  | 'amber'
  | 'violet'
  | 'emerald'
  | 'indigo'
  | 'teal'
  | 'slate';

export interface ChatCategory {
  id: string;
  name: string;
  color: CategoryColorId;
  appliesTo: CategoryScope;
  builtIn?: boolean;
}

export interface ChatCategoryPreferences {
  customCategories: ChatCategory[];
  assignments: Record<string, string>;
  pinnedCodes: string[];
  typeFilter: CategoryScope;
  categoryFilter: string; // 'all' | 'uncategorized' | categoryId
  groupByCategory: boolean;
  collapsedSections: string[];
}

export const CATEGORY_COLOR_META: Record<
  CategoryColorId,
  { label: string; dotClass: string; textClass: string; bgSoftClass: string }
> = {
  blue: {
    label: 'Blue',
    dotClass: 'bg-blue-500',
    textClass: 'text-blue-700 dark:text-blue-300',
    bgSoftClass: 'bg-blue-50 dark:bg-blue-950/60',
  },
  rose: {
    label: 'Rose',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-700 dark:text-rose-300',
    bgSoftClass: 'bg-rose-50 dark:bg-rose-950/60',
  },
  amber: {
    label: 'Amber',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-300',
    bgSoftClass: 'bg-amber-50 dark:bg-amber-950/60',
  },
  violet: {
    label: 'Violet',
    dotClass: 'bg-violet-500',
    textClass: 'text-violet-700 dark:text-violet-300',
    bgSoftClass: 'bg-violet-50 dark:bg-violet-950/60',
  },
  emerald: {
    label: 'Emerald',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    bgSoftClass: 'bg-emerald-50 dark:bg-emerald-950/60',
  },
  indigo: {
    label: 'Indigo',
    dotClass: 'bg-indigo-500',
    textClass: 'text-indigo-700 dark:text-indigo-300',
    bgSoftClass: 'bg-indigo-50 dark:bg-indigo-950/60',
  },
  teal: {
    label: 'Teal',
    dotClass: 'bg-teal-500',
    textClass: 'text-teal-700 dark:text-teal-300',
    bgSoftClass: 'bg-teal-50 dark:bg-teal-950/60',
  },
  slate: {
    label: 'Slate',
    dotClass: 'bg-slate-500',
    textClass: 'text-slate-700 dark:text-slate-300',
    bgSoftClass: 'bg-slate-100 dark:bg-slate-800',
  },
};

export const BUILT_IN_CHAT_CATEGORIES: ChatCategory[] = [
  { id: 'friends', name: 'Friends', color: 'blue', appliesTo: 'contacts', builtIn: true },
  { id: 'family', name: 'Family', color: 'rose', appliesTo: 'contacts', builtIn: true },
  { id: 'favorites', name: 'Favorites', color: 'indigo', appliesTo: 'contacts', builtIn: true },
  { id: 'work', name: 'Work', color: 'amber', appliesTo: 'all', builtIn: true },
  { id: 'study', name: 'Study', color: 'violet', appliesTo: 'all', builtIn: true },
  { id: 'gaming', name: 'Gaming', color: 'emerald', appliesTo: 'all', builtIn: true },
  { id: 'projects', name: 'Projects', color: 'slate', appliesTo: 'groups', builtIn: true },
  { id: 'community', name: 'Community', color: 'teal', appliesTo: 'groups', builtIn: true },
];

const CHAT_CATEGORIES_STORAGE_PREFIX = 'chatterlite_chat_categories_v1:';
const VALID_COLORS = new Set<CategoryColorId>(Object.keys(CATEGORY_COLOR_META) as CategoryColorId[]);

function isValidColor(color: unknown): color is CategoryColorId {
  return typeof color === 'string' && VALID_COLORS.has(color as CategoryColorId);
}

function defaultPrefs(): ChatCategoryPreferences {
  return {
    customCategories: [],
    assignments: {},
    pinnedCodes: [],
    typeFilter: 'all',
    categoryFilter: 'all',
    groupByCategory: false,
    collapsedSections: [],
  };
}

export function getAllChatCategories(customCategories: ChatCategory[]): ChatCategory[] {
  return [...BUILT_IN_CHAT_CATEGORIES, ...customCategories];
}

export function getCategoriesForScope(
  categories: ChatCategory[],
  scope: CategoryScope
): ChatCategory[] {
  if (scope === 'all') return categories;
  return categories.filter((c) => c.appliesTo === 'all' || c.appliesTo === scope);
}

export function readChatCategoryPreferences(profileCode: string | null): ChatCategoryPreferences {
  if (!profileCode) return defaultPrefs();
  try {
    const raw = localStorage.getItem(`${CHAT_CATEGORIES_STORAGE_PREFIX}${profileCode}`);
    if (!raw) return defaultPrefs();
    const parsed = JSON.parse(raw) as Partial<ChatCategoryPreferences>;
    if (!parsed || typeof parsed !== 'object') return defaultPrefs();

    const builtInIds = new Set(BUILT_IN_CHAT_CATEGORIES.map((c) => c.id));
    const customCategories: ChatCategory[] = Array.isArray(parsed.customCategories)
      ? parsed.customCategories
          .filter(
            (c): c is ChatCategory =>
              Boolean(c) &&
              typeof c.id === 'string' &&
              c.id.trim().length > 0 &&
              !builtInIds.has(c.id) &&
              typeof c.name === 'string' &&
              c.name.trim().length > 0
          )
          .slice(0, 24)
          .map((c) => ({
            id: c.id.trim(),
            name: c.name.trim().slice(0, 24),
            color: isValidColor(c.color) ? c.color : 'blue',
            appliesTo:
              c.appliesTo === 'contacts' || c.appliesTo === 'groups' ? c.appliesTo : 'all',
            builtIn: false,
          }))
      : [];

    const validCategoryIds = new Set([
      ...BUILT_IN_CHAT_CATEGORIES.map((c) => c.id),
      ...customCategories.map((c) => c.id),
    ]);

    const assignments: Record<string, string> = {};
    if (parsed.assignments && typeof parsed.assignments === 'object') {
      for (const [threadCode, catId] of Object.entries(parsed.assignments)) {
        if (typeof threadCode === 'string' && typeof catId === 'string' && validCategoryIds.has(catId)) {
          assignments[threadCode] = catId;
        }
      }
    }

    const typeFilter: CategoryScope =
      parsed.typeFilter === 'contacts' || parsed.typeFilter === 'groups' ? parsed.typeFilter : 'all';

    const rawCategoryFilter = typeof parsed.categoryFilter === 'string' ? parsed.categoryFilter : 'all';
    const categoryFilter =
      rawCategoryFilter === 'all' ||
      rawCategoryFilter === 'uncategorized' ||
      validCategoryIds.has(rawCategoryFilter)
        ? rawCategoryFilter
        : 'all';

    const collapsedSections = Array.isArray(parsed.collapsedSections)
      ? parsed.collapsedSections.filter((s): s is string => typeof s === 'string')
      : [];

    const seenPinned = new Set<string>();
    const pinnedCodes: string[] = [];
    if (Array.isArray(parsed.pinnedCodes)) {
      for (const rawCode of parsed.pinnedCodes) {
        if (typeof rawCode !== 'string') continue;
        const trimmed = rawCode.trim();
        if (!trimmed || seenPinned.has(trimmed)) continue;
        seenPinned.add(trimmed);
        pinnedCodes.push(trimmed);
        if (pinnedCodes.length >= 200) break;
      }
    }

    return {
      customCategories,
      assignments,
      pinnedCodes,
      typeFilter,
      categoryFilter,
      groupByCategory: Boolean(parsed.groupByCategory),
      collapsedSections,
    };
  } catch {
    return defaultPrefs();
  }
}

export function persistChatCategoryPreferences(
  profileCode: string | null,
  prefs: ChatCategoryPreferences
): void {
  if (!profileCode) return;
  try {
    localStorage.setItem(`${CHAT_CATEGORIES_STORAGE_PREFIX}${profileCode}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export function clearChatCategoryAssignmentsStorage(profileCode: string | null): void {
  if (!profileCode) return;
  const current = readChatCategoryPreferences(profileCode);
  persistChatCategoryPreferences(profileCode, {
    ...current,
    assignments: {},
    pinnedCodes: [],
    categoryFilter: 'all',
  });
}

export function createCustomCategoryId(name: string, existing: ChatCategory[]): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 20) || 'category';
  const taken = new Set(existing.map((c) => c.id));
  let candidate = `custom-${slug}`;
  let idx = 2;
  while (taken.has(candidate)) {
    candidate = `custom-${slug}-${idx++}`;
  }
  return candidate;
}
