import { useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Moon,
  Pencil,
  RefreshCw,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  addCustomTheme,
  BUILTIN_THEME_PALETTES,
  createCustomTheme,
  deleteCustomTheme,
  describeThemeSnapshot,
  getAccentPreviewCss,
  getGradientPreviewCss,
  loadCustomThemes,
  matchesThemeSnapshot,
  MAX_CUSTOM_THEMES,
  MAX_THEME_NAME_LENGTH,
  renameCustomTheme,
  sanitizeThemeName,
  updateCustomThemeSnapshot,
  type CustomThemePalette,
  type ThemePaletteSnapshot,
} from '../lib/themePresets';

interface ThemePaletteSectionProps {
  currentSnapshot: ThemePaletteSnapshot;
  onApplySnapshot: (snapshot: ThemePaletteSnapshot) => void;
}

function MiniThemePreview({ snapshot }: { snapshot: ThemePaletteSnapshot }) {
  const accentCss = getAccentPreviewCss(snapshot);
  const sentBg = snapshot.bubbleGradientEnabled
    ? getGradientPreviewCss(
        snapshot.bubbleGradientId,
        snapshot.isDark,
        snapshot.bubbleGradientBrightness
      )
    : accentCss;
  const peerBg =
    snapshot.bubbleGradientEnabled && snapshot.bubbleGradientApplyTo === 'all'
      ? getGradientPreviewCss(
          snapshot.bubbleGradientId,
          snapshot.isDark,
          snapshot.bubbleGradientBrightness
        )
      : snapshot.isDark
        ? 'rgba(51, 65, 85, 0.92)'
        : 'rgba(226, 232, 240, 0.95)';
  const surfaceBg = snapshot.isDark ? '#0f172a' : '#f8fafc';
  const surfaceBorder = snapshot.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.1)';

  return (
    <div
      aria-hidden="true"
      className="flex h-8 w-12 shrink-0 flex-col justify-center gap-1 rounded-lg p-1.5"
      style={{
        backgroundColor: surfaceBg,
        border: `1px solid ${surfaceBorder}`,
      }}
    >
      <div className="flex items-center gap-1">
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: accentCss }}
        />
        <span
          className="h-1.5 w-5 rounded-full"
          style={{ background: peerBg }}
        />
      </div>
      <div className="flex justify-end">
        <span
          className="h-2 w-6 rounded-full"
          style={{
            background: sentBg,
            boxShadow: snapshot.isDark
              ? 'inset 0 0 0 0.5px rgba(255,255,255,0.18)'
              : 'inset 0 0 0 0.5px rgba(15,23,42,0.08)',
          }}
        />
      </div>
    </div>
  );
}

