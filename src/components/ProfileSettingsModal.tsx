import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Check, ImageUp, RotateCcw, User, X } from 'lucide-react';
import {
  makePresetAvatarValue,
  PRESET_AVATARS,
  processProfileImageFile,
} from '../lib/avatars';
import type { UserProfile } from '../types/chat';
import { UserAvatar } from './UserAvatar';

interface ProfileSettingsModalProps {
  isOpen: boolean;
  profile: UserProfile;
  onClose: () => void;
  onSaveProfile: (updates: { name: string; avatar?: string }) => void;
}

export function ProfileSettingsModal({
  isOpen,
  profile,
  onClose,
  onSaveProfile,
}: ProfileSettingsModalProps) {
  const [nameInput, setNameInput] = useState(profile.name);
  const [selectedAvatar, setSelectedAvatar] = useState<string | undefined>(profile.avatar);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setNameInput(profile.name);
      setSelectedAvatar(profile.avatar);
      setError(null);
      setIsProcessingImage(false);
    }
  }, [isOpen, profile.name, profile.avatar]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleFileChange = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;

    setIsProcessingImage(true);
    setError(null);
    try {
      const processedDataUrl = await processProfileImageFile(file);
      setSelectedAvatar(processedDataUrl);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to use selected image.');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanedName = nameInput.trim().slice(0, 40);
    if (!cleanedName) {
      setError('Display name cannot be empty.');
      return;
    }
    onSaveProfile({ name: cleanedName, avatar: selectedAvatar });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Profile & Profile Picture"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) {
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
            onClick={onClose}
            aria-label="Close profile settings"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Live Avatar Preview + Upload JPG/PNG */}
          <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50/75 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <UserAvatar
              name={nameInput.trim() || profile.name}
              avatar={selectedAvatar}
              size="lg"
              className="ring-1 ring-slate-200 dark:ring-slate-700"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Custom Photo (.jpg / .png)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                  onChange={(e) => void handleFileChange(e)}
                  className="sr-only"
                  aria-label="Upload JPG or PNG profile picture"
                />
                <button
                  type="button"
                  disabled={isProcessingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[36px] whitespace-nowrap"
                >
                  <ImageUp className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{isProcessingImage ? 'Processing...' : 'Upload JPG / PNG'}</span>
                </button>
                {selectedAvatar && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAvatar(undefined);
                      setError(null);
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:min-h-[36px] whitespace-nowrap"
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
              maxLength={32}
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Your display name"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[40px] whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isProcessingImage}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 sm:min-h-[40px] whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              Save Profile
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
