import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Ban,
  Check,
  Copy,
  Download,
  History,
  Link2,
  QrCode,
  RefreshCw,
  Share2,
  Users,
  X,
} from 'lucide-react';
import { copyTextToClipboard } from '../lib/friendCode';
import {
  buildGroupInviteUrl,
  dateInputValueToTimestamp,
  formatHistoryPolicyLabel,
  formatInviteExpiry,
  timestampToDateInputValue,
} from '../lib/groupInvite';
import type {
  GroupHistoryPolicy,
  GroupHistoryShareMode,
  GroupInviteRecord,
} from '../types/chat';

interface GroupInviteModalProps {
  isOpen: boolean;
  groupId: string;
  groupName: string;
  memberCount: number;
  defaultHistoryPolicy?: GroupHistoryPolicy;
  onClose: () => void;
  onFetchInvite: (groupId: string) => Promise<GroupInviteRecord | null>;
  onCreateInvite: (
    groupId: string,
    options?: {
      expiresInHours?: number;
      regenerate?: boolean;
      historyPolicy?: GroupHistoryPolicy;
    }
  ) => Promise<GroupInviteRecord>;
  onRevokeInvite: (groupId: string) => Promise<void>;
}

const EXPIRY_OPTIONS: Array<{ label: string; hours: number }> = [
  { label: '24 hours', hours: 24 },
  { label: '7 days', hours: 168 },
  { label: '30 days', hours: 720 },
];

const HISTORY_MODE_OPTIONS: Array<{ value: GroupHistoryShareMode; label: string }> = [
  { value: 'none', label: 'New messages only (from join)' },
  { value: 'hours_24', label: 'Last 24 hours' },
  { value: 'days_7', label: 'Last 7 days' },
  { value: 'days_30', label: 'Last 30 days' },
  { value: 'custom_date', label: 'From a specific date...' },
  { value: 'all', label: 'All past messages' },
];