export function ThemePaletteSection({
  currentSnapshot,
  onApplySnapshot,
}: ThemePaletteSectionProps) {
  const [customThemes, setCustomThemes] = useState<CustomThemePalette[]>(() =>
    loadCustomThemes()
  );
  const [newThemeName, setNewThemeName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveFlash, setSaveFlash] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const isAtLimit = customThemes.length >= MAX_CUSTOM_THEMES;

  const flashFeedback = (message: string) => {
    setSaveFlash(message);
    window.setTimeout(() => {
      setSaveFlash((prev) => (prev === message ? null : prev));
    }, 1800);
  };

  const handleSaveCurrentTheme = () => {
    setSaveError(null);
    if (isAtLimit) {
      setSaveError(`Limit of ${MAX_CUSTOM_THEMES} saved themes reached.`);
      return;
    }
    const cleanName = sanitizeThemeName(newThemeName);
    if (!cleanName) {
      setSaveError('Enter a name for your theme.');
      return;
    }
    const duplicate = customThemes.some(
      (t) => t.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      setSaveError('A saved theme with that name already exists.');
      return;
    }
    const created = createCustomTheme(cleanName, currentSnapshot);
    if (!created) {
      setSaveError('Enter a valid theme name.');
      return;
    }
    const next = addCustomTheme(customThemes, created);
    setCustomThemes(next);
    setNewThemeName('');
    flashFeedback(`Saved "${created.name}"`);
  };

  const handleStartRename = (theme: CustomThemePalette) => {
    setEditingId(theme.id);
    setEditingName(theme.name);
    setSaveError(null);
  };

  const handleCommitRename = () => {
    if (!editingId) return;
    const cleanName = sanitizeThemeName(editingName);
    if (!cleanName) {
      setSaveError('Theme name cannot be empty.');
      return;
    }
    const duplicate = customThemes.some(
      (t) => t.id !== editingId && t.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      setSaveError('Another saved theme already uses that name.');
      return;
    }
    const next = renameCustomTheme(customThemes, editingId, cleanName);
    if (next) {
      setCustomThemes(next);
      setEditingId(null);
      setEditingName('');
      setSaveError(null);
    }
  };

  const handleOverwriteTheme = (theme: CustomThemePalette) => {
    const next = updateCustomThemeSnapshot(customThemes, theme.id, currentSnapshot);
    setCustomThemes(next);
    flashFeedback(`Updated "${theme.name}"`);
  };

  const handleDeleteTheme = (theme: CustomThemePalette) => {
    const next = deleteCustomTheme(customThemes, theme.id);
    setCustomThemes(next);
    if (editingId === theme.id) {
      setEditingId(null);
      setEditingName('');
    }
    setSaveError(null);
  };

  return (
    <div className="space-y-3.5 py-2.5">
      {/* Preset Palettes */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
              Preset Palettes
            </span>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              One-click themes pairing mode, accent, gradients, and doodles
            </p>
          </div>
          <span className="shrink-0 text-[10px] font-medium text-slate-400 dark:text-slate-500">
            {BUILTIN_THEME_PALETTES.length} presets
          </span>
        </div>

        <div
          role="group"
          aria-label="Preset color palettes"
          className="grid grid-cols-2 gap-2"
        >
          {BUILTIN_THEME_PALETTES.map((preset) => {
            const isActive = matchesThemeSnapshot(currentSnapshot, preset.snapshot);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplySnapshot(preset.snapshot)}
                aria-pressed={isActive}
                className={`group flex min-w-0 items-center gap-2.5 rounded-xl border p-2 text-left transition-all ${
                  isActive
                    ? 'border-blue-500 bg-blue-50/55 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/35'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/70'
                }`}
              >
                <MiniThemePreview snapshot={preset.snapshot} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                      {preset.name}
                    </span>
                    {isActive ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                    ) : preset.snapshot.isDark ? (
                      <Moon className="h-3 w-3 shrink-0 text-slate-400" />
                    ) : (
                      <Sun className="h-3 w-3 shrink-0 text-amber-500/85" />
                    )}
                  </div>
                  <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                    {preset.description}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Saved Custom Themes */}
      <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/75 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            Saved Custom Themes
          </span>
          <span className="font-mono text-[10px] font-medium text-slate-400 tabular-nums dark:text-slate-500">
            {saveFlash ?? `${customThemes.length}/${MAX_CUSTOM_THEMES}`}
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveCurrentTheme();
          }}
          className="flex items-center gap-1.5"
        >
          <input
            type="text"
            value={newThemeName}
            maxLength={MAX_THEME_NAME_LENGTH}
            disabled={isAtLimit}
            onChange={(e) => {
              setNewThemeName(e.target.value);
              if (saveError) setSaveError(null);
            }}
            placeholder={isAtLimit ? 'Theme limit reached' : 'Name current theme...'}
            aria-label="New custom theme name"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={isAtLimit}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>
        </form>

        {saveError && (
          <p role="alert" className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
            {saveError}
          </p>
        )}

        {customThemes.length === 0 ? (
          <p className="py-1 text-[11px] text-slate-500 dark:text-slate-400">
            Adjust mode, accent color, bubble gradients, or doodles below, then save your look here.
          </p>
        ) : (
          <div className="space-y-1.5">
            {customThemes.map((theme) => {
              const isActive = matchesThemeSnapshot(currentSnapshot, theme.snapshot);
              const isEditing = editingId === theme.id;

              if (isEditing) {
                return (
                  <div
                    key={theme.id}
                    className="flex items-center gap-1.5 rounded-xl border border-blue-400 bg-white p-1.5 dark:border-blue-500/70 dark:bg-slate-900"
                  >
                    <MiniThemePreview snapshot={theme.snapshot} />
                    <input
                      type="text"
                      value={editingName}
                      maxLength={MAX_THEME_NAME_LENGTH}
                      autoFocus
                      onChange={(e) => {
                        setEditingName(e.target.value);
                        if (saveError) setSaveError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCommitRename();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          setEditingId(null);
                          setEditingName('');
                          setSaveError(null);
                        }
                      }}
                      aria-label={`Rename ${theme.name}`}
                      className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={handleCommitRename}
                      aria-label="Save theme name"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setEditingName('');
                        setSaveError(null);
                      }}
                      aria-label="Cancel rename"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={theme.id}
                  className={`flex min-w-0 items-center gap-2 rounded-xl border p-1.5 transition-all ${
                    isActive
                      ? 'border-blue-500 bg-blue-50/50 ring-2 ring-blue-500/15 dark:border-blue-400 dark:bg-blue-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-700/80 dark:bg-slate-900'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onApplySnapshot(theme.snapshot)}
                    aria-pressed={isActive}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <MiniThemePreview snapshot={theme.snapshot} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                          {theme.name}
                        </span>
                        {isActive && (
                          <Check className="h-3 w-3 shrink-0 text-blue-600 dark:text-blue-400" />
                        )}
                      </div>
                      <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {describeThemeSnapshot(theme.snapshot)}
                      </span>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => handleOverwriteTheme(theme)}
                        title={`Update "${theme.name}" with current look`}
                        aria-label={`Update ${theme.name} with current look`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800 dark:hover:text-blue-400"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStartRename(theme)}
                      title={`Rename "${theme.name}"`}
                      aria-label={`Rename ${theme.name}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTheme(theme)}
                      title={`Delete "${theme.name}"`}
                      aria-label={`Delete ${theme.name}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
