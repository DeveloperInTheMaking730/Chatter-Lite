import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Grid3X3,
  KeyRound,
  Lock,
  LogIn,
  Menu,
  Moon,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {
  copyTextToClipboard,
  formatAccountCode,
  generateFriendCode,
  isValidAccountCode,
  isValidFriendCode,
  normalizeAccountCode,
  normalizeFriendCode,
} from '../lib/friendCode';
import {
  makePresetAvatarValue,
  PRESET_AVATARS,
  processProfileImageFile,
} from '../lib/avatars';
import { formatHistoryPolicyLabel } from '../lib/groupInvite';
import {
  DEFAULT_QUINN_AUTOMATION_SETTINGS,
  moderateContentWithQuinn,
} from '../lib/quinnControls';
import type {
  AuthenticatedAccount,
  GroupInvitePreview,
  QuinnAutomationSettings,
  UserProfile,
} from '../types/chat';
import { BackgroundDoodles } from './BackgroundDoodles';
import { NumericKeypad } from './NumericKeypad';
import {
  DOODLE_PREFS_EVENT,
  readInitialAppPreferences,
} from './SettingsPanels';
import { UserAvatar } from './UserAvatar';

interface WelcomeScreenProps {
  initialProfile: UserProfile | null;
  isDark: boolean;
  onToggleDark: () => void;
  quinnSettings?: QuinnAutomationSettings;
  pendingGroupInvite?: GroupInvitePreview | null;
  pendingGroupInviteError?: string | null;
  onDismissGroupInvite?: () => void;
  onEnter: (
    profile: UserProfile,
    authSession?: { account: AuthenticatedAccount; token: string }
  ) => void;
}

type WelcomeTab = 'create' | 'login';

