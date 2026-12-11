import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Expand,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  PictureInPicture2,
  Plus,
  Shrink,
  SlidersHorizontal,
  SmilePlus,
  UserRound,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { CallReaction, CallSession } from '../types/chat';
import { EmojiPicker } from './EmojiPicker';
import { UserAvatar } from './UserAvatar';

const CALL_REACTIONS = ['👍', '❤️', '😂', '👏', '🎉', '🔥', '😮', '🙌'];
const VIDEO_AUTO_MINIMIZE_STORAGE_KEY = 'chatterlite_video_auto_minimize_v1';
const SHOW_PFP_WHEN_CAM_OFF_STORAGE_KEY = 'chatterlite_call_pfp_cam_off_v1';

interface PiPVideoElement extends HTMLVideoElement {
  autoPictureInPicture?: boolean;
}

function readInitialAutoMinimize(): boolean {
  try {
    return localStorage.getItem(VIDEO_AUTO_MINIMIZE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readInitialShowPfpWhenCamOff(): boolean {
  try {
    return localStorage.getItem(SHOW_PFP_WHEN_CAM_OFF_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

interface CallOverlayProps {
  session: CallSession;
  selfName: string;
  selfAvatar?: string;
  peerAvatar?: string;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isCameraOff: boolean;
  audioInputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
  selectedAudioDeviceId: string;
  selectedVideoDeviceId: string;
  callReactions: CallReaction[];
  isFullscreen: boolean;
  expandSignal: number;
  showPfpWhenVideoOff?: boolean;
  autoMinimizeOnSwitch?: boolean;
  ringtoneName?: string;
  isRingtoneSilent?: boolean;
  isRingtoneMuted?: boolean;
  isRingtoneBlocked?: boolean;
  onToggleMuteRingtone?: () => void;
  onUnlockRingtoneAudio?: () => void;
  onToggleShowPfpWhenVideoOff?: () => void;
  onToggleAutoMinimizeOnSwitch?: () => void;
  onToggleFullscreen: () => void;
  onAccept: () => void;
  onDecline: () => void;
  onEndCall: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onSwitchAudioDevice: (deviceId: string) => void;
  onSwitchVideoDevice: (deviceId: string) => void;
  onSendReaction: (emoji: string) => void;
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function CallOverlay({
  session,
  selfName,
  selfAvatar,
  peerAvatar,
  localStream,
  remoteStream,
  isMuted,
  isCameraOff,
  audioInputs,
  videoInputs,
  selectedAudioDeviceId,
  selectedVideoDeviceId,
  callReactions,
  isFullscreen,
  expandSignal,
  showPfpWhenVideoOff: controlledShowPfp,
  autoMinimizeOnSwitch: controlledAutoMinimize,
  ringtoneName,
  isRingtoneSilent = false,
  isRingtoneMuted = false,
  isRingtoneBlocked = false,
  onToggleMuteRingtone,
  onUnlockRingtoneAudio,
  onToggleShowPfpWhenVideoOff: controlledToggleShowPfp,
  onToggleAutoMinimizeOnSwitch: controlledToggleAutoMinimize,
  onToggleFullscreen,
  onAccept,
  onDecline,
  onEndCall,
  onToggleMute,
  onToggleCamera,
  onSwitchAudioDevice,
  onSwitchVideoDevice,
  onSendReaction,
}: CallOverlayProps) {
  const [isMinimized, setIsMinimized] = useState(false);
  const [isVideoSwapped, setIsVideoSwapped] = useState(false);
  const [isImmersiveVideoFullscreen, setIsImmersiveVideoFullscreen] = useState(false);
  const [internalAutoMinimize, setInternalAutoMinimize] = useState<boolean>(
    readInitialAutoMinimize
  );
  const [internalShowPfp, setInternalShowPfp] = useState<boolean>(
    readInitialShowPfpWhenCamOff
  );
  const autoMinimizeOnSwitch = controlledAutoMinimize ?? internalAutoMinimize;
  const showPfpWhenVideoOff = controlledShowPfp ?? internalShowPfp;
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isDeviceMenuOpen, setIsDeviceMenuOpen] = useState(false);
  const [isReactionTrayOpen, setIsReactionTrayOpen] = useState(false);
  const [isFullCallEmojiOpen, setIsFullCallEmojiOpen] = useState(false);

  const callDialogRef = useRef<HTMLDivElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const blurMinimizeTimerRef = useRef<number | null>(null);

  const isVideoCall = session.callType === 'video';
  const isVideoFullscreen = isVideoCall && !isMinimized && (isImmersiveVideoFullscreen || isFullscreen);

  const hasRemoteVideoTrack = Boolean(
    remoteStream && remoteStream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const hasLocalVideoTrack = Boolean(
    localStream && localStream.getVideoTracks().some((t) => t.readyState === 'live')
  );

  useEffect(() => {
    setIsMinimized(false);
    setIsVideoSwapped(false);
    setIsImmersiveVideoFullscreen(false);
    setElapsedSeconds(0);
    setIsDeviceMenuOpen(false);
    setIsReactionTrayOpen(false);
    setIsFullCallEmojiOpen(false);
  }, [session.callId]);

  useEffect(() => {
    if (expandSignal > 0) {
      setIsMinimized(false);
      if (isVideoCall && !document.fullscreenElement) {
        setIsImmersiveVideoFullscreen((prev) => !prev);
      }
    }
  }, [expandSignal, isVideoCall]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsImmersiveVideoFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (blurMinimizeTimerRef.current !== null) {
        window.clearTimeout(blurMinimizeTimerRef.current);
      }
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      }
      if (
        callDialogRef.current &&
        document.fullscreenElement === callDialogRef.current
      ) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (!isDeviceMenuOpen && !isReactionTrayOpen && !isFullCallEmojiOpen && !isImmersiveVideoFullscreen) {
      return;
    }
    const handlePointerDown = (ev: PointerEvent) => {
      const target = ev.target as HTMLElement | null;
      if (isDeviceMenuOpen && !target?.closest('[data-call-devices-popover]')) {
        setIsDeviceMenuOpen(false);
      }
      if (
        (isReactionTrayOpen || isFullCallEmojiOpen) &&
        !target?.closest('[data-call-reactions-popover]') &&
        !target?.closest('[data-emoji-picker]')
      ) {
        setIsReactionTrayOpen(false);
        setIsFullCallEmojiOpen(false);
      }
    };
    const handleKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (isFullCallEmojiOpen) {
          setIsFullCallEmojiOpen(false);
        } else if (isDeviceMenuOpen || isReactionTrayOpen) {
          setIsDeviceMenuOpen(false);
          setIsReactionTrayOpen(false);
        } else if (isImmersiveVideoFullscreen) {
          setIsImmersiveVideoFullscreen(false);
        }
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDeviceMenuOpen, isReactionTrayOpen, isFullCallEmojiOpen, isImmersiveVideoFullscreen]);

  useEffect(() => {
    if (session.status !== 'connected' || !session.startedAt) {
      setElapsedSeconds(0);
      return;
    }

    const updateElapsed = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - session.startedAt!) / 1000)));
    };
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [session.status, session.startedAt]);

  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
      remoteAudioRef.current.muted = false;
      if (remoteStream && remoteStream.getAudioTracks().length > 0) {
        remoteAudioRef.current.play().catch(() => {});
      }
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
      if (remoteStream && remoteStream.getVideoTracks().length > 0) {
        remoteVideoRef.current.play().catch(() => {});
      }
    }
  }, [remoteStream, isMinimized, isVideoSwapped, session.callType, session.status]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
      if (localStream && localStream.getVideoTracks().length > 0) {
        localVideoRef.current.play().catch(() => {});
      }
    }
  }, [localStream, isMinimized, isVideoSwapped, session.callType, session.status]);

  const handleToggleAutoMinimize = useCallback(() => {
    if (controlledToggleAutoMinimize) {
      if (autoMinimizeOnSwitch && document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      }
      controlledToggleAutoMinimize();
      return;
    }
    setInternalAutoMinimize((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(VIDEO_AUTO_MINIMIZE_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      if (!next && document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      }
      return next;
    });
  }, [autoMinimizeOnSwitch, controlledToggleAutoMinimize]);

  const handleToggleShowPfpWhenVideoOff = useCallback(() => {
    if (controlledToggleShowPfp) {
      controlledToggleShowPfp();
      return;
    }
    setInternalShowPfp((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SHOW_PFP_WHEN_CAM_OFF_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, [controlledToggleShowPfp]);

  const handleToggleVideoFullscreen = useCallback(async () => {
    const currentlyFullscreen =
      isImmersiveVideoFullscreen || Boolean(document.fullscreenElement);

    if (currentlyFullscreen) {
      setIsImmersiveVideoFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore exit errors
        }
      }
      return;
    }

    setIsMinimized(false);
    setIsImmersiveVideoFullscreen(true);
    const target = callDialogRef.current ?? document.documentElement;
    if (target.requestFullscreen) {
      try {
        await target.requestFullscreen();
      } catch {
        // Fallback immersive edge-to-edge fullscreen remains active inside viewport
      }
    }
  }, [isImmersiveVideoFullscreen]);

  const handleExpandFromMini = useCallback(() => {
    setIsMinimized(false);
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    }
  }, []);

  // Opt-in background mini-window & Picture-in-Picture when switching applications (Video Calls ONLY)
  useEffect(() => {
    const remoteEl = remoteVideoRef.current as PiPVideoElement | null;
    const localEl = localVideoRef.current as PiPVideoElement | null;

    if (!isVideoCall || session.status === 'incoming' || !autoMinimizeOnSwitch) {
      if (remoteEl) remoteEl.autoPictureInPicture = false;
      if (localEl) localEl.autoPictureInPicture = false;
      return;
    }

    const activePiPTarget: PiPVideoElement | null = hasRemoteVideoTrack
      ? remoteEl
      : hasLocalVideoTrack
      ? localEl
      : null;

    if (remoteEl) remoteEl.autoPictureInPicture = activePiPTarget === remoteEl;
    if (localEl) localEl.autoPictureInPicture = activePiPTarget === localEl;

    const triggerBackgroundMini = async () => {
      setIsImmersiveVideoFullscreen(false);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      setIsMinimized(true);

      const videoTarget = hasRemoteVideoTrack
        ? (remoteVideoRef.current as PiPVideoElement | null)
        : hasLocalVideoTrack
        ? (localVideoRef.current as PiPVideoElement | null)
        : null;

      if (
        videoTarget &&
        document.pictureInPictureEnabled &&
        !document.pictureInPictureElement &&
        typeof videoTarget.requestPictureInPicture === 'function' &&
        videoTarget.readyState >= 1
      ) {
        try {
          await videoTarget.requestPictureInPicture();
        } catch {
          // Browser may require gesture or use autoPictureInPicture; corner mini-window stays active
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void triggerBackgroundMini();
      }
    };

    const handleWindowBlur = () => {
      if (session.status !== 'connected') return;
      if (blurMinimizeTimerRef.current !== null) {
        window.clearTimeout(blurMinimizeTimerRef.current);
      }
      blurMinimizeTimerRef.current = window.setTimeout(() => {
        blurMinimizeTimerRef.current = null;
        if (!document.hasFocus()) {
          void triggerBackgroundMini();
        }
      }, 150);
    };

    const handleWindowFocus = () => {
      if (blurMinimizeTimerRef.current !== null) {
        window.clearTimeout(blurMinimizeTimerRef.current);
        blurMinimizeTimerRef.current = null;
      }
    };

    const mediaSession =
      typeof navigator !== 'undefined' && 'mediaSession' in navigator
        ? (navigator.mediaSession as MediaSession & {
            setActionHandler?: (
              action: MediaSessionAction | 'enterpictureinpicture',
              handler: (() => void) | null
            ) => void;
          })
        : null;

    if (mediaSession?.setActionHandler) {
      try {
        mediaSession.setActionHandler('enterpictureinpicture', () => {
          void triggerBackgroundMini();
        });
      } catch {
        // Unsupported MediaSession action in this browser
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      if (blurMinimizeTimerRef.current !== null) {
        window.clearTimeout(blurMinimizeTimerRef.current);
        blurMinimizeTimerRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      if (mediaSession?.setActionHandler) {
        try {
          mediaSession.setActionHandler('enterpictureinpicture', null);
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [autoMinimizeOnSwitch, hasLocalVideoTrack, hasRemoteVideoTrack, isVideoCall, session.status]);

  // Incoming Call Top Notification Banner
  if (session.status === 'incoming') {
    const isVideo = session.callType === 'video';
    return (
      <div
        role="region"
        aria-live="assertive"
        aria-label="Incoming call"
        className="animate-banner-enter shrink-0 border-b border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900/70 dark:bg-emerald-950/50 sm:px-6"
      >
        <div className="mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="animate-pulse flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
              {isVideo ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
            </div>
            <div className="min-w-0 text-sm">
              <p className="text-slate-900 dark:text-slate-100">
                <span className="font-semibold">{session.peerName}</span>{' '}
                <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                  ({session.peerCode})
                </span>{' '}
                is starting a {isVideo ? 'video' : 'voice'} call
              </p>
              {ringtoneName && (
                <p className="mt-0.5 text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                  Ringtone: {ringtoneName}
                  {isRingtoneMuted ? ' · Silenced' : isRingtoneSilent ? ' · Silent mode' : ''}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isRingtoneBlocked && !isRingtoneMuted && !isRingtoneSilent && onUnlockRingtoneAudio && (
              <button
                type="button"
                onClick={onUnlockRingtoneAudio}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100/70 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300 sm:min-h-[36px] whitespace-nowrap"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Play Ring
              </button>
            )}
            {!isRingtoneSilent && onToggleMuteRingtone && (
              <button
                type="button"
                onClick={onToggleMuteRingtone}
                aria-label={isRingtoneMuted ? 'Unmute ringtone' : 'Silence ringtone'}
                title={isRingtoneMuted ? 'Unmute ringtone' : 'Silence ringtone'}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-emerald-900/70 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:min-h-[36px] whitespace-nowrap"
              >
                {isRingtoneMuted ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5 text-slate-500" />
                    <span className="hidden sm:inline">Silenced</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="hidden sm:inline">Silence</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onDecline}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/60 sm:min-h-[36px] whitespace-nowrap"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              Decline
            </button>
            <button
              type="button"
              onClick={onAccept}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 sm:min-h-[36px] whitespace-nowrap"
            >
              {isVideo ? <Video className="h-3.5 w-3.5" /> : <Phone className="h-3.5 w-3.5" />}
              Accept
            </button>
          </div>
        </div>
      </div>
    );
  }

  const statusLabel =
    session.status === 'outgoing'
      ? 'Calling...'
      : session.status === 'connecting'
      ? 'Connecting...'
      : formatDuration(elapsedSeconds);
  const initials = session.peerName.slice(0, 2).toUpperCase();

  const toggleVideoSwap = () => {
    setIsVideoSwapped((prev) => !prev);
  };

  return (
    <>
      <audio ref={remoteAudioRef} autoPlay playsInline className="sr-only pointer-events-none" />

      <div
        ref={callDialogRef}
        role={isMinimized ? 'region' : 'dialog'}
        aria-modal={isMinimized ? undefined : true}
        aria-label={
          isMinimized
            ? 'Active call bar'
            : `${isVideoCall ? 'Video' : 'Voice'} call with ${session.peerName}`
        }
        className={
          isMinimized
            ? 'animate-overlay-enter fixed bottom-5 right-5 z-50 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:w-80'
            : 'animate-overlay-enter fixed inset-0 z-50 flex flex-col overflow-hidden bg-slate-950 text-white'
        }
      >
        {/* Ambient radial glow in non-fullscreen mode */}
        {!isMinimized && !isVideoFullscreen && (
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(37,99,235,0.2),transparent_60%)]"
            aria-hidden="true"
          />
        )}

        {/* Top Call HUD */}
        {!isMinimized && (
          <header
            className={
              isVideoFullscreen
                ? 'absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-5 pb-6 pt-4 sm:px-8'
                : 'relative z-10 flex shrink-0 items-center justify-between gap-4 px-5 py-4 sm:px-8'
            }
          >
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-xs font-semibold tracking-wide text-white backdrop-blur-md">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <h2 className="truncate text-base font-semibold tracking-tight text-white">
                    {session.peerName}
                  </h2>
                  <span className="font-mono text-xs text-slate-400">{session.peerCode}</span>
                </div>
                <p className="mt-0.5 flex items-center gap-2 font-mono text-xs text-slate-300 tabular-nums">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      session.status === 'connected'
                        ? 'bg-emerald-400'
                        : 'animate-pulse bg-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {isVideoCall ? 'Video Call' : 'Voice Call'} ·{' '}
                    {session.status === 'connected' ? `Call time ${statusLabel}` : statusLabel}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {session.status === 'outgoing' && !isRingtoneSilent && onToggleMuteRingtone && (
                <button
                  type="button"
                  onClick={onToggleMuteRingtone}
                  aria-label={isRingtoneMuted ? 'Unmute ringback tone' : 'Mute ringback tone'}
                  title={isRingtoneMuted ? 'Unmute ringback' : 'Mute ringback'}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-2.5 py-2 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-white/20 sm:min-h-[36px] sm:min-w-0 sm:px-3 whitespace-nowrap"
                >
                  {isRingtoneMuted ? (
                    <VolumeX className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-slate-300" />
                  ) : (
                    <Volume2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  )}
                  <span className="hidden md:inline">
                    {isRingtoneMuted ? 'Ringback Off' : 'Ringback On'}
                  </span>
                </button>
              )}
              {isVideoCall && (
                <>
                  <button
                    type="button"
                    onClick={handleToggleShowPfpWhenVideoOff}
                    aria-pressed={showPfpWhenVideoOff}
                    aria-label={
                      showPfpWhenVideoOff
                        ? 'Hide profile picture when camera is off'
                        : 'Show profile picture when camera is off'
                    }
                    title="Show your profile picture when your video is off"
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors sm:min-h-[36px] sm:min-w-0 sm:px-3 whitespace-nowrap ${
                      showPfpWhenVideoOff
                        ? 'border-blue-400/70 bg-blue-500/25 text-white hover:bg-blue-500/35'
                        : 'border-white/15 bg-white/10 text-slate-200 backdrop-blur-md hover:bg-white/20'
                    }`}
                  >
                    <UserRound className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                    <span className="hidden md:inline">
                      PFP Off Cam · {showPfpWhenVideoOff ? 'On' : 'Off'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleAutoMinimize}
                    aria-pressed={autoMinimizeOnSwitch}
                    aria-label={
                      autoMinimizeOnSwitch
                        ? 'Disable auto-minimize when switching apps'
                        : 'Minimize video automatically when switching apps'
                    }
                    title="Minimize video to a small corner window when switching to another application"
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors sm:min-h-[36px] sm:min-w-0 sm:px-3 whitespace-nowrap ${
                      autoMinimizeOnSwitch
                        ? 'border-blue-400/70 bg-blue-500/25 text-white hover:bg-blue-500/35'
                        : 'border-white/15 bg-white/10 text-slate-200 backdrop-blur-md hover:bg-white/20'
                    }`}
                  >
                    <PictureInPicture2 className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                    <span className="hidden md:inline">
                      Mini on Switch{autoMinimizeOnSwitch ? ' · On' : ''}
                    </span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={isVideoCall ? () => void handleToggleVideoFullscreen() : onToggleFullscreen}
                aria-label={
                  (isVideoCall ? isVideoFullscreen : isFullscreen)
                    ? 'Exit fullscreen (F11)'
                    : 'Enter fullscreen (F11)'
                }
                title={
                  (isVideoCall ? isVideoFullscreen : isFullscreen)
                    ? 'Exit fullscreen (F11)'
                    : 'Enter fullscreen (F11)'
                }
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-2.5 py-2 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-white/20 sm:min-h-[36px] sm:min-w-0 sm:px-3 whitespace-nowrap"
              >
                {(isVideoCall ? isVideoFullscreen : isFullscreen) ? (
                  <Shrink className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                ) : (
                  <Expand className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {(isVideoCall ? isVideoFullscreen : isFullscreen)
                    ? 'Exit Fullscreen'
                    : 'Fullscreen'}
                </span>
                <kbd className="hidden rounded border border-white/20 bg-black/30 px-1 py-0.5 font-mono text-[10px] text-slate-300 md:inline">
                  F11
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsImmersiveVideoFullscreen(false);
                  if (document.fullscreenElement) {
                    document.exitFullscreen().catch(() => {});
                  }
                  setIsMinimized(true);
                }}
                aria-label="Minimize call"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-2.5 py-2 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-white/20 sm:min-h-[36px] sm:min-w-0 sm:px-3.5 whitespace-nowrap"
                title="Minimize call to a small window"
              >
                <Minimize2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                <span className="hidden sm:inline">Minimize</span>
              </button>
            </div>
          </header>
        )}

        {/* Main Stage (video stage stays mounted across minimize/swap so streams & PiP stay active) */}
        <main
          className={
            isMinimized
              ? isVideoCall
                ? 'relative aspect-video w-full overflow-hidden bg-slate-950'
                : 'hidden'
              : isVideoFullscreen
              ? 'relative z-10 flex min-h-0 flex-1 items-stretch justify-center overflow-hidden p-0'
              : 'relative z-10 flex min-h-0 flex-1 items-center justify-center px-4 pb-2 pt-1 sm:px-8'
          }
        >
          {isVideoCall ? (
            <div
              className={
                isMinimized || isVideoFullscreen
                  ? 'relative h-full w-full overflow-hidden bg-slate-950'
                  : 'relative h-full w-full max-w-6xl overflow-hidden rounded-3xl border border-white/10 bg-slate-900 shadow-2xl'
              }
            >
              {/* Remote Person's Video Tile */}
              <div
                role="button"
                tabIndex={0}
                data-no-press-scale={!isVideoSwapped ? 'true' : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleVideoSwap();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleVideoSwap();
                  }
                }}
                aria-label={
                  isVideoSwapped
                    ? `Switch ${session.peerName}'s video back to main view`
                    : `Replace ${session.peerName}'s video with your video`
                }
                title={
                  isVideoSwapped
                    ? `Click to bring ${session.peerName}'s video back to main view`
                    : 'Click to replace with your video'
                }
                className={
                  isVideoSwapped
                    ? isMinimized
                      ? 'group absolute bottom-2 right-2 z-20 aspect-video w-20 cursor-pointer overflow-hidden rounded-lg border border-white/25 bg-slate-950 shadow-xl hover:border-blue-400/80 focus-visible:outline-2 focus-visible:outline-blue-400'
                      : `group absolute right-4 z-20 aspect-video w-36 cursor-pointer overflow-hidden rounded-2xl border border-white/25 bg-slate-950 shadow-2xl transition-transform hover:scale-[1.02] hover:border-blue-400/80 focus-visible:outline-2 focus-visible:outline-blue-400 sm:right-5 sm:w-52 ${
                          isVideoFullscreen ? 'bottom-24 sm:bottom-24' : 'bottom-4 sm:bottom-5'
                        }`
                    : 'group absolute inset-0 z-0 cursor-pointer overflow-hidden bg-slate-950 focus-visible:outline-2 focus-visible:outline-blue-400'
                }
              >
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />

                {!hasRemoteVideoTrack && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/85 px-3 text-center">
                    <div className="relative flex items-center justify-center">
                      {!isVideoSwapped && !isMinimized && session.status !== 'connected' && (
                        <span
                          className="animate-ping absolute -inset-3 rounded-3xl border border-blue-500/35"
                          aria-hidden="true"
                        />
                      )}
                      {peerAvatar ? (
                        <UserAvatar
                          name={session.peerName}
                          avatar={peerAvatar}
                          size={isVideoSwapped || isMinimized ? 'sm' : 'xl'}
                          className="border border-white/15"
                        />
                      ) : (
                        <div
                          className={`relative flex items-center justify-center border border-white/15 bg-white/5 font-bold text-white ${
                            isVideoSwapped || isMinimized
                              ? 'h-9 w-9 rounded-xl text-xs'
                              : 'h-24 w-24 rounded-3xl text-2xl'
                          }`}
                        >
                          {initials}
                        </div>
                      )}
                    </div>
                    {!isVideoSwapped && !isMinimized && (
                      <>
                        <p className="mt-5 text-lg font-semibold text-white">{session.peerName}</p>
                        <p className="mt-1.5 font-mono text-xs text-slate-400 tabular-nums">
                          {session.status === 'connected'
                            ? 'Peer camera is off or audio-only'
                            : statusLabel}
                        </p>
                      </>
                    )}
                  </div>
                )}

                {(!isMinimized || isVideoSwapped) && (
                  <span
                    className={`pointer-events-none absolute font-medium text-white/85 drop-shadow ${
                      isVideoSwapped
                        ? 'bottom-1.5 left-2 text-[10px]'
                        : isVideoFullscreen
                        ? 'bottom-24 left-6 text-xs'
                        : 'bottom-4 left-4 text-xs'
                    }`}
                  >
                    {session.peerName}
                  </span>
                )}
              </div>

              {/* Local Self Video Tile */}
              <div
                role="button"
                tabIndex={0}
                data-no-press-scale={isVideoSwapped ? 'true' : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleVideoSwap();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleVideoSwap();
                  }
                }}
                aria-label={
                  isVideoSwapped
                    ? `Click to switch back to ${session.peerName}'s video`
                    : 'Click to view your video in the main frame'
                }
                title={
                  isVideoSwapped
                    ? `Click to switch back to ${session.peerName}'s video`
                    : 'Click to expand your video to main view'
                }
                className={
                  isVideoSwapped
                    ? 'group absolute inset-0 z-0 cursor-pointer overflow-hidden bg-slate-950 focus-visible:outline-2 focus-visible:outline-blue-400'
                    : isMinimized
                    ? 'group absolute bottom-2 right-2 z-20 aspect-video w-20 cursor-pointer overflow-hidden rounded-lg border border-white/25 bg-slate-950 shadow-xl hover:border-blue-400/80 focus-visible:outline-2 focus-visible:outline-blue-400'
                    : `group absolute right-4 z-20 aspect-video w-36 cursor-pointer overflow-hidden rounded-2xl border border-white/25 bg-slate-950 shadow-2xl transition-transform hover:scale-[1.02] hover:border-blue-400/80 focus-visible:outline-2 focus-visible:outline-blue-400 sm:right-5 sm:w-52 ${
                        isVideoFullscreen ? 'bottom-24 sm:bottom-24' : 'bottom-4 sm:bottom-5'
                      }`
                }
              >
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`h-full w-full -scale-x-100 object-cover ${
                    isCameraOff || !hasLocalVideoTrack ? 'opacity-0' : 'opacity-100'
                  }`}
                />
                {(isCameraOff || !hasLocalVideoTrack) && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-900 px-2 text-center text-slate-400">
                    {showPfpWhenVideoOff ? (
                      <>
                        <UserAvatar
                          name={selfName}
                          avatar={selfAvatar}
                          size={isVideoSwapped && !isMinimized ? 'xl' : isMinimized ? 'xs' : 'md'}
                          className="border border-white/20 shadow-lg"
                        />
                        {(!isMinimized || isVideoSwapped) && (
                          <span
                            className={
                              isVideoSwapped
                                ? 'mt-2 text-sm font-medium text-slate-300'
                                : 'mt-1 text-[10px] font-medium text-slate-300 sm:text-[11px]'
                            }
                          >
                            Camera off
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <VideoOff className={isVideoSwapped ? 'h-8 w-8' : 'h-4 w-4'} />
                        {(!isMinimized || isVideoSwapped) && (
                          <span
                            className={
                              isVideoSwapped ? 'text-sm font-medium' : 'text-[11px] font-medium'
                            }
                          >
                            Camera off
                          </span>
                        )}
                      </>
                    )}
                  </div>
                )}
                {(!isMinimized || !isVideoSwapped) && (
                  <span
                    className={`pointer-events-none absolute max-w-[calc(100%-1rem)] truncate rounded-md bg-slate-950/65 px-1.5 py-0.5 font-medium text-white/90 tabular-nums drop-shadow ${
                      isVideoSwapped
                        ? isVideoFullscreen
                          ? 'bottom-24 left-6 text-xs'
                          : 'bottom-4 left-4 text-xs'
                        : 'bottom-1.5 left-2 text-[10px] sm:bottom-2 sm:left-2.5 sm:text-[11px]'
                    }`}
                  >
                    {!isMinimized && session.status === 'connected' && isMuted
                      ? 'You · Muted'
                      : 'You'}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center px-6 text-center">
              <div className="relative flex items-center justify-center">
                {session.status === 'outgoing' && (
                  <span
                    className="animate-ping absolute -inset-5 rounded-full border border-emerald-400/35"
                    aria-hidden="true"
                  />
                )}
                {session.status === 'connected' && (
                  <span
                    className="absolute -inset-4 rounded-full border border-emerald-400/25 bg-emerald-500/5"
                    aria-hidden="true"
                  />
                )}
                {peerAvatar ? (
                  <UserAvatar
                    name={session.peerName}
                    avatar={peerAvatar}
                    size="xl"
                    className="!h-32 !w-32 !rounded-full border border-white/15 shadow-2xl"
                  />
                ) : (
                  <div className="relative flex h-32 w-32 items-center justify-center rounded-full border border-white/15 bg-white/10 text-3xl font-bold tracking-tight text-white shadow-2xl backdrop-blur-md">
                    {initials}
                  </div>
                )}
              </div>

              <h3 className="mt-7 text-2xl font-bold tracking-tight text-white">
                {session.peerName}
              </h3>
              <p className="mt-1 font-mono text-xs tracking-wider text-slate-400">
                {session.peerCode}
              </p>
              <p className="mt-4 font-mono text-base font-medium text-emerald-400 tabular-nums">
                {statusLabel}
              </p>
              {session.status === 'connected' && (
                <p className="mt-1.5 text-xs text-slate-400">
                  Recording call time{isMuted ? ' · Mic muted' : ''}
                </p>
              )}
            </div>
          )}

          {/* Live In-Call Reactions Overlay */}
          {!isMinimized && callReactions.length > 0 && (
            <div
              aria-live="polite"
              className="pointer-events-none absolute inset-0 z-25 overflow-hidden"
            >
              {callReactions.map((reaction) => (
                <div
                  key={reaction.id}
                  style={{ left: `${18 + reaction.lane * 15}%` }}
                  className={`animate-call-reaction-rise absolute will-change-transform ${
                    isVideoCall ? 'bottom-24' : 'bottom-10'
                  }`}
                >
                  <div className="animate-call-reaction-fade flex flex-col items-center gap-1 will-change-[transform,opacity]">
                    <span className="text-4xl leading-none select-none">{reaction.emoji}</span>
                    <span className="rounded-lg bg-slate-950/85 px-2 py-0.5 text-[11px] font-medium text-white shadow-md">
                      {reaction.senderName}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>

        {/* Minimized Call Bar OR Bottom Controls Dock */}
        {isMinimized ? (
          <div className="flex items-center justify-between gap-3 px-3.5 py-3">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {session.peerName}
              </p>
              <p className="truncate font-mono text-[11px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                {isVideoCall ? 'Video' : 'Voice'} · {statusLabel}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-colors sm:h-8 sm:w-8 ${
                  isMuted
                    ? 'border-red-300 bg-red-50 text-red-600 dark:border-red-800 dark:bg-red-950/60 dark:text-red-400'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {isMuted ? <MicOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" /> : <Mic className="h-4 w-4 sm:h-3.5 sm:w-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleExpandFromMini}
                aria-label="Expand call view"
                title="Expand call view"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:h-8 sm:w-8"
              >
                <Maximize2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
              <button
                type="button"
                onClick={onEndCall}
                aria-label="End call"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-red-600 text-white transition-colors hover:bg-red-700 sm:h-8 sm:w-8"
              >
                <PhoneOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <footer
            className={
              isVideoFullscreen
                ? 'pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-5 pt-10 sm:px-4 sm:pb-6'
                : 'relative z-20 flex shrink-0 justify-center px-3 pb-5 pt-3 sm:px-4 sm:pb-6'
            }
          >
            <div className="pointer-events-auto relative flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/15 bg-slate-900/80 px-3 py-2.5 shadow-2xl backdrop-blur-xl sm:gap-3 sm:px-4 sm:py-3">
              {/* Mic Mute / Unmute */}
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-4 ${
                  isMuted
                    ? 'border-red-500/60 bg-red-500/20 text-red-200 hover:bg-red-500/30'
                    : 'border-white/10 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{isMuted ? 'Unmute' : 'Mute'}</span>
              </button>

              {/* Camera Off / On */}
              {isVideoCall && (
                <button
                  type="button"
                  onClick={onToggleCamera}
                  aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-4 ${
                    isCameraOff
                      ? 'border-red-500/60 bg-red-500/20 text-red-200 hover:bg-red-500/30'
                      : 'border-white/10 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {isCameraOff ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                  <span>{isCameraOff ? 'Camera On' : 'Camera Off'}</span>
                </button>
              )}

              {/* Switch Microphone & Webcam Popover */}
              <div className="relative" data-call-devices-popover>
                <button
                  type="button"
                  onClick={() => {
                    setIsDeviceMenuOpen((prev) => !prev);
                    setIsReactionTrayOpen(false);
                  }}
                  aria-expanded={isDeviceMenuOpen}
                  aria-haspopup="dialog"
                  aria-label="Switch microphone or webcam"
                  className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-4 ${
                    isDeviceMenuOpen
                      ? 'border-blue-400/60 bg-blue-500/25 text-white'
                      : 'border-white/10 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  <span>Devices</span>
                </button>

                {isDeviceMenuOpen && (
                  <div className="fixed bottom-24 left-1/2 z-30 w-72 max-w-[calc(100vw-2rem)] -translate-x-1/2 sm:absolute sm:bottom-14 sm:left-1/2">
                    <div
                      role="dialog"
                      aria-label="Audio and video input devices"
                      className="animate-popover-enter rounded-2xl border border-white/15 bg-slate-900/95 p-3.5 text-left shadow-2xl backdrop-blur-xl"
                    >
                    <div className="space-y-3">
                      <div>
                        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <Mic className="h-3 w-3" />
                          Microphone
                        </p>
                        {audioInputs.length === 0 ? (
                          <p className="px-2 py-1.5 text-xs text-slate-400">
                            No microphones detected
                          </p>
                        ) : (
                          <div className="max-h-32 space-y-1 overflow-y-auto">
                            {audioInputs.map((device, idx) => {
                              const active = device.deviceId === selectedAudioDeviceId;
                              return (
                                <button
                                  key={device.deviceId || `mic-${idx}`}
                                  type="button"
                                  onClick={() => {
                                    onSwitchAudioDevice(device.deviceId);
                                    setIsDeviceMenuOpen(false);
                                  }}
                                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                                    active
                                      ? 'bg-blue-600/30 font-semibold text-white'
                                      : 'text-slate-200 hover:bg-white/10'
                                  }`}
                                >
                                  <span className="truncate">
                                    {device.label || `Microphone ${idx + 1}`}
                                  </span>
                                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-blue-400" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {isVideoCall && (
                        <div className="border-t border-white/10 pt-2.5">
                          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            <Video className="h-3 w-3" />
                            Webcam
                          </p>
                          {videoInputs.length === 0 ? (
                            <p className="px-2 py-1.5 text-xs text-slate-400">
                              No webcams detected
                            </p>
                          ) : (
                            <div className="max-h-32 space-y-1 overflow-y-auto">
                              {videoInputs.map((device, idx) => {
                                const active = device.deviceId === selectedVideoDeviceId;
                                return (
                                  <button
                                    key={device.deviceId || `cam-${idx}`}
                                    type="button"
                                    onClick={() => {
                                      onSwitchVideoDevice(device.deviceId);
                                      setIsDeviceMenuOpen(false);
                                    }}
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                                      active
                                        ? 'bg-blue-600/30 font-semibold text-white'
                                        : 'text-slate-200 hover:bg-white/10'
                                    }`}
                                  >
                                    <span className="truncate">
                                      {device.label || `Camera ${idx + 1}`}
                                    </span>
                                    {active && (
                                      <Check className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                            <span className="text-xs text-slate-200">
                              Show PFP when camera off
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={showPfpWhenVideoOff}
                              aria-label="Show profile picture when camera is off"
                              onClick={handleToggleShowPfpWhenVideoOff}
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                                showPfpWhenVideoOff ? 'bg-blue-600' : 'bg-slate-700'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                  showPfpWhenVideoOff ? 'translate-x-5' : 'translate-x-0.5'
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Call Reactions Popover */}
              <div className="relative" data-call-reactions-popover>
                <button
                  type="button"
                  onClick={() => {
                    if (isFullCallEmojiOpen) {
                      setIsFullCallEmojiOpen(false);
                      setIsReactionTrayOpen(false);
                    } else {
                      setIsReactionTrayOpen((prev) => !prev);
                    }
                    setIsDeviceMenuOpen(false);
                  }}
                  aria-expanded={isReactionTrayOpen || isFullCallEmojiOpen}
                  aria-haspopup="menu"
                  aria-label="Send reaction in call"
                  className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-4 ${
                    isReactionTrayOpen || isFullCallEmojiOpen
                      ? 'border-blue-400/60 bg-blue-500/25 text-white'
                      : 'border-white/10 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <SmilePlus className="h-4 w-4" />
                  <span>React</span>
                </button>

                {isReactionTrayOpen && !isFullCallEmojiOpen && (
                  <div className="fixed bottom-24 left-1/2 z-30 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 sm:absolute sm:bottom-14 sm:left-1/2">
                    <div
                      role="menu"
                      aria-label="Choose a call reaction"
                      className="animate-popover-enter flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-white/15 bg-slate-900/95 p-2 shadow-2xl backdrop-blur-xl sm:flex-nowrap"
                    >
                    {CALL_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        role="menuitem"
                        onClick={() => onSendReaction(emoji)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl text-lg transition-transform hover:scale-115 hover:bg-white/15 sm:h-9 sm:w-9"
                      >
                        {emoji}
                      </button>
                    ))}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsReactionTrayOpen(false);
                        setIsFullCallEmojiOpen(true);
                      }}
                      title="Browse all emojis"
                      aria-label="Browse all emojis"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-200 transition-colors hover:bg-white/15 hover:text-white sm:h-9 sm:w-9"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                    </div>
                  </div>
                )}

                <EmojiPicker
                  isOpen={isFullCallEmojiOpen}
                  variant="call"
                  title="Send Call Reaction"
                  onClose={() => setIsFullCallEmojiOpen(false)}
                  onSelectEmoji={(item) => {
                    onSendReaction(item.character);
                    setIsFullCallEmojiOpen(false);
                  }}
                />
              </div>

              {/* End Call */}
              <button
                type="button"
                onClick={onEndCall}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-red-500 whitespace-nowrap sm:px-5"
              >
                <PhoneOff className="h-4 w-4" />
                <span>End Call</span>
              </button>
            </div>
          </footer>
        )}
      </div>
    </>
  );
}
