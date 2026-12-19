import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Check,
  Crop,
  Expand,
  Eye,
  EyeOff,
  Gauge,
  Globe,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorOff,
  MonitorUp,
  Pause,
  Phone,
  PhoneOff,
  PictureInPicture2,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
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
import {
  SCREEN_SHARE_PRESETS,
  SCREEN_SHARE_SOURCES,
  SCREEN_SURFACE_LABELS,
  type ScreenShareControls,
  type ScreenShareQuality,
  type ScreenShareSource,
} from '../hooks/useCallManager';
import { ScreenAreaPicker } from './ScreenAreaPicker';
import { EmojiPicker } from './EmojiPicker';
import { UserAvatar } from './UserAvatar';
import { unlockCallAudioPlayback } from '../lib/callAudio';
import { AnimatedEmoji } from '../lib/emojiAnim';

const CALL_REACTIONS = ['👍', '❤️', '😂', '👏', '🎉', '🔥', '😮', '🙌'];
const VIDEO_AUTO_MINIMIZE_STORAGE_KEY = 'chatterlite_video_auto_minimize_v1';
const VOICE_BAR_PERSIST_ON_SWITCH_STORAGE_KEY = 'chatterlite_voice_bar_persist_switch_v1';
const SHOW_PFP_WHEN_CAM_OFF_STORAGE_KEY = 'chatterlite_call_pfp_cam_off_v1';

interface PiPVideoElement extends HTMLVideoElement {
  autoPictureInPicture?: boolean;
}

interface DocumentPiPAPI {
  requestWindow: (options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
  }) => Promise<Window>;
  window?: Window | null;
}

interface PiPRenderedRefs {
  win: Window;
  timerEl: HTMLElement;
  muteBtnEl: HTMLButtonElement;
  meterFillEl: HTMLElement;
  dotEl: HTMLElement;
}