export function WelcomeScreen({
  initialProfile,
  isDark,
  onToggleDark,
  quinnSettings = DEFAULT_QUINN_AUTOMATION_SETTINGS,
  pendingGroupInvite = null,
  pendingGroupInviteError = null,
  onDismissGroupInvite,
  onEnter,
}: WelcomeScreenProps) {
  const [activeTab, setActiveTab] = useState<WelcomeTab>('create');

  // New session state
  const [name, setName] = useState(initialProfile?.name ?? '');
  const [avatar, setAvatar] = useState<string | undefined>(initialProfile?.avatar);
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState(false);
  const [isProcessingAvatar, setIsProcessingAvatar] = useState(false);
  const [code, setCode] = useState(() =>
    initialProfile?.code && isValidFriendCode(initialProfile.code)
      ? initialProfile.code
      : generateFriendCode()
  );
  const [isCustomizingCode, setIsCustomizingCode] = useState(false);
  const [isKeypadMode, setIsKeypadMode] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [wantsPassword, setWantsPassword] = useState(false);
  const [createPassword, setCreatePassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);

  // Newly created account confirmation screen (shows 15-char alphanumeric code)
  const [createdAuth, setCreatedAuth] = useState<{
    account: AuthenticatedAccount;
    token: string;
  } | null>(null);
  const [copiedLoginCode, setCopiedLoginCode] = useState(false);

  // Login with Username, 15-char Login Code, or 6-digit Friend Code
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doodlePrefs, setDoodlePrefs] = useState(() => {
    const prefs = readInitialAppPreferences();
    return {
      enabled: prefs.doodlesEnabled,
      density: prefs.doodleDensity,
      motion: prefs.doodleMotion,
      hue: prefs.doodleHue,
      saturation: prefs.doodleSaturation,
    };
  });
  const copiedCodeTimerRef = useRef<number | null>(null);
  const copiedLoginTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const syncDoodles = () => {
      const prefs = readInitialAppPreferences();
      setDoodlePrefs({
        enabled: prefs.doodlesEnabled,
        density: prefs.doodleDensity,
        motion: prefs.doodleMotion,
        hue: prefs.doodleHue,
        saturation: prefs.doodleSaturation,
      });
    };
    window.addEventListener(DOODLE_PREFS_EVENT, syncDoodles);
    window.addEventListener('storage', syncDoodles);
    return () => {
      window.removeEventListener(DOODLE_PREFS_EVENT, syncDoodles);
      window.removeEventListener('storage', syncDoodles);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (copiedCodeTimerRef.current !== null) {
        window.clearTimeout(copiedCodeTimerRef.current);
      }
      if (copiedLoginTimerRef.current !== null) {
        window.clearTimeout(copiedLoginTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const handlePointerDown = (ev: PointerEvent) => {
      const target = ev.target instanceof Element ? ev.target : null;
      if (!target?.closest('[data-welcome-mobile-menu]')) {
        setIsMobileMenuOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMobileMenuOpen]);

  const handleRegenerate = () => {
    setCode(generateFriendCode());
    setError(null);
  };

  const handleCopy = async () => {
    const copied = await copyTextToClipboard(code);
    if (!copied) return;
    setCopiedCode(true);
    if (copiedCodeTimerRef.current !== null) {
      window.clearTimeout(copiedCodeTimerRef.current);
    }
    copiedCodeTimerRef.current = window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCopyAccountCode = async (rawCode: string) => {
    const copied = await copyTextToClipboard(rawCode);
    if (!copied) return;
    setCopiedLoginCode(true);
    if (copiedLoginTimerRef.current !== null) {
      window.clearTimeout(copiedLoginTimerRef.current);
    }
    copiedLoginTimerRef.current = window.setTimeout(() => setCopiedLoginCode(false), 2000);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const cleanCode = normalizeFriendCode(code);

    if (!trimmedName) {
      setError('Please enter a display name to continue.');
      return;
    }
    if (!isValidFriendCode(cleanCode)) {
      setError('Friend Code must be exactly 6 digits (0-9).');
      return;
    }

    if (!wantsPassword) {
      const shouldModerateAvatar = Boolean(avatar && !avatar.startsWith('preset:'));
      setIsSubmitting(true);
      setError(null);
      try {
        const mod = await moderateContentWithQuinn({
          name: trimmedName,
          avatar: shouldModerateAvatar ? avatar : undefined,
        });
        if (!mod.allowed) {
          setError(mod.reason || 'Name or avatar blocked by Quinn safety moderation.');
          return;
        }
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? err.message
            : 'Quinn safety check could not be completed.'
        );
        return;
      } finally {
        setIsSubmitting(false);
      }
      setError(null);
      onEnter({
        name: trimmedName,
        code: cleanCode,
        avatar,
        mood: initialProfile?.mood,
      });
      return;
    }

    if (createPassword.length < 8) {
      setError('Account password must be at least 8 characters.');
      return;
    }
    if (createPassword.length > 128) {
      setError('Account password cannot exceed 128 characters.');
      return;
    }
    if (createPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const setupController = new AbortController();
    const setupTimeoutId = window.setTimeout(() => setupController.abort(), 12_000);

    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          friendCode: cleanCode,
          avatar,
          password: createPassword,
        }),
        signal: setupController.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        account?: AuthenticatedAccount;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.account || !data.token) {
        throw new Error(data.error || 'Unable to set up account password.');
      }

      setCreatedAuth({ account: data.account, token: data.token });
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Account setup timed out. Please try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to set up account password.');
      }
    } finally {
      window.clearTimeout(setupTimeoutId);
      setIsSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = loginIdentifier.trim();

    if (!cleaned) {
      setError('Enter your username, 6-digit Friend Code, or 15-character login code.');
      return;
    }
    if (!loginPassword) {
      setError('Please enter your account password.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const loginController = new AbortController();
    const loginTimeoutId = window.setTimeout(() => loginController.abort(), 12_000);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: cleaned,
          password: loginPassword,
        }),
        signal: loginController.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        account?: AuthenticatedAccount;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.account || !data.token) {
        throw new Error(data.error || 'Invalid credentials or password.');
      }

      onEnter(
        {
          name: data.account.name,
          code: data.account.friendCode,
          avatar: data.account.avatar,
          mood: data.account.mood,
        },
        { account: data.account, token: data.token }
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Sign-in timed out. Please try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Invalid credentials or password.');
      }
    } finally {
      window.clearTimeout(loginTimeoutId);
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative flex flex-1 flex-col justify-between overflow-x-hidden bg-slate-50 px-4 py-6 sm:px-6 sm:py-10 dark:bg-slate-950">
      <BackgroundDoodles
        enabled={doodlePrefs.enabled}
        density={doodlePrefs.density}
        motion={doodlePrefs.motion}
        hue={doodlePrefs.hue}
        saturation={doodlePrefs.saturation}
      />
      <header className="relative z-40 mx-auto flex w-full max-w-5xl items-center justify-between gap-4 sm:gap-8">
        <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
          Chatter Lite
        </span>

        {/* Desktop Header Controls */}
        <div className="hidden sm:flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        {/* Phone Header Menu Button */}
        <div className="relative sm:hidden shrink-0" data-welcome-mobile-menu>
          <button
            type="button"
            data-no-press-scale="true"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            aria-expanded={isMobileMenuOpen}
            aria-haspopup="menu"
            aria-label={isMobileMenuOpen ? 'Close menu' : 'Open menu'}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            <span>Menu</span>
          </button>

          {isMobileMenuOpen && (
            <div
              role="menu"
              aria-label="App preferences"
              className="animate-popover-enter absolute right-0 top-full z-40 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="space-y-3">
                <button
                  type="button"
                  data-no-press-scale="true"
                  onClick={() => {
                    onToggleDark();
                    setIsMobileMenuOpen(false);
                  }}
                  className="ui-press-subtle flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span>{isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      <main className="relative z-10 mx-auto my-auto grid w-full max-w-5xl grid-cols-1 items-center gap-8 py-8 sm:gap-12 sm:py-12 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <h1
            className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-4xl"
            style={{ textWrap: 'balance' }}
          >
            Direct 1-on-1 chat, on your terms.
          </h1>
          <p className="text-base leading-relaxed text-slate-600 dark:text-slate-300">
            Jump straight in with a simple 6-digit numeric Friend Code, or set an account password to get a 15-character alphanumeric code for signing back in later.
          </p>

          <ol className="space-y-3 border-t border-slate-200 pt-6 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-300">
            <li className="flex items-baseline gap-3">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">01.</span>
              <span>Enter a display name, customize your 6-digit numeric code, and optionally set an account password.</span>
            </li>
            <li className="flex items-baseline gap-3">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">02.</span>
              <span>Share your 6-digit Friend Code or log back in later using your 15-character alphanumeric account code.</span>
            </li>
            <li className="flex items-baseline gap-3">
              <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">03.</span>
              <span>Message, share GIFs &amp; memes, send voice notes, or start voice and video calls with your friends.</span>
            </li>
          </ol>
        </div>

        <div className="lg:col-span-7">
          {(pendingGroupInvite || pendingGroupInviteError) && (
            <div
              className={`animate-banner-enter mb-4 flex items-start justify-between gap-3 rounded-2xl border p-4 ${
                pendingGroupInviteError
                  ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200'
                  : 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-100'
              }`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                    pendingGroupInviteError
                      ? 'bg-red-100 text-red-700 dark:bg-red-900/60 dark:text-red-300'
                      : 'bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300'
                  }`}
                >
                  <Users className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  {pendingGroupInvite ? (
                    <>
                      <p className="text-xs font-semibold">
                        You&apos;re invited to join &ldquo;{pendingGroupInvite.groupName}&rdquo;
                      </p>
                      <p className="mt-0.5 text-[11px] opacity-85">
                        {pendingGroupInvite.memberCount} member
                        {pendingGroupInvite.memberCount === 1 ? '' : 's'} ·{' '}
                        {formatHistoryPolicyLabel(pendingGroupInvite.historyPolicy)} · Enter your name or sign in below to join automatically.
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-medium">{pendingGroupInviteError}</p>
                  )}
                </div>
              </div>
              {onDismissGroupInvite && (
                <button
                  type="button"
                  onClick={onDismissGroupInvite}
                  aria-label="Dismiss group invite notice"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg opacity-70 transition-opacity hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {createdAuth ? (
            <div className="animate-overlay-enter space-y-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-400">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Save your 15-character login code
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Linked to {createdAuth.account.name} · Friend Code{' '}
                    <span className="font-mono font-semibold">{createdAuth.account.friendCode}</span>
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <p className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
                  Your 15-Character Alphanumeric Login Code
                </p>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 dark:border-emerald-900/60 dark:bg-slate-950">
                  <code className="font-mono text-base font-bold tracking-[0.16em] text-slate-900 dark:text-slate-100 select-all sm:text-lg">
                    {formatAccountCode(createdAuth.account.accountCode)}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyAccountCode(createdAuth.account.accountCode)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:min-h-[34px] whitespace-nowrap shrink-0"
                  >
                    {copiedLoginCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        Copied Code
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                        Copy 15-Char Code
                      </>
                    )}
                  </button>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-emerald-800 dark:text-emerald-300">
                  Keep this code somewhere safe. Use it with your password on the{' '}
                  <span className="font-semibold">Log In with Code</span> tab anytime you return.
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  onEnter(
                    {
                      name: createdAuth.account.name,
                      code: createdAuth.account.friendCode,
                      avatar: createdAuth.account.avatar,
                      mood: createdAuth.account.mood,
                    },
                    createdAuth
                  )
                }
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap"
              >
                Continue to Chat
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="animate-overlay-enter rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              {/* Mode Tabs: New Session vs Log In with 15-Char Code */}
              <div
                role="tablist"
                aria-label="Session mode"
                className="mb-6 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'create'}
                  onClick={() => {
                    setActiveTab('create');
                    setError(null);
                  }}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTab === 'create'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5 shrink-0" />
                  New Session
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'login'}
                  onClick={() => {
                    setActiveTab('login');
                    setError(null);
                  }}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTab === 'login'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <LogIn className="h-3.5 w-3.5 shrink-0" />
                  Log In
                </button>
              </div>

              {activeTab === 'create' ? (
                <form key="create" onSubmit={handleCreateSubmit} className="animate-panel-enter space-y-5">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                      Create your session
                    </h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Start instantly or optionally protect your account with a password.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="display-name" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                        Profile &amp; Display Name
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsAvatarPickerOpen((prev) => !prev)}
                        aria-expanded={isAvatarPickerOpen}
                        className="inline-flex min-h-[36px] items-center rounded-lg px-2 text-xs font-medium text-blue-600 hover:bg-blue-50 hover:underline dark:text-blue-400 dark:hover:bg-blue-950/50 sm:min-h-0 sm:px-1 whitespace-nowrap"
                      >
                        {isAvatarPickerOpen ? 'Hide picture options' : 'Choose picture'}
                      </button>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setIsAvatarPickerOpen((prev) => !prev)}
                        title="Choose profile picture"
                        aria-label="Choose profile picture"
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl ring-1 ring-slate-200 transition-transform hover:scale-[1.03] dark:ring-slate-700"
                      >
                        <UserAvatar name={name || 'You'} avatar={avatar} size="md" />
                      </button>
                      <input
                        id="display-name"
                        type="text"
                        maxLength={32}
                        autoFocus
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="e.g. Alex Morgan"
                        className="w-full min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                      />
                    </div>

                    {isAvatarPickerOpen && (
                      <div className="animate-panel-enter rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                            Pick a preset or upload photo (shrunk to 192 px)
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[32px] sm:px-2.5 whitespace-nowrap">
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                                className="sr-only"
                                onChange={(ev) => {
                                  const file = ev.target.files?.[0];
                                  ev.target.value = '';
                                  if (!file) return;
                                  setIsProcessingAvatar(true);
                                  setError(null);
                                  void (async () => {
                                    const url = await processProfileImageFile(file);
                                    const mod = await moderateContentWithQuinn({ avatar: url });
                                    if (!mod.allowed) {
                                      throw new Error(
                                        mod.reason ||
                                          'That photo was blocked by Quinn safety moderation.'
                                      );
                                    }
                                    setAvatar(url);
                                  })()
                                    .catch((err: unknown) =>
                                      setError(
                                        err instanceof Error ? err.message : 'Unable to load image.'
                                      )
                                    )
                                    .finally(() => setIsProcessingAvatar(false));
                                }}
                              />
                              <span>
                                {isProcessingAvatar ? 'Optimizing & Checking...' : 'Upload Photo'}
                              </span>
                            </label>
                            {avatar && (
                              <button
                                type="button"
                                onClick={() => setAvatar(undefined)}
                                className="inline-flex min-h-[40px] items-center rounded-lg px-2.5 text-xs font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:min-h-[32px] whitespace-nowrap"
                              >
                                Initials
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-6 gap-2">
                          {PRESET_AVATARS.map((preset) => {
                            const val = makePresetAvatarValue(preset.id);
                            const selected = avatar === val;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => setAvatar(val)}
                                title={preset.label}
                                aria-label={`${preset.label} avatar`}
                                aria-pressed={selected}
                                className={`flex aspect-square w-full items-center justify-center rounded-xl p-1 transition-all ${
                                  selected
                                    ? 'bg-blue-50 ring-2 ring-blue-600 dark:bg-blue-950/60 dark:ring-blue-400'
                                    : 'hover:bg-slate-200/70 dark:hover:bg-slate-800'
                                }`}
                              >
                                <UserAvatar
                                  name={preset.label}
                                  avatar={val}
                                  size="sm"
                                  className="!h-full !w-full !rounded-lg"
                                />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="friend-code-input" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                        Your 6-Digit Friend Code
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomizingCode(true);
                            setIsKeypadMode((prev) => !prev);
                          }}
                          aria-pressed={isKeypadMode}
                          className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors sm:min-h-[34px] whitespace-nowrap ${
                            isKeypadMode
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Grid3X3 className="h-3 w-3" />
                          Keypad Mode
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomizingCode((prev) => {
                              const next = !prev;
                              if (!next) setIsKeypadMode(false);
                              return next;
                            });
                          }}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-blue-600 hover:bg-blue-50 hover:text-blue-700 dark:text-blue-400 dark:hover:bg-blue-950/50 dark:hover:text-blue-300 sm:min-h-[34px] sm:px-2 whitespace-nowrap"
                        >
                          <Pencil className="h-3 w-3" />
                          {isCustomizingCode ? 'Done editing' : 'Customize code'}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        id="friend-code-input"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        value={code}
                        onFocus={() => setIsCustomizingCode(true)}
                        onChange={(e) => {
                          setIsCustomizingCode(true);
                          setCode(normalizeFriendCode(e.target.value));
                          if (error) setError(null);
                        }}
                        placeholder="482910"
                        aria-label="Your 6-digit numeric Friend Code"
                        className={`min-w-0 w-full flex-1 rounded-xl border px-4 py-3 font-mono text-lg font-semibold tracking-[0.25em] transition-colors focus:outline-none tabular-nums ${
                          isCustomizingCode
                            ? 'border-blue-600 bg-white text-slate-900 ring-2 ring-blue-600/15 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900'
                            : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900'
                        }`}
                      />

                      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center shrink-0">
                        <button
                          type="button"
                          onClick={handleCopy}
                          className="inline-flex h-[46px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                        >
                          {copiedCode ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                              Copy
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={handleRegenerate}
                          className="inline-flex h-[46px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                          title="Generate a new random 6-digit Friend Code"
                        >
                          <RefreshCw className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                          New
                        </button>
                      </div>
                    </div>

                    {isKeypadMode && (
                      <NumericKeypad
                        value={code}
                        onChange={(nextVal) => {
                          setIsCustomizingCode(true);
                          setCode(nextVal);
                          if (error) setError(null);
                        }}
                        label="Friend Code Keypad"
                        onDone={() => setIsKeypadMode(false)}
                        doneLabel="Close Keypad"
                      />
                    )}
                  </div>

                  {/* Optional Account Password Toggle */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={wantsPassword}
                        onChange={(e) => {
                          setWantsPassword(e.target.checked);
                          setError(null);
                        }}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                      />
                      <div className="min-w-0">
                        <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Set an account password to log in later
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                          Generates a 15-character alphanumeric login code linked to this name and Friend Code.
                        </span>
                      </div>
                    </label>

                    {wantsPassword && (
                      <div className="animate-panel-enter mt-3.5 space-y-3 border-t border-slate-200 pt-3.5 dark:border-slate-800">
                        <div className="relative">
                          <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                          <input
                            type={showCreatePassword ? 'text' : 'password'}
                            value={createPassword}
                            onChange={(e) => {
                              setCreatePassword(e.target.value);
                              if (error) setError(null);
                            }}
                            placeholder="Account password (min 8 characters)"
                            aria-label="Account password"
                            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-10 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => setShowCreatePassword((p) => !p)}
                            aria-label={showCreatePassword ? 'Hide password' : 'Show password'}
                            className="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-7 sm:w-7"
                          >
                            {showCreatePassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </div>

                        <input
                          type={showCreatePassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (error) setError(null);
                          }}
                          placeholder="Confirm password"
                          aria-label="Confirm account password"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                        />
                      </div>
                    )}
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="animate-banner-enter rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    data-no-press-scale="true"
                    disabled={isSubmitting}
                    className="ui-press-subtle flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                  >
                    {isSubmitting
                      ? 'Creating Account...'
                      : wantsPassword
                      ? 'Set Password & Get 15-Char Code'
                      : 'Start Chatting'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <form key="login" onSubmit={(e) => void handleLoginSubmit(e)} className="animate-panel-enter space-y-5">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                      Log in to your account
                    </h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Sign in using your Username, 6-digit Friend Code, or 15-character login code.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="account-code-login" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                        Username, Friend Code, or 15-Char Code
                      </label>
                      {loginIdentifier.trim() && (
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                          {isValidFriendCode(loginIdentifier.trim())
                            ? '6-digit Friend Code'
                            : isValidAccountCode(normalizeAccountCode(loginIdentifier))
                            ? '15-char Login Code'
                            : 'Username'}
                        </span>
                      )}
                    </div>
                    <input
                      id="account-code-login"
                      type="text"
                      maxLength={40}
                      autoFocus
                      value={loginIdentifier}
                      onChange={(e) => {
                        setLoginIdentifier(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Alex Morgan, 482910, or 7K4M9-P2X8Q-1W5Z3"
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                    />
                    {isValidAccountCode(normalizeAccountCode(loginIdentifier)) && (
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        Code: {formatAccountCode(normalizeAccountCode(loginIdentifier))}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="account-password-login" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                      <input
                        id="account-password-login"
                        type={showLoginPassword ? 'text' : 'password'}
                        value={loginPassword}
                        onChange={(e) => {
                          setLoginPassword(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="Enter your account password"
                        className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((p) => !p)}
                        aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-7 sm:w-7"
                      >
                        {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="animate-banner-enter rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    data-no-press-scale="true"
                    disabled={isSubmitting}
                    className="ui-press-subtle flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                  >
                    <LogIn className="h-4 w-4" />
                    {isSubmitting ? 'Signing In...' : 'Log In to Account'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </main>

      <footer className="relative z-10 mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>Chatter Lite · Private 1-on-1 messaging</span>
        <span>Made by Riddhimaan Dev and Krithikesh Sarkar</span>
      </footer>
    </div>
  );
}
