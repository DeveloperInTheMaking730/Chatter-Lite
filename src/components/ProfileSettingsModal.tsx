import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Check, ImageUp, RotateCcw, ShieldCheck, User, X } from 'lucide-react';
import {
  makePresetAvatarValue,
  PRESET_AVATARS,
  processProfileImageFile,
} from '../lib/avatars';
import { moderateContentWithQuinn } from '../lib/quinnControls';
import { clampMoodInput, countMoodWords, MAX_MOOD_WORDS, sanitizeMood } from '../lib/mood';
import type { QuinnAutomationSettings, UserProfile } from '../types/chat';
import { MoodBubble } from './MoodBubble';
import { UserAvatar } from './UserAvatar';

interface ProfileSettingsModalProps {
  isOpen: boolean;
  profile: UserProfile;
  quinnSettings: QuinnAutomationSettings;
  onClose: () => void;
  onSaveProfile: (updates: { name: string; avatar?: string; mood?: string }) => Promise<void> | void;
}

export function ProfileSettingsModal({
  isOpen,
  profile,
  quinnSettings,
  onClose,
  onSaveProfile,
}: ProfileSettingsModalProps) {
  const [nameInput, setNameInput] = useState(profile.name);
  const [selectedAvatar, setSelectedAvatar] = useState<string | undefined>(profile.avatar);
  const [moodInput, setMoodInput] = useState(profile.mood ?? '');
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setNameInput(profile.name);
      setSelectedAvatar(profile.avatar);
      setMoodInput(profile.mood ?? '');
      setError(null);
      setIsProcessingImage(false);
      setIsSaving(false);
    }
  }, [isOpen, profile.name, profile.avatar, profile.mood]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const handleFileChange = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;

    setIsProcessingImage(true);
    setError(null);
    try {
      const processedDataUrl = await processProfileImageFile(file);
      if (quinnSettings.moderateAvatars) {
        const check = await moderateContentWithQuinn({ avatar: processedDataUrl });
        if (!check.allowed) {
          throw new Error(
            check.reason || 'That image was blocked by Quinn safety moderation.'
          );
        }
      }
      setSelectedAvatar(processedDataUrl);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to use selected image.');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSaving || isProcessingImage) return;
    const cleanedName = nameInput.trim().slice(0, 40);
    if (!cleanedName) {
      setError('Display name cannot be empty.');
      return;
    }

    const nameChanged = cleanedName !== profile.name;
    const avatarChanged = selectedAvatar !== profile.avatar;
    const shouldCheckName = Boolean(quinnSettings.moderateUsernames && nameChanged);
    const shouldCheckAvatar = Boolean(
      quinnSettings.moderateAvatars &&
        avatarChanged &&
        selectedAvatar &&
        !selectedAvatar.startsWith('preset:')
    );

    setIsSaving(true);
    setError(null);

    try {
      if (shouldCheckName || shouldCheckAvatar) {
        const mod = await moderateContentWithQuinn({
          name: shouldCheckName ? cleanedName : undefined,
          avatar: shouldCheckAvatar ? selectedAvatar : undefined,
        });
        if (!mod.allowed) {
          setError(mod.reason || 'Profile blocked by Quinn safety moderation.');
          return;
        }
      }

      await onSaveProfile({
        name: cleanedName,
        avatar: selectedAvatar,
        mood: sanitizeMood(moodInput),
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save profile right now.');
    } finally {
      setIsSaving(false);
    }
  };

  const isBusy = isProcessingImage || isSaving;
  const previewMood = sanitizeMood(moodInput);
  const moodWordCount = countMoodWords(moodInput);

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Profile & Profile Picture"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div
        className="animate-overlay-enter w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
              <User className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Profile &amp; Picture
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Friend Code{' '}
                <span className="font-mono font-semibold tabular-nums">{profile.code}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Close profile settings"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-5">
          {/* Live Avatar Preview + Upload JPG/PNG/WebP */}
          <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex shrink-0 items-center">
              <UserAvatar
                name={nameInput.trim() || profile.name}
                avatar={selectedAvatar}
                size="lg"
                className="ring-1 ring-slate-200 dark:ring-slate-700"
              />
              {previewMood && <MoodBubble mood={previewMood} size="xs" />}
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Custom Photo (.jpg / .png / .webp)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  4K/8K photos up to 80 MB are auto-compressed
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => void handleFileChange(e)}
                  className="sr-only"
                  aria-label="Upload JPG, PNG, or WebP profile picture"
                />
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[36px] whitespace-nowrap"
                >
                  <ImageUp className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{isProcessingImage ? 'Compressing & Checking...' : 'Upload Photo'}</span>
                </button>
                {selectedAvatar && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setSelectedAvatar(undefined);
                      setError(null);
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:min-h-[36px] whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Initials</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Preset Library */}
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              Preset Avatar Library
            </p>
            <div className="grid grid-cols-6 gap-2">
              {PRESET_AVATARS.map((preset) => {
                const value = makePresetAvatarValue(preset.id);
                const isSelected = selectedAvatar === value;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setSelectedAvatar(value);
                      setError(null);
                    }}
                    title={preset.label}
                    aria-label={`${preset.label} preset avatar`}
                    aria-pressed={isSelected}
                    className={`relative flex aspect-square w-full items-center justify-center rounded-xl p-1 transition-all ${
                      isSelected
                        ? 'ring-2 ring-blue-600 bg-blue-50 dark:bg-blue-950/60 dark:ring-blue-400'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <UserAvatar
                      name={preset.label}
                      avatar={value}
                      size="md"
                      className="!h-full !w-full !rounded-lg"
                    />
                    {isSelected && (
                      <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-white shadow">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Display Name */}
          <div className="space-y-1.5">
            <label
              htmlFor="profile-display-name-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Display Name
            </label>
            <input
              id="profile-display-name-input"
              type="text"
              maxLength={40}
              disabled={isBusy}
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Your display name"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
            />
          </div>

          {/* Mood (max 10 words) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="profile-mood-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Mood Bubble
              </label>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  {moodWordCount} / {MAX_MOOD_WORDS} words
                </span>
                {moodInput.trim() && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setMoodInput('');
                      if (error) setError(null);
                    }}
                    className="text-[11px] font-semibold text-slate-500 transition-colors hover:text-slate-800 disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            <input
              id="profile-mood-input"
              type="text"
              disabled={isBusy}
              value={moodInput}
              onChange={(e) => {
                setMoodInput(clampMoodInput(e.target.value));
                if (error) setError(null);
              }}
              placeholder="e.g. Grabbing coffee and coding"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Shown in a small speech bubble next to your profile picture for friends to see.
            </p>
          </div>

          {(quinnSettings.moderateUsernames || quinnSettings.moderateAvatars) && (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Protected by Quinn safety moderation for 18+ and offensive content.</span>
            </p>
          )}

          {error && (
            <div
              role="alert"
              className="animate-banner-enter rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[40px] whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 sm:min-h-[40px] whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              {isSaving ? 'Checking & Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
