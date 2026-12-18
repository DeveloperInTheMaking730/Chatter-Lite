import { useEffect, useState, type FormEvent } from 'react';
import { Check, Grid3X3, History, Link2, Plus, RefreshCw, Users, X } from 'lucide-react';
import { isValidFriendCode, normalizeFriendCode } from '../lib/friendCode';
import {
  dateInputValueToTimestamp,
  extractGroupInviteTokenFromInput,
  timestampToDateInputValue,
} from '../lib/groupInvite';
import type {
  ChatThread,
  GroupHistoryPolicy,
  GroupHistoryShareMode,
  UserProfile,
} from '../types/chat';
import { NumericKeypad } from './NumericKeypad';
import { UserAvatar } from './UserAvatar';

interface SelectedMember {
  code: string;
  name: string;
}

interface CreateGroupModalProps {
  isOpen: boolean;
  profile: UserProfile;
  existingContacts: ChatThread[];
  categoryOptions?: Array<{ id: string; name: string }>;
  onClose: () => void;
  onCreateGroup: (payload: {
    name: string;
    memberCodes: string[];
    memberNames: Record<string, string>;
    historyPolicy?: GroupHistoryPolicy;
    categoryId?: string;
  }) => Promise<void>;
  onJoinGroupByInvite?: (token: string) => Promise<void>;
}

