import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import type { CallSession } from '../types/chat';

interface CallOverlayProps {
  session: CallSession;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isCameraOff: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onEndCall: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function CallOverlay({
  session,
  localStream,
  remoteStream,
  isMuted,
  isCameraOff,
  onAccept,
  onDecline,
  onEndCall,
  onToggleMute,
  onToggleCamera,
}: CallOverlayProps) {
  const [isMinimized, setIsMinimized] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setIsMinimized(false);
    setElapsedSeconds(0);
  }, [session.callId]);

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
      if (remoteStream) {
        remoteAudioRef.current.play().catch(() => {});
      }
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
      if (remoteStream) {
        remoteVideoRef.current.play().catch(() => {});
      }
    }
  }, [remoteStream, isMinimized, session.callType, session.status]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
      if (localStream) {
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
        className="shrink-0 border-b border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900/70 dark:bg-emerald-950/50 sm:px-6"
      >
        <div className="mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white animate-pulse">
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
  const hasRemoteVideoTrack = Boolean(remoteStream && remoteStream.getVideoTracks().length > 0);
  const statusLabel =
    session.status === 'outgoing'
      ? 'Calling...'
      : session.status === 'connecting'
      ? 'Connecting...'
      : formatDuration(elapsedSeconds);
  const initials = session.peerName.slice(0, 2).toUpperCase();

  return (
    <>
      {/* Persistent hidden audio element so remote audio continues smoothly even when minimized */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
        >
          <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 text-white shadow-2xl">
            {/* Call Top Bar */}
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-xs font-semibold text-slate-200">
                  {initials}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-sm font-semibold text-white">
                      {session.peerName}
                    </h2>
                    <span className="font-mono text-xs text-slate-400">{session.peerCode}</span>
                  </div>
                  <p className="font-mono text-xs text-emerald-400 tabular-nums">
                    {isVideoCall ? 'Video Call' : 'Voice Call'} · {statusLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
                title="Minimize call to continue chatting"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Minimize</span>
              </button>
            </div>

            {/* Stage */}
            {isVideoCall ? (
              <div className="relative aspect-video w-full bg-slate-950">
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />

                {(!hasRemoteVideoTrack || session.status !== 'connected') && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 text-center">
                    <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-slate-800 text-xl font-bold text-slate-200">
                      {initials}
                    </div>
                    <p className="mt-3 text-sm font-semibold text-white">{session.peerName}</p>
                    <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
                      {statusLabel}
                    </p>
                  </div>
                )}

                {/* Local Video Picture-in-Picture */}
                <div className="absolute bottom-4 right-4 aspect-video w-32 overflow-hidden rounded-xl border border-white/20 bg-slate-900 shadow-lg sm:w-44">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`h-full w-full -scale-x-100 object-cover ${
                      isCameraOff ? 'opacity-0' : 'opacity-100'
                    }`}
                  />
                  {isCameraOff && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-slate-400">
                      <VideoOff className="h-4 w-4" />
                      <span className="text-[11px]">Camera off</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <div
                  className={`flex h-24 w-24 items-center justify-center rounded-3xl bg-slate-800 text-2xl font-bold text-white ${
                    session.status === 'outgoing' ? 'animate-pulse ring-4 ring-emerald-500/30' : ''
                  }`}
                >
                  {initials}
                </div>
                <p className="mt-4 text-lg font-semibold text-white">{session.peerName}</p>
                <p className="mt-1 font-mono text-xs text-slate-400">{session.peerCode}</p>
                <p className="mt-2 font-mono text-sm text-emerald-400 tabular-nums">
                  {statusLabel}
                </p>
              </div>
            )}

            {/* Controls Bar */}
            <div className="flex items-center justify-center gap-3 border-t border-slate-800 bg-slate-900/95 px-6 py-4">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors ${
                  isMuted
                    ? 'border-red-500/60 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                    : 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                }`}
              >
                {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{isMuted ? 'Unmute' : 'Mute'}</span>
              </button>

              {isVideoCall && (
                <button
                  type="button"
                  onClick={onToggleCamera}
                  aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors ${
                    isCameraOff
                      ? 'border-red-500/60 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                      : 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                  }`}
                >
                  {isCameraOff ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                  <span>{isCameraOff ? 'Camera On' : 'Camera Off'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onEndCall}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-red-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
              >
                <PhoneOff className="h-4 w-4" />
                <span>End Call</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
