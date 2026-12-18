import { useEffect, useState } from 'react';
import { History, RefreshCw, Users, X } from 'lucide-react';
import { formatHistoryPolicyLabel, formatInviteExpiry } from '../lib/groupInvite';
import type { GroupInvitePreview } from '../types/chat';

interface JoinGroupInviteModalProps {
  invite: GroupInvitePreview | null;
  error: string | null;
  isAlreadyMember: boolean;
  currentProfile?: { name: string; code: string } | null;
  onDismiss: () => void;
  onJoin: (token: string) => Promise<void>;
  onOpenExisting?: (groupId: string) => void;
}

export function JoinGroupInviteModal({
  invite,
  error: initialError,
  isAlreadyMember,
  currentProfile,
  onDismiss,
  onJoin,
  onOpenExisting,
}: JoinGroupInviteModalProps) {
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    setJoinError(null);
    setIsJoining(false);
  }, [invite?.token, initialError]);

  useEffect(() => {
    if (!invite && !initialError) return;
    const handleKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape' && !isJoining) {
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [invite, initialError, isJoining, onDismiss]);

  if (!invite && !initialError) return null;

  const displayError = joinError || initialError;

  const handleConfirmJoin = async () => {
    if (!invite || isJoining) return;
    if (isAlreadyMember && onOpenExisting) {
      onOpenExisting(invite.groupId);
      onDismiss();
      return;
    }
    setJoinError(null);
    setIsJoining(true);
    try {
      await onJoin(invite.token);
      onDismiss();
    } catch (err: unknown) {
      setJoinError(err instanceof Error ? err.message : 'Unable to join group chat.');
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-group-invite-title"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget && !isJoining) {
          onDismiss();
        }
      }}
    >
      <div className="animate-overlay-enter w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
              <Users className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2
                id="join-group-invite-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Group Chat Invite
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {invite ? formatInviteExpiry(invite.expiresAt) : 'Invite status'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isJoining}
            onClick={onDismiss}
            aria-label="Close invite dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {invite ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {invite.groupName}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {invite.memberCount} member{invite.memberCount === 1 ? '' : 's'}
                {isAlreadyMember ? ' · You are already a member' : ''}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <p className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                  <History className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                  <span>History: {formatHistoryPolicyLabel(invite.historyPolicy)}</span>
                </p>
                {currentProfile && (
                  <p className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50/90 px-2.5 py-1 text-[11px] font-medium text-blue-700 ring-1 ring-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:ring-blue-800/70">
                    <span>
                      Joining as <span className="font-semibold">{currentProfile.name}</span>{' '}
                      <span className="font-mono tabular-nums">({currentProfile.code})</span>
                    </span>
                  </p>
                )}
              </div>
            </div>
          ) : null}

          {displayError && (
            <p
              role="alert"
              className="animate-banner-enter rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {displayError}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            disabled={isJoining}
            onClick={onDismiss}
            className="inline-flex min-h-[38px] items-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {invite ? 'Cancel' : 'Close'}
          </button>

          {invite && (
            <button
              type="button"
              disabled={isJoining}
              onClick={() => void handleConfirmJoin()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              {isJoining ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Joining...</span>
                </>
              ) : (
                <span>{isAlreadyMember ? 'Open Group' : 'Join Group'}</span>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
