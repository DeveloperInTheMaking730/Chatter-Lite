import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { copyTextToClipboard, formatAccountCode } from '../lib/friendCode';
import type {
  AuthenticatedAccount,
  AutoMessageConfig,
  PerformanceMode,
  UserProfile,
} from '../types/chat';

interface AccountPasswordModalProps {
  isOpen: boolean;
  perfMode: PerformanceMode;
  onClose: () => void;
  profile: UserProfile;
  autoMessageConfig: AutoMessageConfig;
  accountCode: string | null;
  authToken: string | null;
  onAccountAuthenticated: (account: AuthenticatedAccount, token: string) => void;
  onTokenRefreshed: (token: string) => void;
}

export function AccountPasswordModal({
  isOpen,
  perfMode,
  onClose,
  profile,
  autoMessageConfig,
  accountCode,
  authToken,
  onAccountAuthenticated,
  onTokenRefreshed,
}: AccountPasswordModalProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [justCreatedCode, setJustCreatedCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!isOpen) {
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
    }
  }, [isOpen]);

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
    window.setTimeout(() => setCopiedCode(false), 2000);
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
      setError(err instanceof Error ? err.message : 'Unable to create account password.');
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
      setSuccessNotice('Password updated. Your 15-character login code stays the same.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isFeather = perfMode === 'feather';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        isFeather ? 'bg-slate-950/75' : 'bg-slate-950/60 backdrop-blur-xs'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account Password and Login Code"
        className={`w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-6 ${
          isFeather ? '' : 'animate-overlay-enter'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
              {isProtected ? <ShieldCheck className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {isProtected ? 'Account Login Code' : 'Set Account Password'}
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
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  Your 15-Character Alphanumeric Login Code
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

              <p className="mt-2.5 text-[11px] leading-relaxed text-emerald-800 dark:text-emerald-300">
                Save this 15-character code. Next time you open Chatter Lite, use{' '}
                <span className="font-semibold">Log In with Code</span> with this code and your password to restore your profile and Friend Code.
              </p>
            </div>

            <form
              onSubmit={handleChangePassword}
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
                <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}

              {successNotice && (
                <p role="status" className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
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
          <form onSubmit={handleSetupPassword} className="mt-5 space-y-4">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Set a password for this session to receive a unique{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                15-character alphanumeric code
              </span>
              . You can use that code and password to log back into this account anytime.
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
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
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
