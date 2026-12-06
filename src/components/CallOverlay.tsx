import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Expand,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  Shrink,
  SlidersHorizontal,
  SmilePlus,
  Video,
  VideoOff,
} from 'lucide-react';
import type { CallReaction, CallSession, PerformanceMode } from '../types/chat';

const CALL_REACTIONS = ['👍', '❤️', '😂', '👏', '🎉', '🔥', '😮', '🙌'];

interface CallOverlayProps {
  session: CallSession;
  perfMode: PerformanceMode;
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
  perfMode,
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
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isDeviceMenuOpen, setIsDeviceMenuOpen] = useState(false);
  const [isReactionTrayOpen, setIsReactionTrayOpen] = useState(false);

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const isFeather = perfMode === 'feather';

  useEffect(() => {
    setIsMinimized(false);
    setElapsedSeconds(0);
    setIsDeviceMenuOpen(false);
    setIsReactionTrayOpen(false);
  }, [session.callId]);

  useEffect(() => {
    if (expandSignal > 0) {
      setIsMinimized(false);
    }
  }, [expandSignal]);

  useEffect(() => {
    if (!isDeviceMenuOpen && !isReactionTrayOpen) return;
    const handlePointerDown = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (isDeviceMenuOpen && !target?.closest('[data-call-devices-popover]')) {
        setIsDeviceMenuOpen(false);
      }
      if (isReactionTrayOpen && !target?.closest('[data-call-reactions-popover]')) {
        setIsReactionTrayOpen(false);
      }
    };
    const handleKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setIsDeviceMenuOpen(false);
        setIsReactionTrayOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDeviceMenuOpen, isReactionTrayOpen]);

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
  }, [remoteStream, isMinimized, session.callType, session.status]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
      if (localStream && localStream.getVideoTracks().length > 0) {
        localVideoRef.current.play().catch(() => {});
      }
    }
  }, [localStream, isMinimized, session.callType, session.status]);

  // Incoming Call Top Notification Banner
  if (session.status === 'incoming') {
    const isVideo = session.callType === 'video';
    return (
      <div
        role="region"
        aria-live="assertive"
        aria-label="Incoming call"
        className={`shrink-0 border-b border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900/70 dark:bg-emerald-950/50 sm:px-6 ${
          isFeather ? '' : 'animate-overlay-enter'
        }`}
      >
        <div className="mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white ${
                isFeather ? '' : 'animate-pulse'
              }`}
            >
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
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDecline}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/60 whitespace-nowrap"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              Decline
            </button>
            <button
              type="button"
              onClick={onAccept}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap"
            >
              {isVideo ? <Video className="h-3.5 w-3.5" /> : <Phone className="h-3.5 w-3.5" />}
              Accept
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isVideoCall = session.callType === 'video';
  const hasRemoteVideoTrack = Boolean(
    remoteStream && remoteStream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const hasLocalVideoTrack = Boolean(
    localStream && localStream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const statusLabel =
    session.status === 'outgoing'
      ? 'Calling...'
      : session.status === 'connecting'
      ? 'Connecting...'
      : formatDuration(elapsedSeconds);
  const initials = session.peerName.slice(0, 2).toUpperCase();

  return (
    <>
      <audio ref={remoteAudioRef} autoPlay playsInline className="sr-only pointer-events-none" />

      {isMinimized ? (
        <div
          role="region"
          aria-label="Active call bar"
          className="fixed bottom-5 right-5 z-50 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          {isVideoCall && (
            <div className="relative aspect-video w-full bg-slate-950">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {!hasRemoteVideoTrack && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                  {statusLabel}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 px-3.5 py-3">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {session.peerName}
              </p>
              <p className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 tabular-nums">
                {isVideoCall ? 'Video' : 'Voice'} · {statusLabel}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                  isMuted
                    ? 'border-red-300 bg-red-50 text-red-600 dark:border-red-800 dark:bg-red-950/60 dark:text-red-400'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setIsMinimized(false)}
                aria-label="Expand call view"
                title="Expand call view (F11 for fullscreen)"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onEndCall}
                aria-label="End call"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-white transition-colors hover:bg-red-700"
              >
                <PhoneOff className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${isVideoCall ? 'Video' : 'Voice'} call with ${session.peerName}`}
          className={`fixed inset-0 z-50 flex flex-col overflow-hidden bg-slate-950 text-white ${
            isFeather ? '' : 'animate-overlay-enter'
          }`}
        >
          {/* Ambient radial glow only in Smooth/Standard mode */}
          {!isFeather && (
            <div
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(37,99,235,0.2),transparent_60%)]"
              aria-hidden="true"
            />
          )}

          {/* Top Call HUD */}
          <header className="relative z-10 flex shrink-0 items-center justify-between gap-4 px-5 py-4 sm:px-8">
            <div className="flex min-w-0 items-center gap-3.5">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/15 text-xs font-semibold tracking-wide text-white ${
                  isFeather ? 'bg-slate-900' : 'bg-white/10 backdrop-blur-md'
                }`}
              >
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
                        : isFeather
                        ? 'bg-amber-400'
                        : 'animate-pulse bg-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {isVideoCall ? 'Video Call' : 'Voice Call'} · {statusLabel}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onToggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen (F11)' : 'Enter fullscreen (F11)'}
                title={isFullscreen ? 'Exit fullscreen (F11)' : 'Enter fullscreen (F11)'}
                className={`inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap ${
                  isFeather
                    ? 'bg-slate-900 hover:bg-slate-800'
                    : 'bg-white/10 backdrop-blur-md hover:bg-white/20'
                }`}
              >
                {isFullscreen ? (
                  <Shrink className="h-3.5 w-3.5" />
                ) : (
                  <Expand className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                </span>
                <kbd className="hidden rounded border border-white/20 bg-black/30 px-1 py-0.5 font-mono text-[10px] text-slate-300 md:inline">
                  F11
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                className={`inline-flex items-center gap-2 rounded-xl border border-white/15 px-3.5 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap ${
                  isFeather
                    ? 'bg-slate-900 hover:bg-slate-800'
                    : 'bg-white/10 backdrop-blur-md hover:bg-white/20'
                }`}
                title="Minimize call to continue chatting"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Minimize</span>
              </button>
            </div>
          </header>

          {/* Main Stage */}
          <main className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-4 pb-2 pt-1 sm:px-8">
            {isVideoCall ? (
              <div className="relative h-full w-full max-w-6xl overflow-hidden rounded-3xl border border-white/10 bg-slate-900 shadow-2xl">
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />

                {!hasRemoteVideoTrack && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/85 px-6 text-center">
                    <div className="relative flex h-24 w-24 items-center justify-center rounded-3xl border border-white/15 bg-white/5 text-2xl font-bold text-white">
                      {session.status !== 'connected' && (
                        <span
                          className={`absolute -inset-3 rounded-3xl border border-blue-500/35 ${
                            isFeather ? '' : 'animate-ping'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      {initials}
                    </div>
                    <p className="mt-5 text-lg font-semibold text-white">{session.peerName}</p>
                    <p className="mt-1.5 font-mono text-xs text-slate-400 tabular-nums">
                      {session.status === 'connected'
                        ? 'Peer camera is off or audio-only'
                        : statusLabel}
                    </p>
                  </div>
                )}

                {/* Corner Picture-in-Picture Local Video Preview */}
                <div className="absolute bottom-4 right-4 aspect-video w-36 overflow-hidden rounded-2xl border border-white/20 bg-slate-950 shadow-2xl sm:bottom-5 sm:right-5 sm:w-52">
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
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-slate-900 text-slate-400">
                      <VideoOff className="h-4 w-4" />
                      <span className="text-[11px] font-medium">Camera off</span>
                    </div>
                  )}
                  <span className="absolute bottom-2 left-2.5 text-[11px] font-medium text-white/80 drop-shadow">
                    You
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center px-6 text-center">
                <div className="relative flex items-center justify-center">
                  {session.status === 'outgoing' && (
                    <span
                      className={`absolute -inset-5 rounded-full border border-emerald-400/35 ${
                        isFeather ? '' : 'animate-ping'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  {session.status === 'connected' && (
                    <span
                      className="absolute -inset-4 rounded-full border border-emerald-400/25 bg-emerald-500/5"
                      aria-hidden="true"
                    />
                  )}
                  <div
                    className={`relative flex h-32 w-32 items-center justify-center rounded-full border border-white/15 text-3xl font-bold tracking-tight text-white shadow-2xl ${
                      isFeather ? 'bg-slate-900' : 'bg-white/10 backdrop-blur-md'
                    }`}
                  >
                    {initials}
                  </div>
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
              </div>
            )}

            {/* Live In-Call Reactions Overlay */}
            {callReactions.length > 0 && (
              <div
                aria-live="polite"
                className="pointer-events-none absolute inset-0 overflow-hidden"
              >
                {isFeather ? (
                  <div className="absolute bottom-4 left-4 flex flex-wrap gap-2">
                    {callReactions.map((reaction) => (
                      <div
                        key={reaction.id}
                        className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900 px-3 py-1.5 text-sm text-white"
                      >
                        <span className="text-lg leading-none">{reaction.emoji}</span>
                        <span className="text-xs font-medium text-slate-200">
                          {reaction.senderName}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  callReactions.map((reaction) => (
                    <div
                      key={reaction.id}
                      style={{ left: `${18 + reaction.lane * 15}%` }}
                      className="animate-call-reaction absolute bottom-8 flex flex-col items-center gap-1"
                    >
                      <span className="text-4xl drop-shadow-lg">{reaction.emoji}</span>
                      <span className="rounded-lg bg-slate-950/75 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                        {reaction.senderName}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </main>

          {/* Bottom Controls Dock */}
          <footer className="relative z-20 flex shrink-0 justify-center px-4 pb-6 pt-3">
            <div
              className={`relative flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-white/15 px-3.5 py-2.5 shadow-2xl sm:gap-3 sm:px-4 sm:py-3 ${
                isFeather ? 'bg-slate-900' : 'bg-slate-900/80 backdrop-blur-xl'
              }`}
            >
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
                  <div
                    role="dialog"
                    aria-label="Audio and video input devices"
                    className={`absolute bottom-14 left-1/2 z-30 w-72 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-2xl border border-white/15 p-3.5 text-left shadow-2xl ${
                      isFeather ? 'bg-slate-900' : 'bg-slate-900/95 backdrop-blur-xl'
                    }`}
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
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Call Reactions Popover */}
              <div className="relative" data-call-reactions-popover>
                <button
                  type="button"
                  onClick={() => {
                    setIsReactionTrayOpen((prev) => !prev);
                    setIsDeviceMenuOpen(false);
                  }}
                  aria-expanded={isReactionTrayOpen}
                  aria-haspopup="menu"
                  aria-label="Send reaction in call"
                  className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-4 ${
                    isReactionTrayOpen
                      ? 'border-blue-400/60 bg-blue-500/25 text-white'
                      : 'border-white/10 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  <SmilePlus className="h-4 w-4" />
                  <span>React</span>
                </button>

                {isReactionTrayOpen && (
                  <div
                    role="menu"
                    aria-label="Choose a call reaction"
                    className={`absolute bottom-14 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-white/15 p-2 shadow-2xl ${
                      isFeather ? 'bg-slate-900' : 'bg-slate-900/95 backdrop-blur-xl'
                    }`}
                  >
                    {CALL_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        role="menuitem"
                        onClick={() => onSendReaction(emoji)}
                        className={`flex h-9 w-9 items-center justify-center rounded-xl text-lg ${
                          isFeather
                            ? 'hover:bg-white/15'
                            : 'transition-transform hover:scale-115 hover:bg-white/15'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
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
        </div>
      )}
    </>
  );
}