export function CreateGroupModal({
  isOpen,
  profile,
  existingContacts,
  categoryOptions,
  onClose,
  onCreateGroup,
  onJoinGroupByInvite,
}: CreateGroupModalProps) {
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [groupName, setGroupName] = useState('');
  const [groupCategoryId, setGroupCategoryId] = useState('');
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [inviteLinkInput, setInviteLinkInput] = useState('');
  const [isKeypadOpen, setIsKeypadOpen] = useState(false);
  const [selectedMembers, setSelectedMembers] = useState<SelectedMember[]>([]);
  const [historyMode, setHistoryMode] = useState<GroupHistoryShareMode>('none');
  const [historyDateStr, setHistoryDateStr] = useState<string>(() =>
    timestampToDateInputValue()
  );
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setMode('create');
    setGroupName('');
    setGroupCategoryId('');
    setFriendCodeInput('');
    setInviteLinkInput('');
    setIsKeypadOpen(false);
    setSelectedMembers([]);
    setHistoryMode('none');
    setHistoryDateStr(timestampToDateInputValue());
    setError(null);
    setIsSubmitting(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const selectedCodeSet = new Set(selectedMembers.map((m) => m.code));

  const addFriendByCode = (rawCode: string, explicitName?: string) => {
    const cleaned = normalizeFriendCode(rawCode);
    if (!isValidFriendCode(cleaned)) {
      setError('Enter a valid 6-digit Friend Code (numbers 0–9 only).');
      return;
    }
    if (cleaned === profile.code) {
      setError('You are already included as the group creator.');
      return;
    }
    if (selectedCodeSet.has(cleaned)) {
      setError(`Friend ${cleaned} is already added.`);
      return;
    }

    const knownThread = existingContacts.find((c) => c.code === cleaned);
    const resolvedName =
      explicitName?.trim() ||
      (knownThread && knownThread.name !== knownThread.code ? knownThread.name : `Peer ${cleaned}`);

    setSelectedMembers((prev) => [...prev, { code: cleaned, name: resolvedName }]);
    setFriendCodeInput('');
    setError(null);
  };

  const toggleContactMember = (contact: ChatThread) => {
    if (selectedCodeSet.has(contact.code)) {
      setSelectedMembers((prev) => prev.filter((m) => m.code !== contact.code));
      setError(null);
      return;
    }
    const label = contact.name !== contact.code ? contact.name : `Peer ${contact.code}`;
    setSelectedMembers((prev) => [...prev, { code: contact.code, name: label }]);
    setError(null);
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (isSubmitting) return;

    if (mode === 'join') {
      if (!onJoinGroupByInvite) return;
      const token = extractGroupInviteTokenFromInput(inviteLinkInput);
      if (!token) {
        setError('Paste a valid group invite link or token.');
        return;
      }
      setError(null);
      setIsSubmitting(true);
      try {
        await onJoinGroupByInvite(token);
        onClose();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to join group chat.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const cleanName = groupName.trim().slice(0, 60);
    if (!cleanName) {
      setError('Enter a name for your group chat.');
      return;
    }

    const extraMembers = [...selectedMembers];
    const pendingTypedCode = normalizeFriendCode(friendCodeInput);
    if (pendingTypedCode.length > 0) {
      if (!isValidFriendCode(pendingTypedCode)) {
        setError('Finish entering a valid 6-digit Friend Code or clear the field.');
        return;
      }
      if (pendingTypedCode !== profile.code && !selectedCodeSet.has(pendingTypedCode)) {
        const knownThread = existingContacts.find((c) => c.code === pendingTypedCode);
        extraMembers.push({
          code: pendingTypedCode,
          name:
            knownThread && knownThread.name !== knownThread.code
              ? knownThread.name
              : `Peer ${pendingTypedCode}`,
        });
      }
    }

    if (extraMembers.length === 0) {
      setError('Add at least one friend using their 6-digit Friend Code.');
      return;
    }

    const memberNames: Record<string, string> = {};
    for (const m of extraMembers) {
      memberNames[m.code] = m.name;
    }

    let historyPolicy: GroupHistoryPolicy = { mode: historyMode };
    if (historyMode === 'custom_date') {
      const since = dateInputValueToTimestamp(historyDateStr);
      if (!since) {
        setError('Pick a valid start date for sharing past messages.');
        return;
      }
      historyPolicy = { mode: 'custom_date', since };
    }

    setError(null);
    setIsSubmitting(true);
    try {
      await onCreateGroup({
        name: cleanName,
        memberCodes: extraMembers.map((m) => m.code),
        memberNames,
        historyPolicy,
        categoryId: groupCategoryId || undefined,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create group chat.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-group-title"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div className="animate-overlay-enter flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
              {mode === 'join' ? <Link2 className="h-4 w-4" /> : <Users className="h-4 w-4" />}
            </div>
            <div>
              <h2
                id="create-group-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                {mode === 'join' ? 'Join via Invite Link' : 'Create Permanent Group'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {mode === 'join'
                  ? 'Paste a shared group link or invite token'
                  : 'Add friends by their 6-digit Friend Code'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close create group modal"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {onJoinGroupByInvite && (
          <div className="grid grid-cols-2 gap-1.5 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setMode('create');
                setError(null);
              }}
              className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors ${
                mode === 'create'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Create Group</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setMode('join');
                setError(null);
              }}
              className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors ${
                mode === 'join'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Join via Link</span>
            </button>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {mode === 'join' ? (
              <div key="join" className="animate-panel-enter">
                <label
                  htmlFor="group-invite-link-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Group Invite Link or Token
                </label>
                <input
                  id="group-invite-link-input"
                  type="text"
                  autoFocus
                  value={inviteLinkInput}
                  onChange={(e) => {
                    setInviteLinkInput(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="https://.../?groupInvite=..."
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                />
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  Paste the full invite URL or invite code shared by a group member to join right away.
                </p>
              </div>
            ) : (
              <div key="create" className="animate-panel-enter space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="group-name-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Group Name
                </label>
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                  {groupName.length}/60
                </span>
              </div>
              <input
                id="group-name-input"
                type="text"
                maxLength={60}
                autoFocus
                value={groupName}
                onChange={(e) => {
                  setGroupName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Weekend Hangout, Study Squad..."
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
              />
            </div>

            {categoryOptions && categoryOptions.length > 0 && (
              <div>
                <label
                  htmlFor="group-category-select"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Category (optional)
                </label>
                <select
                  id="group-category-select"
                  disabled={isSubmitting}
                  value={groupCategoryId}
                  onChange={(e) => setGroupCategoryId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="">Uncategorized</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="group-friend-code-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Add Contact
                </label>
                <button
                  type="button"
                  onClick={() => setIsKeypadOpen((prev) => !prev)}
                  aria-pressed={isKeypadOpen}
                  className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    isKeypadOpen
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <Grid3X3 className="h-3 w-3" />
                  <span>Keypad</span>
                </button>
              </div>

              <div className="mt-1.5 flex items-center gap-2">
                <input
                  id="group-friend-code-input"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={friendCodeInput}
                  onChange={(e) => {
                    setFriendCodeInput(normalizeFriendCode(e.target.value));
                    if (error) setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addFriendByCode(friendCodeInput);
                    }
                  }}
                  placeholder="6-digit code (e.g. 482910)"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-sm font-semibold tracking-[0.18em] text-slate-900 placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => addFriendByCode(friendCodeInput)}
                  className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {isKeypadOpen && (
                <div className="mt-2.5">
                  <NumericKeypad
                    value={friendCodeInput}
                    onChange={(val) => {
                      setFriendCodeInput(val);
                      if (error) setError(null);
                    }}
                    label="Friend Code Keypad"
                    onDone={() => {
                      if (isValidFriendCode(friendCodeInput)) {
                        addFriendByCode(friendCodeInput);
                      } else {
                        setIsKeypadOpen(false);
                      }
                    }}
                    doneLabel={isValidFriendCode(friendCodeInput) ? 'Add Code' : 'Hide Keypad'}
                  />
                </div>
              )}
            </div>

            {existingContacts.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Your Friends
                </p>
                <div className="mt-1.5 max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
                  {existingContacts.map((contact) => {
                    const isPicked = selectedCodeSet.has(contact.code);
                    const label =
                      contact.name !== contact.code ? contact.name : `Peer ${contact.code}`;
                    return (
                      <button
                        key={contact.code}
                        type="button"
                        data-no-press-scale="true"
                        onClick={() => toggleContactMember(contact)}
                        className={`ui-press-subtle flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                          isPicked
                            ? 'border-blue-500 bg-blue-50/80 text-blue-900 dark:border-blue-600 dark:bg-blue-950/50 dark:text-blue-100'
                            : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar name={label} avatar={contact.avatar} size="xs" />
                          <span className="truncate font-medium">{label}</span>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                            {contact.code}
                          </span>
                        </div>
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                            isPicked
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                          }`}
                        >
                          {isPicked && <Check className="h-3 w-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Members ({selectedMembers.length + 1})
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
                  <span className="max-w-[120px] truncate">{profile.name}</span>
                  <span className="font-mono text-[11px] opacity-75">You</span>
                </span>
                {selectedMembers.map((member) => (
                  <span
                    key={member.code}
                    className="animate-chip-enter inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <span className="max-w-[120px] truncate">{member.name}</span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {member.code}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedMembers((prev) => prev.filter((m) => m.code !== member.code))
                      }
                      aria-label={`Remove ${member.name}`}
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <label
                htmlFor="create-group-history-mode"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <History className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>Past messages for future members</span>
              </label>
              <select
                id="create-group-history-mode"
                disabled={isSubmitting}
                value={historyMode}
                onChange={(e) => {
                  setHistoryMode(e.target.value as GroupHistoryShareMode);
                  if (error) setError(null);
                }}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="none">New messages only (from join)</option>
                <option value="hours_24">Last 24 hours</option>
                <option value="days_7">Last 7 days</option>
                <option value="days_30">Last 30 days</option>
                <option value="custom_date">From a specific date...</option>
                <option value="all">All past messages</option>
              </select>
              {historyMode === 'custom_date' && (
                <input
                  type="date"
                  disabled={isSubmitting}
                  max={timestampToDateInputValue(Date.now())}
                  value={historyDateStr}
                  onChange={(e) => {
                    setHistoryDateStr(e.target.value);
                    if (error) setError(null);
                  }}
                  aria-label="Share past messages since date"
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              )}
            </div>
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

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5 dark:border-slate-800">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>{mode === 'join' ? 'Joining...' : 'Creating...'}</span>
                </>
              ) : mode === 'join' ? (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Join Group</span>
                </>
              ) : (
                <>
                  <Users className="h-3.5 w-3.5" />
                  <span>Create Group</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