function readInitialAutoMinimize(): boolean {
  try {
    return localStorage.getItem(VIDEO_AUTO_MINIMIZE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readInitialKeepVoiceBar(): boolean {
  try {
    return localStorage.getItem(VOICE_BAR_PERSIST_ON_SWITCH_STORAGE_KEY) !== 'false';
  } catch {
    return true;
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
  keepVoiceBarOnSwitch?: boolean;
  ringtoneName?: string;
  isRingtoneSilent?: boolean;
  isRingtoneMuted?: boolean;
  isRingtoneBlocked?: boolean;
  onToggleMuteRingtone?: () => void;
  onUnlockRingtoneAudio?: () => void;
  onToggleShowPfpWhenVideoOff?: () => void;
  onToggleAutoMinimizeOnSwitch?: () => void;
  onToggleKeepVoiceBarOnSwitch?: () => void;
  onToggleFullscreen: () => void;
  onAccept: () => void;
  onDecline: () => void;
  onEndCall: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onSwitchAudioDevice: (deviceId: string) => void;
  onSwitchVideoDevice: (deviceId: string) => void;
  onSendReaction: (emoji: string) => void;
  screenShare: ScreenShareControls;
}

type ScreenPreviewSize = 'sm' | 'md' | 'lg';

const SCREEN_PREVIEW_SIZES: Record<ScreenPreviewSize, { label: string; className: string }> = {
  sm: { label: 'Small', className: 'w-40 sm:w-44' },
  md: { label: 'Medium', className: 'w-56 sm:w-64' },
  lg: { label: 'Large', className: 'w-[min(24rem,calc(100%-2rem))]' },
};
const SCREEN_SOURCE_ICONS: Record<ScreenShareSource, typeof Monitor> = {
  screen: Monitor,
  window: AppWindow,
  tab: Globe,
  custom: Crop,
};
const SCREEN_SOURCE_ORDER: ScreenShareSource[] = ['screen', 'window', 'tab', 'custom'];
const SCREEN_PREVIEW_SIZE_ORDER: ScreenPreviewSize[] = ['sm', 'md', 'lg'];

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

interface RemoteAudioTrackElementProps {
  track: MediaStreamTrack;
  retryToken: number;
  onBlockedChange: (trackId: string, blocked: boolean) => void;
}

function RemoteAudioTrackElement({
  track,
  retryToken,
  onBlockedChange,
}: RemoteAudioTrackElementProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onBlockedChangeRef = useRef(onBlockedChange);
  onBlockedChangeRef.current = onBlockedChange;

  const attemptPlay = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = false;
    el.volume = 1;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === 'function') {
      void playPromise
        .then(() => {
          onBlockedChangeRef.current(track.id, false);
        })
        .catch((err: unknown) => {
          const name = err instanceof DOMException ? err.name : '';
          if (name === 'AbortError') return;
          onBlockedChangeRef.current(track.id, true);
        });
    }
  }, [track.id]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const audioOnlyStream = new MediaStream([track]);
    el.srcObject = audioOnlyStream;
    el.muted = false;
    el.volume = 1;
    attemptPlay();

    const handleUnmute = () => {
      if (el.paused) {
        attemptPlay();
      }
    };
    const handlePlaying = () => {
      onBlockedChangeRef.current(track.id, false);
    };
    const handleEnded = () => {
      onBlockedChangeRef.current(track.id, false);
    };

    track.addEventListener('unmute', handleUnmute);
    track.addEventListener('ended', handleEnded);
    el.addEventListener('playing', handlePlaying);

    return () => {
      track.removeEventListener('unmute', handleUnmute);
      track.removeEventListener('ended', handleEnded);
      el.removeEventListener('playing', handlePlaying);
      el.pause();
      el.srcObject = null;
      onBlockedChangeRef.current(track.id, false);
    };
  }, [attemptPlay, track]);

  useEffect(() => {
    if (retryToken === 0) return;
    const el = audioRef.current;
    if (el && el.paused) {
      attemptPlay();
    }
  }, [attemptPlay, retryToken]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      aria-hidden="true"
      className="pointer-events-none fixed -left-[9999px] top-0 h-0 w-0 opacity-0"
    />
  );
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
  keepVoiceBarOnSwitch: controlledKeepVoiceBar,
  ringtoneName,
  isRingtoneSilent = false,
  isRingtoneMuted = false,
  isRingtoneBlocked = false,
  onToggleMuteRingtone,
  onUnlockRingtoneAudio,
  onToggleShowPfpWhenVideoOff: controlledToggleShowPfp,
  onToggleAutoMinimizeOnSwitch: controlledToggleAutoMinimize,
  onToggleKeepVoiceBarOnSwitch: controlledToggleKeepVoiceBar,
  onToggleFullscreen,
  onAccept,
  onDecline,
  onEndCall,
  onToggleMute,
  onToggleCamera,
  onSwitchAudioDevice,
  onSwitchVideoDevice,
  onSendReaction,
  screenShare,
}: CallOverlayProps) {
  const [isMinimized, setIsMinimized] = useState(false);
  const [isVideoSwapped, setIsVideoSwapped] = useState(false);
  const [isImmersiveVideoFullscreen, setIsImmersiveVideoFullscreen] = useState(false);
  const [internalAutoMinimize, setInternalAutoMinimize] = useState<boolean>(
    readInitialAutoMinimize
  );
  const [internalKeepVoiceBar, setInternalKeepVoiceBar] = useState<boolean>(
    readInitialKeepVoiceBar
  );
  const [internalShowPfp, setInternalShowPfp] = useState<boolean>(
    readInitialShowPfpWhenCamOff
  );
  const autoMinimizeOnSwitch = controlledAutoMinimize ?? internalAutoMinimize;
  const keepVoiceBarOnSwitch = controlledKeepVoiceBar ?? internalKeepVoiceBar;
  const showPfpWhenVideoOff = controlledShowPfp ?? internalShowPfp;
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isDeviceMenuOpen, setIsDeviceMenuOpen] = useState(false);
  const [isReactionTrayOpen, setIsReactionTrayOpen] = useState(false);
  const [isFullCallEmojiOpen, setIsFullCallEmojiOpen] = useState(false);
  const [isFloatingVoiceBarOpen, setIsFloatingVoiceBarOpen] = useState(false);
  const [isScreenPreviewHidden, setIsScreenPreviewHidden] = useState(false);
  const [screenPreviewSize, setScreenPreviewSize] = useState<ScreenPreviewSize>('md');
  const [isScreenQualityOpen, setIsScreenQualityOpen] = useState(false);
  const [isShareSetupOpen, setIsShareSetupOpen] = useState(false);
  const [isRemoteAudioBlocked, setIsRemoteAudioBlocked] = useState(false);
  const [audioRetryToken, setAudioRetryToken] = useState(0);

  const callDialogRef = useRef<HTMLDivElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenPreviewRef = useRef<HTMLVideoElement | null>(null);
  const blockedAudioTracksRef = useRef<Set<string>>(new Set());
  const assignedRemoteVideoKeyRef = useRef<string | null>(null);
  const assignedLocalVideoKeyRef = useRef<string | null>(null);
  const screenPickerOpenRef = useRef(false);
  const voicePiPVideoRef = useRef<HTMLVideoElement | null>(null);
  const voicePiPCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const voiceStageGlowRef = useRef<HTMLDivElement | null>(null);
  const voiceAmbientHaloRef = useRef<HTMLSpanElement | null>(null);
  const voiceMidHaloRef = useRef<HTMLSpanElement | null>(null);
  const voiceRimHaloRef = useRef<HTMLSpanElement | null>(null);
  const miniVoiceMeterRef = useRef<HTMLSpanElement | null>(null);
  const remoteLevelRef = useRef(0);
  const sampleRemoteVolumeRef = useRef<() => number>(() => 0);
  const pipRenderedRef = useRef<PiPRenderedRefs | null>(null);
  const autoPoppedVoicePiPRef = useRef(false);
  const blurMinimizeTimerRef = useRef<number | null>(null);
  const onToggleMuteRef = useRef(onToggleMute);
  const onEndCallRef = useRef(onEndCall);
  const elapsedSecondsRef = useRef(elapsedSeconds);
  const isMutedRef = useRef(isMuted);
  const sessionRef = useRef(session);

  onToggleMuteRef.current = onToggleMute;
  onEndCallRef.current = onEndCall;
  screenPickerOpenRef.current = screenShare.isStarting;
  elapsedSecondsRef.current = elapsedSeconds;
  isMutedRef.current = isMuted;
  sessionRef.current = session;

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
    blockedAudioTracksRef.current.clear();
    assignedRemoteVideoKeyRef.current = null;
    assignedLocalVideoKeyRef.current = null;
    setIsRemoteAudioBlocked(false);
    setAudioRetryToken(0);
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
      if (pipRenderedRef.current) {
        try {
          pipRenderedRef.current.win.close();
        } catch {
          // Ignore PiP close errors
        }
        pipRenderedRef.current = null;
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
    if (
      !isDeviceMenuOpen &&
      !isReactionTrayOpen &&
      !isFullCallEmojiOpen &&
      !isShareSetupOpen &&
      !isImmersiveVideoFullscreen
    ) {
      return;
    }
    const handlePointerDown = (ev: PointerEvent) => {
      const target = ev.target as HTMLElement | null;
      if (isDeviceMenuOpen && !target?.closest('[data-call-devices-popover]')) {
        setIsDeviceMenuOpen(false);
      }
      if (
        isShareSetupOpen &&
        !target?.closest('[data-call-share-popover]') &&
        !target?.closest('[data-share-setup-trigger]')
      ) {
        setIsShareSetupOpen(false);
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
        } else if (isDeviceMenuOpen || isReactionTrayOpen || isShareSetupOpen) {
          setIsDeviceMenuOpen(false);
          setIsReactionTrayOpen(false);
          setIsShareSetupOpen(false);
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
  }, [isDeviceMenuOpen, isReactionTrayOpen, isFullCallEmojiOpen, isShareSetupOpen, isImmersiveVideoFullscreen]);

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

  const handleRemoteAudioBlockedChange = useCallback((trackId: string, blocked: boolean) => {
    if (blocked) {
      blockedAudioTracksRef.current.add(trackId);
    } else {
      blockedAudioTracksRef.current.delete(trackId);
    }
    setIsRemoteAudioBlocked(blockedAudioTracksRef.current.size > 0);
  }, []);

  const handleUnlockRemoteAudio = useCallback(() => {
    unlockCallAudioPlayback();
    setAudioRetryToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!isRemoteAudioBlocked) return;
    const retryPlayback = () => {
      handleUnlockRemoteAudio();
    };
    window.addEventListener('pointerdown', retryPlayback);
    window.addEventListener('keydown', retryPlayback);
    return () => {
      window.removeEventListener('pointerdown', retryPlayback);
      window.removeEventListener('keydown', retryPlayback);
    };
  }, [handleUnlockRemoteAudio, isRemoteAudioBlocked]);

  const liveRemoteAudioTracks = remoteStream
    ? remoteStream.getAudioTracks().filter((track) => track.readyState !== 'ended')
    : [];
  const audioTracksToRender = isVideoCall
    ? liveRemoteAudioTracks.slice(1)
    : liveRemoteAudioTracks;
  const liveRemoteMediaKey = remoteStream
    ? [
        ...remoteStream
          .getVideoTracks()
          .filter((track) => track.readyState !== 'ended')
          .map((track) => track.id),
        ...(isVideoCall
          ? remoteStream
              .getAudioTracks()
              .filter((track) => track.readyState !== 'ended')
              .slice(0, 1)
              .map((track) => track.id)
          : []),
      ].join(',')
    : '';
  const liveLocalVideoKey = localStream
    ? localStream
        .getVideoTracks()
        .filter((track) => track.readyState !== 'ended')
        .map((track) => track.id)
        .join(',')
    : '';
  const isIncomingSession = session.status === 'incoming';

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el || isIncomingSession || !isVideoCall) {
      assignedRemoteVideoKeyRef.current = null;
      handleRemoteAudioBlockedChange('remote-video-primary', false);
      return;
    }
    const videoTracks = remoteStream
      ? remoteStream.getVideoTracks().filter((track) => track.readyState !== 'ended')
      : [];
    const primaryAudioTrack = remoteStream
      ? remoteStream.getAudioTracks().filter((track) => track.readyState !== 'ended')[0] ?? null
      : null;
    const mediaTracks = primaryAudioTrack
      ? [...videoTracks, primaryAudioTrack]
      : videoTracks;

    const srcUpdated =
      assignedRemoteVideoKeyRef.current !== liveRemoteMediaKey ||
      (mediaTracks.length > 0 && !el.srcObject);

    if (srcUpdated) {
      assignedRemoteVideoKeyRef.current = liveRemoteMediaKey;
      el.srcObject = mediaTracks.length > 0 ? new MediaStream(mediaTracks) : null;
    }

    el.muted = false;
    el.volume = 1;

    const tryPlayRemoteVideo = () => {
      if (mediaTracks.length === 0) {
        handleRemoteAudioBlockedChange('remote-video-primary', false);
        return;
      }
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            handleRemoteAudioBlockedChange('remote-video-primary', false);
          })
          .catch((err: unknown) => {
            const name = err instanceof DOMException ? err.name : '';
            if (name === 'AbortError') return;
            if (primaryAudioTrack) {
              handleRemoteAudioBlockedChange('remote-video-primary', true);
            }
          });
      }
    };

    if (mediaTracks.length > 0 && (srcUpdated || el.paused || audioRetryToken > 0)) {
      tryPlayRemoteVideo();
    }

    const handleAudioUnmute = () => {
      if (el.paused) {
        tryPlayRemoteVideo();
      }
    };
    const handlePlaying = () => {
      handleRemoteAudioBlockedChange('remote-video-primary', false);
    };

    primaryAudioTrack?.addEventListener('unmute', handleAudioUnmute);
    el.addEventListener('playing', handlePlaying);

    return () => {
      primaryAudioTrack?.removeEventListener('unmute', handleAudioUnmute);
      el.removeEventListener('playing', handlePlaying);
    };
  }, [
    audioRetryToken,
    handleRemoteAudioBlockedChange,
    isIncomingSession,
    isMinimized,
    isVideoCall,
    isVideoSwapped,
    liveRemoteMediaKey,
    remoteStream,
  ]);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el || isIncomingSession) {
      assignedLocalVideoKeyRef.current = null;
      return;
    }
    const videoTracks = localStream
      ? localStream.getVideoTracks().filter((track) => track.readyState !== 'ended')
      : [];
    if (
      assignedLocalVideoKeyRef.current !== liveLocalVideoKey ||
      (videoTracks.length > 0 && !el.srcObject)
    ) {
      assignedLocalVideoKeyRef.current = liveLocalVideoKey;
      el.srcObject = videoTracks.length > 0 ? new MediaStream(videoTracks) : null;
    }
    if (videoTracks.length > 0 && el.paused) {
      el.play().catch(() => {});
    }
  }, [isIncomingSession, isMinimized, isVideoSwapped, liveLocalVideoKey, localStream]);

  useEffect(() => {
    const el = screenPreviewRef.current;
    if (!el) return;
    el.srcObject = screenShare.stream;
    if (screenShare.stream) {
      el.play().catch(() => {});
    }
  }, [screenShare.stream, screenShare.isSharing, isScreenPreviewHidden, isMinimized]);

  useEffect(() => {
    if (!screenShare.isSharing) {
      setIsScreenPreviewHidden(false);
      setIsScreenQualityOpen(false);
    }
  }, [screenShare.isSharing]);

  const closeVoiceFloatingBar = useCallback(() => {
    autoPoppedVoicePiPRef.current = false;
    setIsFloatingVoiceBarOpen(false);
    if (pipRenderedRef.current) {
      try {
        pipRenderedRef.current.win.close();
      } catch {
        // Ignore close errors
      }
      pipRenderedRef.current = null;
    }
    if (
      voicePiPVideoRef.current &&
      document.pictureInPictureElement === voicePiPVideoRef.current
    ) {
      document.exitPictureInPicture().catch(() => {});
    }
  }, []);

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

  const handleToggleKeepVoiceBarOnSwitch = useCallback(() => {
    if (controlledToggleKeepVoiceBar) {
      if (keepVoiceBarOnSwitch) {
        closeVoiceFloatingBar();
      }
      controlledToggleKeepVoiceBar();
      return;
    }
    setInternalKeepVoiceBar((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(VOICE_BAR_PERSIST_ON_SWITCH_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      if (!next) {
        closeVoiceFloatingBar();
      }
      return next;
    });
  }, [closeVoiceFloatingBar, controlledToggleKeepVoiceBar, keepVoiceBarOnSwitch]);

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
    closeVoiceFloatingBar();
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    }
  }, [closeVoiceFloatingBar]);

  const handleExpandFromMiniRef = useRef(handleExpandFromMini);
  handleExpandFromMiniRef.current = handleExpandFromMini;

  const remoteAudioTrackId = remoteStream?.getAudioTracks()[0]?.id ?? '';

  // Web Audio RMS sampler for remote voice loudness -> blended reactive halo + mini bar meter
  useEffect(() => {
    const resetVisualLevels = () => {
      remoteLevelRef.current = 0;
      sampleRemoteVolumeRef.current = () => 0;
      if (voiceStageGlowRef.current) {
        voiceStageGlowRef.current.style.opacity = '0.35';
        voiceStageGlowRef.current.style.transform = 'scale(1)';
      }
      if (voiceAmbientHaloRef.current) {
        voiceAmbientHaloRef.current.style.opacity = '0.16';
        voiceAmbientHaloRef.current.style.transform = 'scale(1)';
      }
      if (voiceMidHaloRef.current) {
        voiceMidHaloRef.current.style.opacity = '0.2';
        voiceMidHaloRef.current.style.transform = 'scale(1)';
      }
      if (voiceRimHaloRef.current) {
        voiceRimHaloRef.current.style.opacity = '0.24';
        voiceRimHaloRef.current.style.transform = 'scale(1)';
        voiceRimHaloRef.current.style.boxShadow = '0 0 22px 4px rgba(52, 211, 153, 0.24)';
      }
      if (miniVoiceMeterRef.current) {
        miniVoiceMeterRef.current.style.transform = 'scaleX(0.14)';
        miniVoiceMeterRef.current.style.opacity = '0.45';
      }
    };

    if (
      isVideoCall ||
      session.status !== 'connected' ||
      !remoteStream ||
      remoteStream.getAudioTracks().length === 0
    ) {
      resetVisualLevels();
      return;
    }

    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtx) {
      resetVisualLevels();
      return;
    }

    let ctx: AudioContext | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let silentGain: GainNode | null = null;
    let rafId: number | null = null;
    let cancelled = false;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    try {
      ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      source = ctx.createMediaStreamSource(remoteStream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      source.connect(analyser);
      analyser.connect(silentGain);
      silentGain.connect(ctx.destination);

      const sampleBuffer = new Uint8Array(analyser.fftSize);
      const readNormalizedLevel = () => {
        if (!analyser) return 0;
        analyser.getByteTimeDomainData(sampleBuffer);
        let sumSquares = 0;
        for (let i = 0; i < sampleBuffer.length; i++) {
          const normalized = (sampleBuffer[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / sampleBuffer.length);
        const gated = Math.max(0, (rms - 0.012) / 0.14);
        const curved = Math.pow(Math.min(1, gated), 0.72);
        const prev = remoteLevelRef.current;
        const alpha = curved > prev ? 0.42 : 0.14;
        const smoothed = prev + (curved - prev) * alpha;
        remoteLevelRef.current = smoothed;
        return smoothed;
      };

      sampleRemoteVolumeRef.current = readNormalizedLevel;

      const applyLevelToDom = (level: number) => {
        const motionFactor = reducedMotion ? 0.35 : 1;
        const spreadLevel = level * motionFactor;

        if (voiceStageGlowRef.current) {
          voiceStageGlowRef.current.style.opacity = (0.34 + level * 0.66).toFixed(3);
          voiceStageGlowRef.current.style.transform = `scale(${(1 + spreadLevel * 0.38).toFixed(3)})`;
        }
        if (voiceAmbientHaloRef.current) {
          voiceAmbientHaloRef.current.style.opacity = (0.14 + level * 0.84).toFixed(3);
          voiceAmbientHaloRef.current.style.transform = `scale(${(1 + spreadLevel * 1.48).toFixed(3)})`;
        }
        if (voiceMidHaloRef.current) {
          voiceMidHaloRef.current.style.opacity = (0.18 + level * 0.82).toFixed(3);
          voiceMidHaloRef.current.style.transform = `scale(${(1 + spreadLevel * 0.92).toFixed(3)})`;
        }
        if (voiceRimHaloRef.current) {
          voiceRimHaloRef.current.style.opacity = (0.22 + level * 0.78).toFixed(3);
          voiceRimHaloRef.current.style.transform = `scale(${(1 + spreadLevel * 0.32).toFixed(3)})`;
          const blurPx = Math.round(24 + level * 74);
          const spreadPx = Math.round(4 + spreadLevel * 28);
          const glowAlpha = (0.24 + level * 0.72).toFixed(3);
          voiceRimHaloRef.current.style.boxShadow = `0 0 ${blurPx}px ${spreadPx}px rgba(110, 231, 183, ${glowAlpha})`;
        }
        if (miniVoiceMeterRef.current) {
          miniVoiceMeterRef.current.style.transform = `scaleX(${(0.14 + level * 0.86).toFixed(3)})`;
          miniVoiceMeterRef.current.style.opacity = (0.45 + level * 0.55).toFixed(3);
        }
      };

      const loop = () => {
        if (cancelled) return;
        const level = readNormalizedLevel();
        applyLevelToDom(level);
        if (pipRenderedRef.current) {
          pipRenderedRef.current.meterFillEl.style.transform = `scaleX(${(
            0.14 +
            level * 0.86
          ).toFixed(3)})`;
          pipRenderedRef.current.dotEl.style.boxShadow = `0 0 ${Math.round(
            6 + level * 14
          )}px rgba(52, 211, 153, ${(0.45 + level * 0.55).toFixed(2)})`;
        }
        rafId = window.requestAnimationFrame(loop);
      };

      const handleVis = () => {
        if (document.hidden && rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        } else if (!document.hidden && rafId === null && !cancelled) {
          rafId = window.requestAnimationFrame(loop);
        }
      };

      document.addEventListener('visibilitychange', handleVis);
      if (!document.hidden) {
        rafId = window.requestAnimationFrame(loop);
      }

      return () => {
        cancelled = true;
        document.removeEventListener('visibilitychange', handleVis);
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        try {
          source?.disconnect();
          analyser?.disconnect();
          silentGain?.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        ctx?.close().catch(() => {});
        resetVisualLevels();
      };
    } catch {
      resetVisualLevels();
    }
  }, [isVideoCall, remoteAudioTrackId, remoteStream, session.status]);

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
      // The browser's screen picker steals focus; don't minimize the call underneath it.
      if (screenPickerOpenRef.current) return;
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

  const openDocumentPiPVoiceBar = useCallback(async (isAutoSwitch: boolean): Promise<boolean> => {
    const docPiP = (window as unknown as { documentPictureInPicture?: DocumentPiPAPI })
      .documentPictureInPicture;
    if (!docPiP || typeof docPiP.requestWindow !== 'function') {
      return false;
    }

    if (pipRenderedRef.current && !pipRenderedRef.current.win.closed) {
      setIsFloatingVoiceBarOpen(true);
      return true;
    }

    try {
      const pipWin = await docPiP.requestWindow({ width: 348, height: 108 });
      const doc = pipWin.document;
      doc.title = `${sessionRef.current.peerName} · Voice Call`;
      doc.body.style.margin = '0';

      const style = doc.createElement('style');
      style.textContent = `
        * { box-sizing: border-box; font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        body {
          margin: 0;
          padding: 12px 14px;
          background: #0f172a;
          color: #f8fafc;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          height: 100vh;
          overflow: hidden;
          user-select: none;
        }
        .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
        .peer { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; }
        .avatar {
          width: 38px; height: 38px; border-radius: 999px;
          background: rgba(16, 185, 129, 0.16);
          border: 1px solid rgba(52, 211, 153, 0.4);
          color: #ecfdf5; font-weight: 700; font-size: 13px;
          display: flex; align-items: center; justify-content: center;
          flex-shrink: 0;
          transition: box-shadow 120ms ease-out;
        }
        .meta { min-width: 0; }
        .name { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin: 0; }
        .status { font-size: 11px; color: #34d399; font-family: ui-monospace, SFMono-Regular, monospace; font-variant-numeric: tabular-nums; margin: 2px 0 0; }
        .actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
        button {
          height: 32px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.14);
          background: rgba(255,255,255,0.08); color: #f8fafc;
          font-size: 11px; font-weight: 600; padding: 0 10px; cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center;
        }
        button:hover { background: rgba(255,255,255,0.16); }
        button.muted { border-color: rgba(248,113,113,0.55); background: rgba(239,68,68,0.22); color: #fecaca; }
        button.end { border-color: transparent; background: #dc2626; color: #ffffff; }
        button.end:hover { background: #ef4444; }
        .meter-track { width: 100%; height: 3px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; margin-top: 8px; }
        .meter-fill { width: 100%; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #10b981, #6ee7b7); transform-origin: left center; transform: scaleX(0.14); transition: transform 90ms ease-out; }
      `;
      doc.head.appendChild(style);

      const current = sessionRef.current;
      const curStatus =
        current.status === 'outgoing'
          ? 'Calling...'
          : current.status === 'connecting'
          ? 'Connecting...'
          : formatDuration(elapsedSecondsRef.current);

      const row = doc.createElement('div');
      row.className = 'row';

      const peer = doc.createElement('div');
      peer.className = 'peer';

      const avatarEl = doc.createElement('div');
      avatarEl.className = 'avatar';
      avatarEl.textContent = current.peerName.slice(0, 2).toUpperCase();

      const meta = doc.createElement('div');
      meta.className = 'meta';

      const nameEl = doc.createElement('p');
      nameEl.className = 'name';
      nameEl.textContent = current.peerName;

      const timerEl = doc.createElement('p');
      timerEl.className = 'status';
      timerEl.textContent = `Voice · ${curStatus}`;

      meta.append(nameEl, timerEl);
      peer.append(avatarEl, meta);

      const actions = doc.createElement('div');
      actions.className = 'actions';

      const muteBtn = doc.createElement('button');
      muteBtn.type = 'button';
      muteBtn.textContent = isMutedRef.current ? 'Unmute' : 'Mute';
      if (isMutedRef.current) muteBtn.classList.add('muted');
      muteBtn.addEventListener('click', () => {
        onToggleMuteRef.current();
      });

      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.textContent = 'Expand';
      backBtn.addEventListener('click', () => {
        try {
          window.focus();
        } catch {
          // Ignore focus errors
        }
        handleExpandFromMiniRef.current();
      });

      const endBtn = doc.createElement('button');
      endBtn.type = 'button';
      endBtn.className = 'end';
      endBtn.textContent = 'End';
      endBtn.addEventListener('click', () => {
        onEndCallRef.current();
      });

      actions.append(muteBtn, backBtn, endBtn);
      row.append(peer, actions);

      const meterTrack = doc.createElement('div');
      meterTrack.className = 'meter-track';
      const meterFill = doc.createElement('div');
      meterFill.className = 'meter-fill';
      meterTrack.appendChild(meterFill);

      doc.body.append(row, meterTrack);

      pipRenderedRef.current = {
        win: pipWin,
        timerEl,
        muteBtnEl: muteBtn,
        meterFillEl: meterFill,
        dotEl: avatarEl,
      };
      autoPoppedVoicePiPRef.current = isAutoSwitch;
      setIsFloatingVoiceBarOpen(true);

      pipWin.addEventListener('pagehide', () => {
        if (pipRenderedRef.current?.win === pipWin) {
          pipRenderedRef.current = null;
        }
        autoPoppedVoicePiPRef.current = false;
        setIsFloatingVoiceBarOpen(false);
      });

      return true;
    } catch {
      return false;
    }
  }, []);

  // Sync timer & mute state into active Document Picture-in-Picture window
  useEffect(() => {
    const refs = pipRenderedRef.current;
    if (!refs || refs.win.closed) return;
    const label =
      session.status === 'outgoing'
        ? 'Calling...'
        : session.status === 'connecting'
        ? 'Connecting...'
        : formatDuration(elapsedSeconds);
    refs.timerEl.textContent = `Voice · ${label}`;
    refs.muteBtnEl.textContent = isMuted ? 'Unmute' : 'Mute';
    refs.muteBtnEl.classList.toggle('muted', isMuted);
  }, [elapsedSeconds, isMuted, session.status]);

  // Persistent floating small voice call bar when minimized & switching tabs/apps (toggleable)
  useEffect(() => {
    const videoEl = voicePiPVideoRef.current as PiPVideoElement | null;
    const active =
      !isVideoCall &&
      isMinimized &&
      keepVoiceBarOnSwitch &&
      session.status !== 'incoming';

    if (!active) {
      if (videoEl) {
        videoEl.autoPictureInPicture = false;
        videoEl.pause();
        videoEl.srcObject = null;
      }
      closeVoiceFloatingBar();
      return;
    }

    const canvas = voicePiPCanvasRef.current ?? document.createElement('canvas');
    voicePiPCanvasRef.current = canvas;
    canvas.width = 420;
    canvas.height = 120;
    const ctx2d = canvas.getContext('2d');

    const paintVoiceBarCanvas = () => {
      if (!ctx2d) return;
      const level =
        sessionRef.current.status === 'connected'
          ? sampleRemoteVolumeRef.current()
          : 0;
      if (pipRenderedRef.current && !pipRenderedRef.current.win.closed) {
        pipRenderedRef.current.meterFillEl.style.transform = `scaleX(${(
          0.14 +
          level * 0.86
        ).toFixed(3)})`;
        pipRenderedRef.current.dotEl.style.boxShadow = `0 0 ${Math.round(
          6 + level * 14
        )}px rgba(52, 211, 153, ${(0.45 + level * 0.55).toFixed(2)})`;
      }
      const w = canvas.width;
      const h = canvas.height;

      ctx2d.clearRect(0, 0, w, h);
      ctx2d.fillStyle = '#0f172a';
      ctx2d.fillRect(0, 0, w, h);

      // Reactive soft halo behind avatar
      const cx = 44;
      const cy = 54;
      const haloRadius = 28 + level * 26;
      const grad = ctx2d.createRadialGradient(cx, cy, 8, cx, cy, haloRadius);
      grad.addColorStop(0, `rgba(110, 231, 183, ${(0.25 + level * 0.65).toFixed(2)})`);
      grad.addColorStop(0.55, `rgba(16, 185, 129, ${(0.14 + level * 0.35).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx2d.fillStyle = grad;
      ctx2d.beginPath();
      ctx2d.arc(cx, cy, haloRadius, 0, Math.PI * 2);
      ctx2d.fill();

      // Peer circle
      ctx2d.fillStyle = '#1e293b';
      ctx2d.beginPath();
      ctx2d.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.strokeStyle = `rgba(52, 211, 153, ${(0.35 + level * 0.65).toFixed(2)})`;
      ctx2d.lineWidth = 2;
      ctx2d.stroke();

      ctx2d.fillStyle = '#f8fafc';
      ctx2d.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillText(sessionRef.current.peerName.slice(0, 2).toUpperCase(), cx, cy + 1);

      // Peer name & live clock
      ctx2d.textAlign = 'left';
      ctx2d.fillStyle = '#f8fafc';
      ctx2d.font = '600 17px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx2d.fillText(sessionRef.current.peerName.slice(0, 24), 82, 42);

      const s = sessionRef.current;
      const dur =
        s.status === 'outgoing'
          ? 'Calling...'
          : s.status === 'connecting'
          ? 'Connecting...'
          : formatDuration(elapsedSecondsRef.current);
      ctx2d.fillStyle = '#34d399';
      ctx2d.font = '500 14px ui-monospace, monospace';
      ctx2d.fillText(`Voice · ${dur}${isMutedRef.current ? ' · Muted' : ''}`, 82, 66);

      // Reactive level bar at bottom
      ctx2d.fillStyle = 'rgba(255,255,255,0.1)';
      ctx2d.fillRect(16, h - 14, w - 32, 4);
      ctx2d.fillStyle = '#34d399';
      ctx2d.fillRect(16, h - 14, Math.max(16, (w - 32) * (0.12 + level * 0.88)), 4);
    };

    paintVoiceBarCanvas();
    const paintInterval = window.setInterval(paintVoiceBarCanvas, 150);

    if (videoEl && typeof canvas.captureStream === 'function') {
      try {
        const stream = canvas.captureStream(8);
        videoEl.srcObject = stream;
        videoEl.muted = true;
        videoEl.autoPictureInPicture = true;
        void videoEl.play().catch(() => {});
      } catch {
        // Ignore stream errors
      }
    }

    const triggerVoicePiPOnSwitch = async () => {
      if (pipRenderedRef.current && !pipRenderedRef.current.win.closed) return;
      if (voicePiPVideoRef.current && document.pictureInPictureElement === voicePiPVideoRef.current) {
        return;
      }
      const openedDocPiP = await openDocumentPiPVoiceBar(true);
      if (openedDocPiP) return;

      const vEl = voicePiPVideoRef.current as PiPVideoElement | null;
      if (
        vEl &&
        document.pictureInPictureEnabled &&
        !document.pictureInPictureElement &&
        typeof vEl.requestPictureInPicture === 'function' &&
        vEl.readyState >= 1
      ) {
        try {
          autoPoppedVoicePiPRef.current = true;
          await vEl.requestPictureInPicture();
          setIsFloatingVoiceBarOpen(true);
        } catch {
          autoPoppedVoicePiPRef.current = false;
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void triggerVoicePiPOnSwitch();
      } else if (document.visibilityState === 'visible' && document.hasFocus()) {
        if (autoPoppedVoicePiPRef.current) {
          closeVoiceFloatingBar();
        }
      }
    };

    const handleWindowBlur = () => {
      if (blurMinimizeTimerRef.current !== null) {
        window.clearTimeout(blurMinimizeTimerRef.current);
      }
      blurMinimizeTimerRef.current = window.setTimeout(() => {
        blurMinimizeTimerRef.current = null;
        if (!document.hasFocus()) {
          void triggerVoicePiPOnSwitch();
        }
      }, 140);
    };

    const handleWindowFocus = () => {
      if (blurMinimizeTimerRef.current !== null) {
        window.clearTimeout(blurMinimizeTimerRef.current);
        blurMinimizeTimerRef.current = null;
      }
      if (autoPoppedVoicePiPRef.current) {
        closeVoiceFloatingBar();
      }
    };

    const handleVideoEnterPiP = () => {
      setIsFloatingVoiceBarOpen(true);
    };
    const handleVideoLeavePiP = () => {
      if (!pipRenderedRef.current || pipRenderedRef.current.win.closed) {
        autoPoppedVoicePiPRef.current = false;
        setIsFloatingVoiceBarOpen(false);
      }
    };

    videoEl?.addEventListener('enterpictureinpicture', handleVideoEnterPiP);
    videoEl?.addEventListener('leavepictureinpicture', handleVideoLeavePiP);

    const mediaSession =
      typeof navigator !== 'undefined' && 'mediaSession' in navigator
        ? (navigator.mediaSession as MediaSession & {
            setActionHandler?: (
              action: MediaSessionAction | 'enterpictureinpicture',
              handler: (() => void) | null
            ) => void;
          })
        : null;

    if (mediaSession) {
      try {
        if ('MediaMetadata' in window) {
          mediaSession.metadata = new MediaMetadata({
            title: session.peerName,
            artist: 'Chatter Lite · Voice Call',
          });
        }
        mediaSession.setActionHandler?.('enterpictureinpicture', () => {
          void triggerVoicePiPOnSwitch();
        });
      } catch {
        // Unsupported MediaSession metadata or action
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      window.clearInterval(paintInterval);
      if (blurMinimizeTimerRef.current !== null) {
        window.clearTimeout(blurMinimizeTimerRef.current);
        blurMinimizeTimerRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      videoEl?.removeEventListener('enterpictureinpicture', handleVideoEnterPiP);
      videoEl?.removeEventListener('leavepictureinpicture', handleVideoLeavePiP);
      if (mediaSession?.setActionHandler) {
        try {
          mediaSession.setActionHandler('enterpictureinpicture', null);
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [
    closeVoiceFloatingBar,
    isMinimized,
    isVideoCall,
    keepVoiceBarOnSwitch,
    openDocumentPiPVoiceBar,
    session.peerName,
    session.status,
  ]);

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
              onClick={() => {
                unlockCallAudioPlayback();
                onAccept();
              }}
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
      {audioTracksToRender.map((track) => (
        <RemoteAudioTrackElement
          key={track.id}
          track={track}
          retryToken={audioRetryToken}
          onBlockedChange={handleRemoteAudioBlockedChange}
        />
      ))}
      <video
        ref={voicePiPVideoRef}
        autoPlay
        muted
        playsInline
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 right-0 h-px w-px opacity-0"
      />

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
            ? 'animate-overlay-enter fixed inset-x-3 bottom-4 z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-[border-radius,box-shadow,transform] duration-200 ease-out dark:border-slate-700 dark:bg-slate-900 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-96 sm:max-w-[calc(100vw-2.5rem)]'
            : 'animate-overlay-enter fixed inset-0 z-50 flex flex-col overflow-hidden bg-slate-950 text-white transition-[opacity,transform] duration-200 ease-out'
        }
      >
        {/* Ambient radial glow in non-fullscreen mode */}
        {!isMinimized && !isVideoFullscreen && (
          <div
            ref={voiceStageGlowRef}
            className="pointer-events-none absolute inset-0 origin-center transition-[opacity,transform] duration-150 ease-out will-change-transform"
            style={{
              background: isVideoCall
                ? 'radial-gradient(circle at 50% 30%, rgba(37,99,235,0.2), transparent 60%)'
                : 'radial-gradient(circle at 50% 44%, rgba(16,185,129,0.22) 0%, rgba(15,118,110,0.09) 34%, rgba(2,6,23,0) 68%)',
              opacity: isVideoCall ? 1 : 0.35,
            }}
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
              {isRemoteAudioBlocked && (
                <button
                  type="button"
                  onClick={handleUnlockRemoteAudio}
                  aria-label="Enable call audio"
                  title="Browser paused call audio — tap to unmute"
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-400/70 bg-amber-500/25 px-3 py-2 text-xs font-semibold text-amber-100 backdrop-blur-md transition-colors hover:bg-amber-500/35 sm:min-h-[36px] whitespace-nowrap"
                >
                  <Volume2 className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                  <span>Tap for Audio</span>
                </button>
              )}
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
              {isVideoCall ? (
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
              ) : (
                <button
                  type="button"
                  onClick={handleToggleKeepVoiceBarOnSwitch}
                  aria-pressed={keepVoiceBarOnSwitch}
                  aria-label={
                    keepVoiceBarOnSwitch
                      ? 'Disable floating voice bar when switching tabs or apps'
                      : 'Keep minimized voice bar floating when switching tabs or apps'
                  }
                  title="Keep the minimized voice call bar visible when switching browser tabs or applications"
                  className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors sm:min-h-[36px] sm:min-w-0 sm:px-3 whitespace-nowrap ${
                    keepVoiceBarOnSwitch
                      ? 'border-emerald-400/70 bg-emerald-500/25 text-white hover:bg-emerald-500/35'
                      : 'border-white/15 bg-white/10 text-slate-200 backdrop-blur-md hover:bg-white/20'
                  }`}
                >
                  {keepVoiceBarOnSwitch ? (
                    <Pin className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                  ) : (
                    <PinOff className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                  )}
                  <span className="hidden md:inline">
                    Stay on Switch · {keepVoiceBarOnSwitch ? 'On' : 'Off'}
                  </span>
                </button>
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
                  className={`h-full w-full bg-black object-contain transition-opacity duration-200 ${
                    hasRemoteVideoTrack ? 'opacity-100' : 'opacity-0'
                  }`}
                />

                {!hasRemoteVideoTrack && (
                  <div className="animate-panel-enter absolute inset-0 flex flex-col items-center justify-center bg-slate-950/85 px-3 text-center">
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
                  className={`h-full w-full -scale-x-100 object-contain transition-opacity duration-200 ${
                    isCameraOff || !hasLocalVideoTrack ? 'opacity-0' : 'opacity-100'
                  }`}
                />
                {(isCameraOff || !hasLocalVideoTrack) && (
                  <div className="animate-panel-enter absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-900 px-2 text-center text-slate-400">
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

              {/* Custom-area selector */}
              {screenShare.isSelectingArea && screenShare.sourceStream && !isMinimized && (
                <ScreenAreaPicker
                  stream={screenShare.sourceStream}
                  initialRegion={screenShare.region}
                  isInitialSelection={!screenShare.isSharing}
                  onApply={screenShare.setRegion}
                  onCancel={screenShare.closeAreaPicker}
                />
              )}

              {/* Peer is sharing their screen */}
              {screenShare.peerSharing && !isMinimized && (
                <div
                  role="status"
                  className={`pointer-events-none absolute left-1/2 z-20 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-white/15 bg-slate-950/80 px-3 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur ${
                    isVideoFullscreen ? 'top-20' : 'top-3'
                  }`}
                >
                  <MonitorUp className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate">
                    {session.peerName} is sharing their screen
                    {screenShare.peerPaused ? ' (paused)' : ''}
                  </span>
                </div>
              )}

              {/* Your screen-share preview + controls */}
              {screenShare.isSharing && !isMinimized && (
                isScreenPreviewHidden ? (
                  <button
                    type="button"
                    onClick={() => setIsScreenPreviewHidden(false)}
                    aria-label="Show screen share preview"
                    className={`absolute left-4 z-30 inline-flex items-center gap-2 rounded-full border border-red-400/40 bg-red-600/90 px-3 py-1.5 text-xs font-semibold text-white shadow-xl transition-colors hover:bg-red-600 sm:left-5 ${
                      isVideoFullscreen ? 'bottom-24' : 'bottom-4 sm:bottom-5'
                    }`}
                  >
                    <span className="h-2 w-2 animate-pulse rounded-full bg-white" aria-hidden="true" />
                    {screenShare.isPaused ? 'Share paused' : 'Sharing screen'}
                    <Eye className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <div
                    role="group"
                    aria-label="Screen share preview and controls"
                    className={`absolute left-4 z-30 overflow-visible rounded-2xl border border-white/20 bg-slate-950/90 shadow-2xl backdrop-blur-xl sm:left-5 ${
                      SCREEN_PREVIEW_SIZES[screenPreviewSize].className
                    } ${isVideoFullscreen ? 'bottom-24' : 'bottom-4 sm:bottom-5'}`}
                  >
                    <div className="relative aspect-video overflow-hidden rounded-t-2xl bg-black">
                      <video
                        ref={screenPreviewRef}
                        autoPlay
                        muted
                        playsInline
                        className={`h-full w-full object-contain transition-opacity ${
                          screenShare.isPaused ? 'opacity-40' : 'opacity-100'
                        }`}
                      />
                      <span className="pointer-events-none absolute left-1.5 top-1.5 inline-flex items-center gap-1.5 rounded-md bg-red-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        <span
                          className={`h-1.5 w-1.5 rounded-full bg-white ${
                            screenShare.isPaused ? '' : 'animate-pulse'
                          }`}
                          aria-hidden="true"
                        />
                        {screenShare.isPaused ? 'Paused' : 'Live'}
                      </span>
                      <span className="pointer-events-none absolute bottom-1.5 right-1.5 max-w-[70%] truncate rounded-md bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
                        {screenShare.region
                          ? 'Custom area'
                          : screenShare.surface
                          ? SCREEN_SURFACE_LABELS[screenShare.surface]
                          : 'Screen'}
                        {screenShare.audioOn ? ' · Audio' : ''}
                      </span>
                      {screenShare.isPaused && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <Pause className="h-7 w-7 text-white/80" />
                        </div>
                      )}
                    </div>

                    <div className="flex items-start justify-between gap-1 p-1.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={screenShare.togglePause}
                          aria-label={screenShare.isPaused ? 'Resume sharing' : 'Pause sharing'}
                          title={screenShare.isPaused ? 'Resume sharing' : 'Pause sharing (peer sees your last frame)'}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
                        >
                          {screenShare.isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsScreenQualityOpen((prev) => !prev);
                          }}
                          aria-expanded={isScreenQualityOpen}
                          aria-haspopup="menu"
                          aria-label="Screen share quality"
                          title="Quality"
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-white transition-colors ${
                            isScreenQualityOpen ? 'bg-blue-500/40' : 'bg-white/10 hover:bg-white/20'
                          }`}
                        >
                          <Gauge className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const idx = SCREEN_PREVIEW_SIZE_ORDER.indexOf(screenPreviewSize);
                            setScreenPreviewSize(
                              SCREEN_PREVIEW_SIZE_ORDER[(idx + 1) % SCREEN_PREVIEW_SIZE_ORDER.length]
                            );
                          }}
                          aria-label={`Preview size: ${SCREEN_PREVIEW_SIZES[screenPreviewSize].label}. Click to change`}
                          title={`Preview size: ${SCREEN_PREVIEW_SIZES[screenPreviewSize].label}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
                        >
                          {screenPreviewSize === 'lg' ? (
                            <Minimize2 className="h-3.5 w-3.5" />
                          ) : (
                            <Maximize2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          data-share-setup-trigger
                          onClick={() => {
                            setIsShareSetupOpen((prev) => !prev);
                            setIsDeviceMenuOpen(false);
                            setIsReactionTrayOpen(false);
                          }}
                          aria-label="Change what you're sharing"
                          title="Change source (screen, app, tab or area)"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={screenShare.openAreaPicker}
                          aria-label={screenShare.region ? 'Change shared area' : 'Share only part of the screen'}
                          title={screenShare.region ? 'Change shared area' : 'Share only part of the screen'}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-white transition-colors ${
                            screenShare.region ? 'bg-blue-500/40 hover:bg-blue-500/55' : 'bg-white/10 hover:bg-white/20'
                          }`}
                        >
                          <Crop className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={screenShare.toggleAudio}
                          aria-pressed={screenShare.audioOn}
                          aria-label={screenShare.audioOn ? 'Stop sharing system audio' : 'Share system audio'}
                          title={
                            screenShare.audioOn
                              ? 'Stop sharing system audio'
                              : screenShare.audioAvailable
                              ? 'Share system audio'
                              : 'Share system audio (you will be asked to pick a source again)'
                          }
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-white transition-colors ${
                            screenShare.audioOn ? 'bg-emerald-500/40 hover:bg-emerald-500/55' : 'bg-white/10 hover:bg-white/20'
                          }`}
                        >
                          {screenShare.audioOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsScreenPreviewHidden(true)}
                          aria-label="Hide preview"
                          title="Hide preview (useful if you're sharing this tab)"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={screenShare.stop}
                        aria-label="Stop sharing screen"
                        title="Stop sharing"
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-red-600 px-2 text-[11px] font-semibold text-white transition-colors hover:bg-red-700"
                      >
                        <MonitorOff className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Stop</span>
                      </button>
                    </div>

                    {isScreenQualityOpen && (
                      <div
                        role="menu"
                        aria-label="Screen share quality"
                        className="animate-popover-enter absolute bottom-full left-0 mb-2 w-60 max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-slate-900/95 p-1.5 shadow-2xl backdrop-blur-xl"
                      >
                        {(Object.keys(SCREEN_SHARE_PRESETS) as ScreenShareQuality[]).map((key) => {
                          const preset = SCREEN_SHARE_PRESETS[key];
                          const active = screenShare.quality === key;
                          return (
                            <button
                              key={key}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              onClick={() => {
                                screenShare.setQuality(key);
                                setIsScreenQualityOpen(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                                active ? 'bg-blue-600/30 text-white' : 'text-slate-200 hover:bg-white/10'
                              }`}
                            >
                              <span className="min-w-0">
                                <span className="block text-xs font-semibold">{preset.label}</span>
                                <span className="block truncate text-[10px] text-slate-400">
                                  {preset.description}
                                </span>
                              </span>
                              {active && <Check className="h-3.5 w-3.5 shrink-0 text-blue-400" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )
              )}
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
                  <>
                    {/* Outer diffused ambient light bloom (expands farthest on louder speech) */}
                    <span
                      ref={voiceAmbientHaloRef}
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-16 rounded-full blur-3xl will-change-transform"
                      style={{
                        background:
                          'radial-gradient(circle, rgba(16,185,129,0.58) 0%, rgba(45,212,191,0.24) 38%, rgba(6,182,212,0.08) 62%, rgba(2,6,23,0) 78%)',
                        opacity: 0.16,
                      }}
                    />
                    {/* Mid blended emerald halo */}
                    <span
                      ref={voiceMidHaloRef}
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-9 rounded-full blur-2xl will-change-transform"
                      style={{
                        background:
                          'radial-gradient(circle, rgba(110,231,183,0.74) 0%, rgba(16,185,129,0.3) 48%, rgba(2,6,23,0) 76%)',
                        opacity: 0.2,
                      }}
                    />
                    {/* Tight feathered rim light hugging avatar edge smoothly */}
                    <span
                      ref={voiceRimHaloRef}
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-2.5 rounded-full blur-md will-change-transform"
                      style={{
                        background:
                          'radial-gradient(circle, rgba(209,250,229,0.88) 0%, rgba(52,211,153,0.44) 56%, rgba(2,6,23,0) 78%)',
                        boxShadow: '0 0 24px 4px rgba(52, 211, 153, 0.24)',
                        opacity: 0.24,
                      }}
                    />
                  </>
                )}
                {peerAvatar ? (
                  <UserAvatar
                    name={session.peerName}
                    avatar={peerAvatar}
                    size="xl"
                    className="relative z-10 !h-32 !w-32 !rounded-full ring-1 ring-white/15 shadow-2xl"
                  />
                ) : (
                  <div className="relative z-10 flex h-32 w-32 items-center justify-center rounded-full bg-white/10 text-3xl font-bold tracking-tight text-white ring-1 ring-white/15 shadow-2xl backdrop-blur-md">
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
                    <AnimatedEmoji
                      emoji={reaction.emoji}
                      variant="call"
                      className="text-4xl leading-none select-none"
                    />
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
          <div className="flex flex-col" data-minimized-call-bar="true">
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:gap-2.5 sm:px-3.5 sm:py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {session.peerName}
                </p>
                <p className="truncate font-mono text-[11px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {isVideoCall ? 'Video' : 'Voice'} · {statusLabel}
                </p>
              </div>

              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                {isRemoteAudioBlocked && (
                  <button
                    type="button"
                    onClick={handleUnlockRemoteAudio}
                    aria-label="Enable call audio"
                    title="Browser paused call audio — tap to unmute"
                    className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-amber-400 bg-amber-50 px-2 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300 sm:h-8"
                  >
                    <Volume2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Audio</span>
                  </button>
                )}
                {!isVideoCall && (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleKeepVoiceBarOnSwitch}
                      aria-pressed={keepVoiceBarOnSwitch}
                      aria-label={
                        keepVoiceBarOnSwitch
                          ? 'Disable keeping voice bar across tabs and apps'
                          : 'Keep voice bar visible across tabs and apps'
                      }
                      title={
                        keepVoiceBarOnSwitch
                          ? 'Stays floating when switching tabs/apps (click to turn off)'
                          : 'Off on tab/app switch (click to keep floating across tabs/apps)'
                      }
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-colors sm:h-8 sm:w-8 ${
                        keepVoiceBarOnSwitch
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400'
                          : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                      }`}
                    >
                      {keepVoiceBarOnSwitch ? (
                        <Pin className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      ) : (
                        <PinOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isFloatingVoiceBarOpen) {
                          closeVoiceFloatingBar();
                        } else {
                          void (async () => {
                            const opened = await openDocumentPiPVoiceBar(false);
                            if (opened) return;
                            const vEl = voicePiPVideoRef.current;
                            if (
                              vEl &&
                              document.pictureInPictureEnabled &&
                              typeof vEl.requestPictureInPicture === 'function'
                            ) {
                              try {
                                await vEl.requestPictureInPicture();
                                setIsFloatingVoiceBarOpen(true);
                              } catch {
                                // Ignore unsupported gesture
                              }
                            }
                          })();
                        }
                      }}
                      aria-pressed={isFloatingVoiceBarOpen}
                      aria-label={
                        isFloatingVoiceBarOpen
                          ? 'Close floating voice bar window'
                          : 'Pop out floating voice bar window'
                      }
                      title={
                        isFloatingVoiceBarOpen
                          ? 'Close floating pop-out window'
                          : 'Pop out floating bar on top of other tabs & apps'
                      }
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-colors sm:h-8 sm:w-8 ${
                        isFloatingVoiceBarOpen
                          ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-400'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <PictureInPicture2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    </button>
                  </>
                )}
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
                {screenShare.isSharing && (
                  <button
                    type="button"
                    onClick={screenShare.stop}
                    aria-label="Stop sharing screen"
                    title="Stop sharing your screen"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-red-300 bg-red-50 text-red-600 transition-colors hover:bg-red-100 dark:border-red-800 dark:bg-red-950/60 dark:text-red-400 sm:h-8 sm:w-8"
                  >
                    <MonitorOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  </button>
                )}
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
            {!isVideoCall && session.status === 'connected' && (
              <div className="h-1 w-full bg-slate-100 dark:bg-slate-800">
                <span
                  ref={miniVoiceMeterRef}
                  className="block h-full w-full origin-left bg-gradient-to-r from-emerald-500 to-teal-400 will-change-transform"
                  style={{ transform: 'scaleX(0.14)', opacity: 0.45 }}
                />
              </div>
            )}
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

              {/* Share Screen / Stop Sharing + options */}
              {isVideoCall && screenShare.isSupported && (
                <div className="relative" data-call-share-popover>
                  <button
                    type="button"
                    onClick={() => {
                      if (screenShare.isSharing) {
                        screenShare.stop();
                        setIsShareSetupOpen(false);
                      } else {
                        setIsShareSetupOpen((prev) => !prev);
                        setIsDeviceMenuOpen(false);
                        setIsReactionTrayOpen(false);
                      }
                    }}
                    disabled={session.status !== 'connected' || (screenShare.isStarting && !screenShare.isSharing)}
                    aria-pressed={screenShare.isSharing}
                    aria-expanded={isShareSetupOpen}
                    aria-haspopup={screenShare.isSharing ? undefined : 'dialog'}
                    aria-label={screenShare.isSharing ? 'Stop sharing screen' : 'Share screen'}
                    title={
                      session.status !== 'connected'
                        ? 'Available once the call is connected'
                        : screenShare.isSharing
                        ? 'Stop sharing your screen'
                        : 'Share your screen'
                    }
                    className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 ${
                      screenShare.isSharing
                        ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-100 hover:bg-emerald-500/35'
                        : isShareSetupOpen
                        ? 'border-blue-400/60 bg-blue-500/25 text-white'
                        : 'border-white/10 bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    {screenShare.isSharing ? (
                      <MonitorOff className="h-4 w-4" />
                    ) : (
                      <MonitorUp className="h-4 w-4" />
                    )}
                    <span>{screenShare.isSharing ? 'Stop Sharing' : 'Share Screen'}</span>
                  </button>

                  {isShareSetupOpen && (
                    <div className="fixed bottom-24 left-1/2 z-30 w-80 max-w-[calc(100vw-2rem)] -translate-x-1/2 sm:absolute sm:bottom-14 sm:left-1/2">
                      <div
                        role="dialog"
                        aria-label="Screen share options"
                        className="animate-popover-enter rounded-2xl border border-white/15 bg-slate-900/95 p-3.5 text-left shadow-2xl backdrop-blur-xl"
                      >
                        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          <MonitorUp className="h-3 w-3" />
                          What do you want to share?
                        </p>
                        <div role="radiogroup" aria-label="Share source" className="space-y-1">
                          {SCREEN_SOURCE_ORDER.map((key) => {
                            const Icon = SCREEN_SOURCE_ICONS[key];
                            const info = SCREEN_SHARE_SOURCES[key];
                            const active = screenShare.source === key;
                            return (
                              <button
                                key={key}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() => screenShare.setSource(key)}
                                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                                  active ? 'bg-blue-600/30 text-white' : 'text-slate-200 hover:bg-white/10'
                                }`}
                              >
                                <Icon className="h-4 w-4 shrink-0" />
                                <span className="min-w-0 flex-1">
                                  <span className="block text-xs font-semibold">{info.label}</span>
                                  <span className="block truncate text-[10px] text-slate-400">{info.description}</span>
                                </span>
                                {active && <Check className="h-3.5 w-3.5 shrink-0 text-blue-400" />}
                              </button>
                            );
                          })}
                        </div>

                        <div className="mt-3 flex items-start justify-between gap-3 border-t border-white/10 pt-3">
                          <div className="min-w-0">
                            <span className="text-xs font-medium text-slate-200">Share system audio</span>
                            <p className="mt-0.5 text-[10px] leading-snug text-slate-400">
                              {screenShare.source === 'window'
                                ? 'Most browsers can’t capture audio from a single app window. Pick Entire screen or Browser tab for sound.'
                                : 'Tick “Share audio” in the browser picker. Use headphones to avoid echo.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={screenShare.wantsAudio}
                            aria-label="Share system audio"
                            onClick={() => screenShare.setWantsAudio(!screenShare.wantsAudio)}
                            className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                              screenShare.wantsAudio ? 'bg-blue-600' : 'bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                screenShare.wantsAudio ? 'translate-x-5' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setIsShareSetupOpen(false);
                            void screenShare.start();
                          }}
                          className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
                        >
                          <MonitorUp className="h-4 w-4" />
                          {screenShare.isSharing ? 'Switch source' : 'Start sharing'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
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
                    {CALL_REACTIONS.map((emoji, idx) => (
                      <button
                        key={emoji}
                        type="button"
                        role="menuitem"
                        onClick={() => onSendReaction(emoji)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl text-lg transition-colors hover:bg-white/15 sm:h-9 sm:w-9"
                      >
                        <AnimatedEmoji emoji={emoji} variant="picker" delayMs={idx * 75} />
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