export function GroupInviteModal({
  isOpen,
  groupId,
  groupName,
  memberCount,
  defaultHistoryPolicy,
  onClose,
  onFetchInvite,
  onCreateInvite,
  onRevokeInvite,
}: GroupInviteModalProps) {
  const [invite, setInvite] = useState<GroupInviteRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [expiresInHours, setExpiresInHours] = useState<number>(168);
  const [historyMode, setHistoryMode] = useState<GroupHistoryShareMode>(
    defaultHistoryPolicy?.mode ?? 'none'
  );
  const [historyDateStr, setHistoryDateStr] = useState<string>(() =>
    timestampToDateInputValue(defaultHistoryPolicy?.since)
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [wasRevoked, setWasRevoked] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const defaultHistoryPolicyRef = useRef(defaultHistoryPolicy);
  defaultHistoryPolicyRef.current = defaultHistoryPolicy;
  const onFetchInviteRef = useRef(onFetchInvite);
  onFetchInviteRef.current = onFetchInvite;
  const onCreateInviteRef = useRef(onCreateInvite);
  onCreateInviteRef.current = onCreateInvite;
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !groupId) return;
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    setWasRevoked(false);
    setCopiedLink(false);

    const fallbackPolicy = defaultHistoryPolicyRef.current ?? { mode: 'none' as const };
    setHistoryMode(fallbackPolicy.mode);
    setHistoryDateStr(timestampToDateInputValue(fallbackPolicy.since));

    void (async () => {
      try {
        const existing = await onFetchInviteRef.current(groupId);
        if (cancelled) return;
        if (existing) {
          setInvite(existing);
          const effectivePolicy = existing.historyPolicy ?? fallbackPolicy;
          setHistoryMode(effectivePolicy.mode);
          setHistoryDateStr(timestampToDateInputValue(effectivePolicy.since));
        } else {
          const created = await onCreateInviteRef.current(groupId, {
            expiresInHours: 168,
            historyPolicy: fallbackPolicy,
          });
          if (!cancelled) {
            setInvite(created);
            const effectivePolicy = created.historyPolicy ?? fallbackPolicy;
            setHistoryMode(effectivePolicy.mode);
            setHistoryDateStr(timestampToDateInputValue(effectivePolicy.since));
          }
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load invite link.');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, groupId]);

  const inviteUrl = invite ? buildGroupInviteUrl(invite.token) : '';

  useEffect(() => {
    if (!isOpen || !inviteUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(inviteUrl, {
      width: 440,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, inviteUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape' && !isMutating) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isMutating, onClose]);

  if (!isOpen) return null;

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyLink = async () => {
    if (!inviteUrl) return;
    const copied = await copyTextToClipboard(inviteUrl);
    if (!copied) return;
    setCopiedLink(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleNativeShare = async () => {
    if (!inviteUrl || !canNativeShare) return;
    try {
      await navigator.share({
        title: `Join ${groupName}`,
        text: `Join the "${groupName}" group chat:`,
        url: inviteUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const buildSelectedHistoryPolicy = (
    nextMode: GroupHistoryShareMode = historyMode,
    nextDateStr: string = historyDateStr
  ): GroupHistoryPolicy => {
    if (nextMode === 'custom_date') {
      const since = dateInputValueToTimestamp(nextDateStr);
      return since ? { mode: 'custom_date', since } : { mode: 'none' };
    }
    return { mode: nextMode };
  };

  const handleGenerateNew = async (
    regenerate: boolean,
    nextHours = expiresInHours,
    nextPolicy?: GroupHistoryPolicy
  ) => {
    if (isMutating) return;
    const policyToUse = nextPolicy ?? buildSelectedHistoryPolicy();
    if (historyMode === 'custom_date' && !policyToUse.since && !nextPolicy) {
      setError('Pick a valid start date for sharing old messages.');
      return;
    }
    setIsMutating(true);
    setError(null);
    setWasRevoked(false);
    try {
      const next = await onCreateInvite(groupId, {
        expiresInHours: nextHours,
        regenerate,
        historyPolicy: policyToUse,
      });
      setInvite(next);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to generate invite link.');
    } finally {
      setIsMutating(false);
    }
  };

  const handleRevoke = async () => {
    if (isMutating) return;
    setIsMutating(true);
    setError(null);
    try {
      await onRevokeInvite(groupId);
      setInvite(null);
      setWasRevoked(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to revoke invite link.');
    } finally {
      setIsMutating(false);
    }
  };

  const safeQrFilename = `${groupName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'group'}-invite-qr.png`;

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-invite-modal-title"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget && !isMutating) {
          onClose();
        }
      }}
    >
      <div className="animate-overlay-enter flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
              <QrCode className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2
                id="group-invite-modal-title"
                className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Invite to {groupName}
              </h2>
              <p className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <Users className="h-3 w-3" />
                <span>
                  {memberCount} member{memberCount === 1 ? '' : 's'} · Share link or QR code
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isMutating}
            onClick={onClose}
            aria-label="Close invite modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <RefreshCw className="h-6 w-6 animate-spin text-blue-600 dark:text-blue-400" />
              <p className="mt-2.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                Preparing invite link & QR code...
              </p>
            </div>
          ) : invite ? (
            <div key="invite-active" className="animate-panel-enter space-y-4">
              <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR code invite for ${groupName}`}
                      className="h-44 w-44 object-contain sm:h-48 sm:w-48"
                    />
                  ) : (
                    <div className="flex h-44 w-44 items-center justify-center text-xs text-slate-400 sm:h-48 sm:w-48">
                      Generating QR...
                    </div>
                  )}
                </div>

                <p className="mt-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Scan with a phone camera to join {groupName}
                </p>

                {qrDataUrl && (
                  <a
                    href={qrDataUrl}
                    download={safeQrFilename}
                    className="mt-2 inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download QR Image</span>
                  </a>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <Link2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Invite Link</span>
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {formatInviteExpiry(invite.expiresAt)}
                  </span>
                </div>

                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inviteUrl}
                    aria-label="Shareable group invite link"
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  {canNativeShare && (
                    <button
                      type="button"
                      onClick={() => void handleNativeShare()}
                      aria-label="Share invite link"
                      title="Share link"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Share2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Link Expiry
                  </span>
                  <div className="flex items-center gap-1.5">
                    {EXPIRY_OPTIONS.map((opt) => (
                      <button
                        key={opt.hours}
                        type="button"
                        disabled={isMutating}
                        onClick={() => {
                          setExpiresInHours(opt.hours);
                          void handleGenerateNew(true, opt.hours);
                        }}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                          expiresInHours === opt.hours
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="invite-history-mode"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                    >
                      <History className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Old Messages for New Members</span>
                    </label>
                  </div>
                  <select
                    id="invite-history-mode"
                    disabled={isMutating}
                    value={historyMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as GroupHistoryShareMode;
                      setHistoryMode(nextMode);
                      if (nextMode !== 'custom_date') {
                        void handleGenerateNew(true, expiresInHours, { mode: nextMode });
                      } else {
                        const since = dateInputValueToTimestamp(historyDateStr);
                        if (since) {
                          void handleGenerateNew(true, expiresInHours, {
                            mode: 'custom_date',
                            since,
                          });
                        }
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {HISTORY_MODE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  {historyMode === 'custom_date' && (
                    <div className="flex items-center gap-2">
                      <input
                        type="date"
                        disabled={isMutating}
                        max={timestampToDateInputValue(Date.now())}
                        value={historyDateStr}
                        onChange={(e) => {
                          const nextDate = e.target.value;
                          setHistoryDateStr(nextDate);
                          const since = dateInputValueToTimestamp(nextDate);
                          if (since) {
                            void handleGenerateNew(true, expiresInHours, {
                              mode: 'custom_date',
                              since,
                            });
                          }
                        }}
                        aria-label="Share old messages starting from date"
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Active share setting:{' '}
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {formatHistoryPolicyLabel(invite.historyPolicy ?? defaultHistoryPolicy)}
                    </span>
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => void handleGenerateNew(true)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isMutating ? 'animate-spin' : ''}`} />
                    <span>Reset Link</span>
                  </button>
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => void handleRevoke()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-950"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>Revoke</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div key="invite-empty" className="animate-panel-enter rounded-2xl border border-slate-200 bg-slate-50/70 p-5 text-center dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                {wasRevoked
                  ? 'Invite link revoked. Previous links and QR codes no longer work.'
                  : 'No active invite link right now.'}
              </p>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => void handleGenerateNew(false)}
                className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>{isMutating ? 'Generating...' : 'Generate New Invite Link & QR'}</span>
              </button>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="animate-banner-enter rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
