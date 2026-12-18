import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Dices,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import {
  copyTextToClipboard,
  formatAccountCode,
  generateFriendCode,
  isValidFriendCode,
  normalizeFriendCode,
} from '../lib/friendCode';
import { moderateContentWithQuinn } from '../lib/quinnControls';
import type {
  AuthenticatedAccount,
  AutoMessageConfig,
  QuinnAutomationSettings,
  UserProfile,
} from '../types/chat';

interface AccountPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile;
  autoMessageConfig: AutoMessageConfig;
  accountCode: string | null;
  authToken: string | null;
  quinnSettings: QuinnAutomationSettings;
  onAccountAuthenticated: (account: AuthenticatedAccount, token: string) => void;
  onAccountUpdated: (account: AuthenticatedAccount, newToken?: string) => void;
  onTokenRefreshed: (token: string) => void;
}

export function AccountPasswordModal({
  isOpen,
  onClose,
  profile,
  autoMessageConfig,
  accountCode,
  authToken,
  quinnSettings,
  onAccountAuthenticated,
  onAccountUpdated,
  onTokenRefreshed,
}: AccountPasswordModalProps) {
  const [usernameInput, setUsernameInput] = useState(profile.name);
  const [friendCodeInput, setFriendCodeInput] = useState(profile.code);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [showRegenConfirm, setShowRegenConfirm] = useState(false);
  const [regenPassword, setRegenPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [justCreatedCode, setJustCreatedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedFriendCode, setCopiedFriendCode] = useState(false);
  const copiedCodeTimerRef = useRef<number | null>(null);
  const copiedFriendTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedCodeTimerRef.current !== null) {
        window.clearTimeout(copiedCodeTimerRef.current);
      }
      if (copiedFriendTimerRef.current !== null) {
        window.clearTimeout(copiedFriendTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setUsernameInput(profile.name);
      setFriendCodeInput(profile.code);
      setError(null);
      setSuccessNotice(null);
      setShowRegenConfirm(false);
      setRegenPassword('');
    } else {
      setPassword('');
      setConfirmPassword('');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowPassword(false);
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setError(null);
      setSuccessNotice(null);
      setJustCreatedCode(null);
      setCopiedCode(false);
      setCopiedFriendCode(false);
      setShowRegenConfirm(false);
      setRegenPassword('');
    }
  }, [isOpen, profile.name, profile.code]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeCode = justCreatedCode ?? accountCode;
  const isProtected = Boolean(activeCode && authToken);

  const handleCopyAccountCode = async (rawCode: string) => {
    const copied = await copyTextToClipboard(rawCode);
    if (!copied) return;
    setCopiedCode(true);
    if (copiedCodeTimerRef.current !== null) {
      window.clearTimeout(copiedCodeTimerRef.current);
    }
    copiedCodeTimerRef.current = window.setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyFriendCode = async (rawCode: string) => {
    const copied = await copyTextToClipboard(rawCode);
    if (!copied) return;
    setCopiedFriendCode(true);
    if (copiedFriendTimerRef.current !== null) {
      window.clearTimeout(copiedFriendTimerRef.current);
    }
    copiedFriendTimerRef.current = window.setTimeout(() => setCopiedFriendCode(false), 2000);
  };

  const handleSetupPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password.length > 128) {
      setError('Password cannot exceed 128 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setSuccessNotice(null);

    const setupController = new AbortController();
    const setupTimeoutId = window.setTimeout(() => setupController.abort(), 12_000);

    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: profile.name,
          friendCode: profile.code,
          avatar: profile.avatar,
          password,
          autoMessageConfig,
        }),
        signal: setupController.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        accountCode?: string;
        token?: string;
        account?: AuthenticatedAccount;
        error?: string;
      };
      if (!res.ok || !data.accountCode || !data.token || !data.account) {
        throw new Error(data.error || 'Unable to create account password.');
      }

      setJustCreatedCode(data.accountCode);
      setPassword('');
      setConfirmPassword('');
      onAccountAuthenticated(data.account, data.token);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Account setup timed out. Please try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to create account password.');
      }
    } finally {
      window.clearTimeout(setupTimeoutId);
      setIsSubmitting(false);
    }
  };

  const handleSaveIdentity = async (e: FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    const cleanedName = usernameInput.trim().slice(0, 40);
    const cleanedFriendCode = normalizeFriendCode(friendCodeInput);

    if (!cleanedName) {
      setError('Username cannot be empty.');
      return;
    }
    if (!isValidFriendCode(cleanedFriendCode)) {
      setError('Friend Code must be exactly 6 digits (0-9).');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setSuccessNotice(null);

    const updateController = new AbortController();
    const updateTimeoutId = window.setTimeout(() => updateController.abort(), 12_000);

    try {
      const mod = await moderateContentWithQuinn({ name: cleanedName });
      if (!mod.allowed) {
        throw new Error(mod.reason || 'That username was blocked by Quinn safety moderation.');
      }

      const res = await fetch('/api/auth/account', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name: cleanedName,
          friendCode: cleanedFriendCode,
        }),
        signal: updateController.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        account?: AuthenticatedAccount;
        error?: string;
      };
      if (!res.ok || !data.account) {
        throw new Error(data.error || 'Unable to update username or Friend Code.');
      }

      onAccountUpdated(data.account);
      setSuccessNotice('Username and Friend Code updated.');
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Update timed out. Please try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to update credentials.');
      }
    } finally {
      window.clearTimeout(updateTimeoutId);
      setIsSubmitting(false);
    }
  };

  const handleRegenerateAccountCode = async (e: FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    if (!regenPassword) {
      setError('Enter your current password to regenerate your 15-character login code.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setSuccessNotice(null);

    try {
      const res = await fetch('/api/auth/regenerate-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ currentPassword: regenPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        accountCode?: string;
        token?: string;
        account?: AuthenticatedAccount;
        error?: string;
      };
      if (!res.ok || !data.accountCode || !data.token || !data.account) {
        throw new Error(data.error || 'Unable to regenerate 15-character login code.');
      }

      setJustCreatedCode(data.accountCode);
      setRegenPassword('');
      setShowRegenConfirm(false);
      onAccountUpdated(data.account, data.token);
      setSuccessNotice('New 15-character login code generated. Be sure to save it.');
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to regenerate 15-character login code.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setSuccessNotice(null);

    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Unable to change password.');
      }

      onTokenRefreshed(data.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSuccessNotice('Password updated. Your login code stays the same.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account Credentials & Security"
        className="animate-overlay-enter w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
              {isProtected ? <ShieldCheck className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {isProtected ? 'Account Credentials' : 'Set Account Password'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {profile.name} · <span className="font-mono">{profile.code}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isProtected && activeCode ? (
          <div className="mt-5 space-y-5">
            {/* Username & 6-Digit Friend Code Management */}
            <form onSubmit={(e) => void handleSaveIdentity(e)} className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Username &amp; Friend Code
                </h3>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Sign in with any credential
                </span>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="cred-username-input"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                >
                  Username
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                  <input
                    id="cred-username-input"
                    type="text"
                    maxLength={40}
                    value={usernameInput}
                    onChange={(e) => {
                      setUsernameInput(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Unique username"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs font-medium text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="cred-friend-code-input"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                >
                  6-Digit Friend Code
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="cred-friend-code-input"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={friendCodeInput}
                    onChange={(e) => {
                      setFriendCodeInput(normalizeFriendCode(e.target.value));
                      if (error) setError(null);
                    }}
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold tracking-[0.2em] text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setFriendCodeInput(generateFriendCode())}
                    title="Generate random Friend Code"
                    aria-label="Generate random Friend Code"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    <Dices className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyFriendCode(friendCodeInput)}
                    title="Copy Friend Code"
                    aria-label="Copy Friend Code"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    {copiedFriendCode ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                data-no-press-scale="true"
                disabled={
                  isSubmitting ||
                  (usernameInput.trim() === profile.name &&
                    normalizeFriendCode(friendCodeInput) === profile.code)
                }
                className="ui-press-subtle inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                <Check className="h-3.5 w-3.5" />
                Save Username &amp; Friend Code
              </button>
            </form>

            {/* 15-Char Alphanumeric Login Code */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  15-Character Alphanumeric Login Code
                </span>
                <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                  15 chars
                </span>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5 dark:border-emerald-900/60 dark:bg-slate-950">
                <code className="truncate font-mono text-sm font-bold tracking-[0.14em] text-slate-900 dark:text-slate-100 select-all">
                  {formatAccountCode(activeCode)}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyAccountCode(activeCode)}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:min-h-[34px] sm:px-2.5 whitespace-nowrap"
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
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2">
                <p className="text-[11px] leading-relaxed text-emerald-800 dark:text-emerald-300">
                  Log in with your Username, Friend Code, or this 15-character code.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowRegenConfirm((p) => !p);
                    setError(null);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/50 whitespace-nowrap"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{showRegenConfirm ? 'Cancel' : 'Regenerate'}</span>
                </button>
              </div>

              {showRegenConfirm && (
                <form
                  onSubmit={(e) => void handleRegenerateAccountCode(e)}
                  className="animate-panel-enter mt-3 space-y-2 border-t border-emerald-200/80 pt-3 dark:border-emerald-900/60"
                >
                  <input
                    type="password"
                    value={regenPassword}
                    onChange={(e) => {
                      setRegenPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Enter current password to issue new code"
                    aria-label="Current password for code regeneration"
                    className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-emerald-900/70 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    data-no-press-scale="true"
                    disabled={isSubmitting}
                    className="ui-press-subtle inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Issue New 15-Char Login Code
                  </button>
                </form>
              )}
            </div>

            {/* Change Password */}
            <form
              onSubmit={(e) => void handleChangePassword(e)}
              className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
            >
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Change Password
              </h3>

              <div className="relative">
                <input
                  type={showCurrentPassword ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Current password"
                  aria-label="Current password"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-3.5 pr-10 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword((p) => !p)}
                  aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                  className="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-7 sm:w-7"
                >
                  {showCurrentPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>

              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="New password (min 8 characters)"
                  aria-label="New password"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-3.5 pr-10 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((p) => !p)}
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  className="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-7 sm:w-7"
                >
                  {showNewPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>

              <input
                type={showNewPassword ? 'text' : 'password'}
                value={confirmNewPassword}
                onChange={(e) => {
                  setConfirmNewPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Confirm new password"
                aria-label="Confirm new password"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
              />

              {error && (
                <p role="alert" className="animate-banner-enter text-xs font-medium text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}

              {successNotice && (
                <p role="status" className="animate-banner-enter text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  {successNotice}
                </p>
              )}

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[38px] whitespace-nowrap"
                >
                  Done
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 sm:min-h-[38px] whitespace-nowrap"
                >
                  {isSubmitting ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSetupPassword(e)} className="mt-5 space-y-4">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Set a password for this session to receive a unique{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                15-character alphanumeric code
              </span>
              . You can sign back in anytime using your username, Friend Code, or 15-character login code.
            </p>

            <div className="space-y-2">
              <label htmlFor="modal-acc-password" className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                Account Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  id="modal-acc-password"
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-7 sm:w-7"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="modal-acc-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                Confirm Password
              </label>
              <input
                id="modal-acc-confirm"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Re-enter your password"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
              />
            </div>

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
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[40px] whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 sm:min-h-[40px] whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {isSubmitting ? 'Creating...' : 'Create Password & Get Code'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
