import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { unlockCallAudioPlayback } from '../lib/callAudio';
import { createMessageId } from '../lib/friendCode';
import { createCropPipeline, type CropPipeline, type ScreenRegion } from '../lib/screenCrop';
import type { ChatTransport } from '../lib/transport';
import type {
  CallReaction,
  CallSession,
  CallType,
  ServerOutboundEvent,
  UserProfile,
} from '../types/chat';

const RTC_CONFIGURATION: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const OUTGOING_RING_TIMEOUT_MS = 45000;

export type ScreenShareQuality = 'balanced' | 'text' | 'motion' | 'saver';

interface ScreenSharePreset {
  label: string;
  description: string;
  width: number;
  height: number;
  frameRate: number;
  maxBitrate: number;
  contentHint: 'detail' | 'motion' | 'text' | '';
}

export const SCREEN_SHARE_PRESETS: Record<ScreenShareQuality, ScreenSharePreset> = {
  balanced: {
    label: 'Balanced',
    description: '1080p · 15 fps',
    width: 1920,
    height: 1080,
    frameRate: 15,
    maxBitrate: 2_500_000,
    contentHint: 'detail',
  },
  text: {
    label: 'Sharp text',
    description: '1080p · 8 fps · docs & code',
    width: 1920,
    height: 1080,
    frameRate: 8,
    maxBitrate: 2_000_000,
    contentHint: 'text',
  },
  motion: {
    label: 'Smooth motion',
    description: '720p · 30 fps · video & games',
    width: 1280,
    height: 720,
    frameRate: 30,
    maxBitrate: 3_000_000,
    contentHint: 'motion',
  },
  saver: {
    label: 'Data saver',
    description: '540p · 10 fps',
    width: 960,
    height: 540,
    frameRate: 10,
    maxBitrate: 600_000,
    contentHint: 'detail',
  },
};

export type ScreenShareSource = 'screen' | 'window' | 'tab' | 'custom';
export type ScreenShareSurface = 'monitor' | 'window' | 'browser';

export interface ScreenShareStartOptions {
  source?: ScreenShareSource;
  audio?: boolean;
}

export const SCREEN_SHARE_SOURCES: Record<
  ScreenShareSource,
  { label: string; description: string; displaySurface?: ScreenShareSurface }
> = {
  screen: { label: 'Entire screen', description: 'Everything on one display', displaySurface: 'monitor' },
  window: { label: 'Application window', description: 'Just one app', displaySurface: 'window' },
  tab: { label: 'Browser tab', description: 'One tab (best for tab audio)', displaySurface: 'browser' },
  custom: { label: 'Custom area', description: 'Draw a box around part of a screen', displaySurface: 'monitor' },
};

export const SCREEN_SURFACE_LABELS: Record<ScreenShareSurface, string> = {
  monitor: 'Entire screen',
  window: 'Application window',
  browser: 'Browser tab',
};

export interface ScreenShareControls {
  /** Whether this browser exposes getDisplayMedia (desktop browsers, mostly). */
  isSupported: boolean;
  /** True once your screen is actually being sent to the peer. */
  isSharing: boolean;
  /** True while the browser's screen picker or the custom-area selector is open. */
  isStarting: boolean;
  isPaused: boolean;
  /** True while the other participant is sharing their screen to us. */
  peerSharing: boolean;
  /** True while the peer has paused their share (their last frame stays on screen). */
  peerPaused: boolean;
  /** Local-only preview of exactly what is being sent (after any area crop). */
  stream: MediaStream | null;
  /** The full, uncropped capture (used by the area selector). */
  sourceStream: MediaStream | null;
  quality: ScreenShareQuality;
  /** Source chosen in the options menu. */
  source: ScreenShareSource;
  /** Whether the options menu asks the picker to include system audio. */
  wantsAudio: boolean;
  /** What the browser actually captured, when it reports it. */
  surface: ScreenShareSurface | null;
  region: ScreenRegion | null;
  /** The captured source carries an audio track. */
  audioAvailable: boolean;
  /** System audio is being sent to the peer right now. */
  audioOn: boolean;
  isSelectingArea: boolean;
  start: (options?: ScreenShareStartOptions) => Promise<void>;
  stop: () => void;
  togglePause: () => void;
  setQuality: (quality: ScreenShareQuality) => void;
  setSource: (source: ScreenShareSource) => void;
  setWantsAudio: (value: boolean) => void;
  toggleAudio: () => void;
  openAreaPicker: () => void;
  closeAreaPicker: () => void;
  /** Applies a crop (fractions of the source) or null for the full capture. */
  setRegion: (region: ScreenRegion | null) => void;
}

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  sampleRate: 48000,
};

function buildVideoConstraints(deviceId?: string): MediaTrackConstraints {
  const base: MediaTrackConstraints = {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    facingMode: 'user',
  };
  if (deviceId) {
    base.deviceId = { exact: deviceId };
  }
  return base;
}

function boostOpusSdp(sdp?: string): string | undefined {
  if (!sdp) return sdp;
  const eol = sdp.includes('\r\n') ? '\r\n' : '\n';
  const lines = sdp.split(/\r?\n/);
  const opusPayloadTypes = new Set<string>();

  for (const line of lines) {
    const match = /^a=rtpmap:(\d+)\s+opus\/48000(?:\/\d+)?/i.exec(line);
    if (match) {
      opusPayloadTypes.add(match[1]);
    }
  }

  if (opusPayloadTypes.size === 0) return sdp;

  const updatedFmtp = new Set<string>();
  const nextLines: string[] = [];

  for (const line of lines) {
    const fmtpMatch = /^a=fmtp:(\d+)\s*(.*)$/i.exec(line);
    if (fmtpMatch && opusPayloadTypes.has(fmtpMatch[1])) {
      const pt = fmtpMatch[1];
      updatedFmtp.add(pt);
      const params = fmtpMatch[2]
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .filter(
          (part) =>
            !/^maxaveragebitrate=/i.test(part) && !/^useinbandfec=/i.test(part)
        );
      params.push('maxaveragebitrate=64000', 'useinbandfec=1');
      nextLines.push(`a=fmtp:${pt} ${params.join(';')}`);
      continue;
    }
    nextLines.push(line);
  }

  for (const pt of opusPayloadTypes) {
    if (updatedFmtp.has(pt)) continue;
    const rtpmapIdx = nextLines.findIndex((line) =>
      new RegExp(`^a=rtpmap:${pt}\\s+opus\\/48000`, 'i').test(line)
    );
    if (rtpmapIdx !== -1) {
      nextLines.splice(
        rtpmapIdx + 1,
        0,
        `a=fmtp:${pt} maxaveragebitrate=64000;useinbandfec=1`
      );
    }
  }

  return nextLines.join(eol);
}

async function applyLocalDescriptionWithOpusBoost(
  pc: RTCPeerConnection,
  description: RTCSessionDescriptionInit
): Promise<RTCSessionDescriptionInit> {
  const boostedSdp = boostOpusSdp(description.sdp);
  const boostedDesc: RTCSessionDescriptionInit = {
    type: description.type,
    sdp: boostedSdp,
  };
  try {
    await pc.setLocalDescription(boostedDesc);
  } catch {
    await pc.setLocalDescription(description);
  }
  const finalSdp = boostOpusSdp(
    pc.localDescription?.sdp ?? boostedSdp ?? description.sdp
  );
  return {
    type: pc.localDescription?.type ?? description.type,
    sdp: finalSdp,
  };
}

export interface RecordedCallSummary {
  callId: string;
  peerCode: string;
  peerName: string;
  callType: CallType;
  direction: 'outgoing' | 'incoming';
  durationSec: number;
  endedAt: number;
  endedBy: 'self' | 'peer' | 'error';
}

export function formatCallDurationClock(totalSeconds: number): string {
  const safeSec = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);
  const secs = safeSec % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

interface UseCallManagerOptions {
  profile: UserProfile | null;
  transportRef: MutableRefObject<ChatTransport | null>;
  onCallRecorded?: (summary: RecordedCallSummary) => void;
}

export function useCallManager({
  profile,
  transportRef,
  onCallRecorded,
}: UseCallManagerOptions) {
  const [callSession, setCallSession] = useState<CallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [callNotice, setCallNotice] = useState<string | null>(null);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState('');
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState('');
  const [callReactions, setCallReactions] = useState<CallReaction[]>([]);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [isScreenPaused, setIsScreenPaused] = useState(false);
  const [peerScreenSharing, setPeerScreenSharing] = useState(false);
  const [peerScreenPaused, setPeerScreenPaused] = useState(false);
  const [isScreenStarting, setIsScreenStarting] = useState(false);
  const [screenOutStream, setScreenOutStream] = useState<MediaStream | null>(null);
  const [screenSourceStream, setScreenSourceStream] = useState<MediaStream | null>(null);
  const [screenSourceMode, setScreenSourceMode] = useState<ScreenShareSource>('screen');
  const [screenWantsAudio, setScreenWantsAudio] = useState(false);
  const [screenSurface, setScreenSurface] = useState<ScreenShareSurface | null>(null);
  const [screenRegion, setScreenRegionState] = useState<ScreenRegion | null>(null);
  const [screenAudioAvailable, setScreenAudioAvailable] = useState(false);
  const [screenAudioOn, setScreenAudioOn] = useState(false);
  const [isSelectingArea, setIsSelectingArea] = useState(false);
  const [screenQuality, setScreenQualityState] = useState<ScreenShareQuality>('balanced');

  const profileRef = useRef<UserProfile | null>(profile);
  const callSessionRef = useRef<CallSession | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const isMutedRef = useRef(false);
  const isCameraOffRef = useRef(false);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingRenegotiationRef = useRef(false);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenQualityRef = useRef<ScreenShareQuality>('balanced');
  const screenStartingRef = useRef(false);
  const isScreenPausedRef = useRef(false);
  const screenOutTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenCropRef = useRef<CropPipeline | null>(null);
  const screenAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenAudioSenderRef = useRef<RTCRtpSender | null>(null);
  const screenAudioOnRef = useRef(false);
  const screenOutgoingRef = useRef(false);
  const screenSourceModeRef = useRef<ScreenShareSource>('screen');
  const screenWantsAudioRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);
  const ringTimerRef = useRef<number | null>(null);
  const reactionTimersRef = useRef<Record<string, number>>({});
  const reactionLaneRef = useRef(0);
  const onCallRecordedRef = useRef(onCallRecorded);
  const recordedCallIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    onCallRecordedRef.current = onCallRecorded;
  }, [onCallRecorded]);

  const recordFinishedCall = useCallback(
    (active: CallSession | null, endedBy: 'self' | 'peer' | 'error'): number | null => {
      if (!active || !active.startedAt || recordedCallIdsRef.current.has(active.callId)) {
        return null;
      }
      recordedCallIdsRef.current.add(active.callId);
      const endedAt = Date.now();
      const durationSec = Math.max(0, Math.round((endedAt - active.startedAt) / 1000));
      onCallRecordedRef.current?.({
        callId: active.callId,
        peerCode: active.peerCode,
        peerName: active.peerName,
        callType: active.callType,
        direction: active.direction,
        durationSec,
        endedAt,
        endedBy,
      });
      return durationSec;
    },
    []
  );

  const clearRingTimer = useCallback(() => {
    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
  }, []);

  const clearAllReactions = useCallback(() => {
    Object.values(reactionTimersRef.current).forEach((timerId) => {
      window.clearTimeout(timerId);
    });
    reactionTimersRef.current = {};
    setCallReactions([]);
  }, []);

  const showNotice = useCallback((message: string) => {
    setCallNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setCallNotice(null);
      noticeTimerRef.current = null;
    }, 5000);
  }, []);

  const dismissNotice = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setCallNotice(null);
  }, []);

  const updateSession = useCallback(
    (next: CallSession | null) => {
      callSessionRef.current = next;
      setCallSession(next);
      if (!next || next.status !== 'outgoing') {
        clearRingTimer();
      }
    },
    [clearRingTimer]
  );

  const refreshMediaDevices = useCallback(async (streamOverride?: MediaStream | null) => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const cams = devices.filter((d) => d.kind === 'videoinput');
      setAudioInputs(mics);
      setVideoInputs(cams);

      const stream = streamOverride ?? localStreamRef.current;
      const activeAudioId = stream?.getAudioTracks()[0]?.getSettings().deviceId;
      const activeVideoId = stream?.getVideoTracks()[0]?.getSettings().deviceId;

      if (activeAudioId) {
        setSelectedAudioDeviceId(activeAudioId);
      } else if (mics.length > 0) {
        setSelectedAudioDeviceId((prev) =>
          prev && mics.some((m) => m.deviceId === prev) ? prev : mics[0].deviceId
        );
      }

      if (activeVideoId) {
        setSelectedVideoDeviceId(activeVideoId);
      } else if (cams.length > 0) {
        setSelectedVideoDeviceId((prev) =>
          prev && cams.some((c) => c.deviceId === prev) ? prev : cams[0].deviceId
        );
      }
    } catch {
      // Ignore enumeration failures
    }
  }, []);

  useEffect(() => {
    if (!callSession) return;
    void refreshMediaDevices();
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const handleDeviceChange = () => {
      void refreshMediaDevices();
    };
    mediaDevices.addEventListener('devicechange', handleDeviceChange);
    return () => {
      mediaDevices.removeEventListener('devicechange', handleDeviceChange);
    };
  }, [callSession, refreshMediaDevices]);

  /** Stops the screen capture and drops every local reference to it. Does not touch the peer connection. */
  const releaseScreenCapture = useCallback(() => {
    const display = screenStreamRef.current;
    screenStreamRef.current = null;
    display?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    screenCropRef.current?.destroy();
    screenCropRef.current = null;
    screenOutTrackRef.current = null;
    screenAudioTrackRef.current = null;
    screenAudioOnRef.current = false;
    screenOutgoingRef.current = false;
    screenStartingRef.current = false;
    isScreenPausedRef.current = false;
    setScreenStream(null);
    setScreenOutStream(null);
    setScreenSourceStream(null);
    setScreenSurface(null);
    setScreenRegionState(null);
    setScreenAudioAvailable(false);
    setScreenAudioOn(false);
    setIsSelectingArea(false);
    setIsScreenStarting(false);
    setIsScreenPaused(false);
  }, []);

  const cleanupCallResources = useCallback(() => {
    clearRingTimer();
    clearAllReactions();

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }

    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((track) => track.stop());
      remoteStreamRef.current = null;
    }

    releaseScreenCapture();
    screenAudioSenderRef.current = null;
    setPeerScreenSharing(false);
    setPeerScreenPaused(false);

    pendingIceRef.current = [];
    pendingRenegotiationRef.current = false;
    isMutedRef.current = false;
    isCameraOffRef.current = false;
    setLocalStream(null);
    setRemoteStream(null);
    setIsMuted(false);
    setIsCameraOff(false);
    updateSession(null);
  }, [clearAllReactions, clearRingTimer, releaseScreenCapture, updateSession]);

  const pushReaction = useCallback((emoji: string, senderName: string, isSelf: boolean) => {
    const id = createMessageId();
    const lane = reactionLaneRef.current % 5;
    reactionLaneRef.current += 1;
    const maxReactions = 10;
    const lifetimeMs = 2200;

    setCallReactions((prev) => {
      const next = [...prev, { id, emoji, senderName, isSelf, lane }];
      return next.length > maxReactions ? next.slice(next.length - maxReactions) : next;
    });

    reactionTimersRef.current[id] = window.setTimeout(() => {
      delete reactionTimersRef.current[id];
      setCallReactions((prev) => prev.filter((item) => item.id !== id));
    }, lifetimeMs);
  }, []);

  const createPeerConnection = useCallback(
    (callId: string, peerCode: string, callType: CallType, stream: MediaStream) => {
      const pc = new RTCPeerConnection(RTC_CONFIGURATION);
      pcRef.current = pc;

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      if (stream.getAudioTracks().length === 0) {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }
      if (callType === 'video' && stream.getVideoTracks().length === 0) {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }

      const inbound = new MediaStream();
      remoteStreamRef.current = inbound;
      setRemoteStream(inbound);

      const markConnectedIfReady = (forceMediaReady = false) => {
        const active = callSessionRef.current;
        if (!active || active.callId !== callId) return;

        const isIceReady =
          pc.connectionState === 'connected' ||
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed';

        if (isIceReady || (forceMediaReady && pc.iceConnectionState !== 'failed')) {
          if (active.status !== 'connected') {
            updateSession({
              ...active,
              status: 'connected',
              startedAt: active.startedAt ?? Date.now(),
            });
          }
        } else if (
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed' ||
          pc.iceConnectionState === 'failed'
        ) {
          if (pc.connectionState !== 'closed') {
            const me = profileRef.current;
            if (me) {
              transportRef.current?.send({
                type: 'call_end',
                callId,
                fromCode: me.code,
                toCode: peerCode,
                reason: 'error',
              });
            }
            const recordedSec = recordFinishedCall(active, 'error');
            showNotice(
              recordedSec !== null
                ? `Call connection lost · Call time ${formatCallDurationClock(recordedSec)}`
                : 'Call connection failed. Please try again.'
            );
          }
          cleanupCallResources();
        }
      };

      pc.ontrack = (ev) => {
        const targetStream = remoteStreamRef.current ?? new MediaStream();
        let added = false;
        if (ev.streams && ev.streams[0]) {
          ev.streams[0].getTracks().forEach((track) => {
            if (!targetStream.getTracks().some((t) => t.id === track.id)) {
              targetStream.addTrack(track);
              added = true;
            }
          });
        } else if (!targetStream.getTracks().some((t) => t.id === ev.track.id)) {
          targetStream.addTrack(ev.track);
          added = true;
        }

        const emitRemoteSnapshot = () => {
          const base = remoteStreamRef.current;
          if (!base) return;
          const liveTracks = base.getTracks().filter((track) => track.readyState !== 'ended');
          const next = new MediaStream(liveTracks);
          remoteStreamRef.current = next;
          setRemoteStream(next);
        };

        if (added) {
          emitRemoteSnapshot();
        }

        ev.track.onunmute = () => {
          emitRemoteSnapshot();
          markConnectedIfReady(true);
        };
        ev.track.onmute = () => {
          emitRemoteSnapshot();
        };
        ev.track.onended = () => {
          emitRemoteSnapshot();
        };
        if (!ev.track.muted) {
          markConnectedIfReady(true);
        } else {
          markConnectedIfReady(false);
        }
      };

      pc.onicecandidate = (ev) => {
        const me = profileRef.current;
        if (!ev.candidate || !me) return;
        transportRef.current?.send({
          type: 'call_signal',
          callId,
          fromCode: me.code,
          toCode: peerCode,
          signal: {
            kind: 'ice',
            candidate: ev.candidate.toJSON(),
          },
        });
      };

      pc.onconnectionstatechange = () => markConnectedIfReady(false);
      pc.oniceconnectionstatechange = () => markConnectedIfReady(false);

      return pc;
    },
    [cleanupCallResources, showNotice, transportRef, updateSession]
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = [...pendingIceRef.current];
    pendingIceRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }, []);

  const acquireMedia = useCallback(
    async (callType: CallType): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        showNotice('Voice and video calls are not supported in this browser.');
        return null;
      }

      if (callType === 'voice') {
        try {
          let stream: MediaStream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: AUDIO_CONSTRAINTS,
              video: false,
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          }
          stream.getAudioTracks().forEach((track) => {
            track.enabled = true;
          });
          localStreamRef.current = stream;
          isMutedRef.current = false;
          isCameraOffRef.current = false;
          setLocalStream(stream);
          setIsMuted(false);
          setIsCameraOff(false);
          void refreshMediaDevices(stream);
          return stream;
        } catch {
          showNotice('Microphone access was denied or unavailable.');
          return null;
        }
      }

      const videoConstraints = buildVideoConstraints();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: videoConstraints,
        });
        stream.getAudioTracks().forEach((track) => {
          track.enabled = true;
        });
        localStreamRef.current = stream;
        isMutedRef.current = false;
        isCameraOffRef.current = false;
        setLocalStream(stream);
        setIsMuted(false);
        setIsCameraOff(false);
        void refreshMediaDevices(stream);
        return stream;
      } catch {
        try {
          const fallbackVideoStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: true,
          });
          fallbackVideoStream.getAudioTracks().forEach((track) => {
            track.enabled = true;
          });
          localStreamRef.current = fallbackVideoStream;
          isMutedRef.current = false;
          isCameraOffRef.current = false;
          setLocalStream(fallbackVideoStream);
          setIsMuted(false);
          setIsCameraOff(false);
          void refreshMediaDevices(fallbackVideoStream);
          return fallbackVideoStream;
        } catch {
          try {
            const audioOnlyStream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: false,
            });
            localStreamRef.current = audioOnlyStream;
            isMutedRef.current = false;
            isCameraOffRef.current = true;
            setLocalStream(audioOnlyStream);
            setIsMuted(false);
            setIsCameraOff(true);
            void refreshMediaDevices(audioOnlyStream);
            showNotice('Camera is unavailable or in use — joined with audio only.');
            return audioOnlyStream;
          } catch {
            showNotice('Camera and microphone access were denied or unavailable.');
            return null;
          }
        }
      }
    },
    [refreshMediaDevices, showNotice]
  );

  const startCall = useCallback(
    async (peerCode: string, peerName: string, callType: CallType) => {
      const me = profileRef.current;
      if (!me) return;
      if (callSessionRef.current) {
        showNotice('You are already in a call.');
        return;
      }

      dismissNotice();
      unlockCallAudioPlayback();
      const stream = await acquireMedia(callType);
      if (!stream) return;

      if (!profileRef.current || callSessionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        if (localStreamRef.current === stream) {
          localStreamRef.current = null;
          setLocalStream(null);
        }
        return;
      }

      const callId = createMessageId();
      const session: CallSession = {
        callId,
        peerCode,
        peerName,
        callType,
        direction: 'outgoing',
        status: 'outgoing',
        startedAt: null,
      };
      updateSession(session);

      ringTimerRef.current = window.setTimeout(() => {
        const current = callSessionRef.current;
        const currentMe = profileRef.current;
        if (current && current.callId === callId && current.status === 'outgoing' && currentMe) {
          transportRef.current?.send({
            type: 'call_end',
            callId,
            fromCode: currentMe.code,
            toCode: current.peerCode,
            reason: 'cancel',
          });
          cleanupCallResources();
          showNotice(`No answer from ${current.peerName}.`);
        }
      }, OUTGOING_RING_TIMEOUT_MS);

      transportRef.current?.send({
        type: 'call_invite',
        callId,
        callType,
        fromCode: me.code,
        fromName: me.name,
        toCode: peerCode,
        timestamp: Date.now(),
      });
    },
    [acquireMedia, cleanupCallResources, dismissNotice, showNotice, transportRef, updateSession]
  );

  const acceptIncomingCall = useCallback(async () => {
    const me = profileRef.current;
    const active = callSessionRef.current;
    if (!me || !active || active.status !== 'incoming') return;

    unlockCallAudioPlayback();
    const stream = await acquireMedia(active.callType);
    if (callSessionRef.current?.callId !== active.callId || !profileRef.current) {
      stream?.getTracks().forEach((track) => track.stop());
      if (stream && localStreamRef.current === stream) {
        localStreamRef.current = null;
        setLocalStream(null);
      }
      return;
    }

    if (!stream) {
      transportRef.current?.send({
        type: 'call_response',
        callId: active.callId,
        fromCode: me.code,
        fromName: me.name,
        toCode: active.peerCode,
        accepted: false,
        reason: 'declined',
      });
      cleanupCallResources();
      return;
    }

    createPeerConnection(active.callId, active.peerCode, active.callType, stream);
    updateSession({
      ...active,
      status: 'connecting',
    });

    transportRef.current?.send({
      type: 'call_response',
      callId: active.callId,
      fromCode: me.code,
      fromName: me.name,
      toCode: active.peerCode,
      accepted: true,
    });
  }, [acquireMedia, cleanupCallResources, createPeerConnection, transportRef, updateSession]);

  const declineIncomingCall = useCallback(() => {
    const me = profileRef.current;
    const active = callSessionRef.current;
    if (!me || !active || active.status !== 'incoming') return;

    transportRef.current?.send({
      type: 'call_response',
      callId: active.callId,
      fromCode: me.code,
      fromName: me.name,
      toCode: active.peerCode,
      accepted: false,
      reason: 'declined',
    });
    cleanupCallResources();
  }, [cleanupCallResources, transportRef]);

  const endCall = useCallback(
    (notifyPeer = true) => {
      const me = profileRef.current;
      const active = callSessionRef.current;
      const recordedSec = recordFinishedCall(active, 'self');
      if (notifyPeer && me && active) {
        transportRef.current?.send({
          type: 'call_end',
          callId: active.callId,
          fromCode: me.code,
          toCode: active.peerCode,
          reason: active.status === 'outgoing' ? 'cancel' : 'hangup',
        });
      }
      cleanupCallResources();
      if (active && recordedSec !== null) {
        const label = active.callType === 'video' ? 'Video' : 'Voice';
        showNotice(
          `${label} call with ${active.peerName} ended · Call time ${formatCallDurationClock(recordedSec)}`
        );
      }
    },
    [cleanupCallResources, recordFinishedCall, showNotice, transportRef]
  );

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return;
    const nextMuted = audioTracks.every((t) => t.enabled);
    audioTracks.forEach((t) => {
      t.enabled = !nextMuted;
    });
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
  }, []);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const videoTracks = stream.getVideoTracks();
    if (videoTracks.length === 0) {
      showNotice('No camera stream is active on this device.');
      return;
    }
    const nextOff = videoTracks.every((t) => t.enabled);
    videoTracks.forEach((t) => {
      t.enabled = !nextOff;
    });
    isCameraOffRef.current = nextOff;
    setIsCameraOff(nextOff);
  }, [showNotice]);

  const sendRenegotiationOffer = useCallback(async () => {
    const pc = pcRef.current;
    const active = callSessionRef.current;
    const me = profileRef.current;
    if (!pc || !active || !me) return;
    if (pc.signalingState !== 'stable') {
      pendingRenegotiationRef.current = true;
      return;
    }
    pendingRenegotiationRef.current = false;
    try {
      const offer = await pc.createOffer();
      const sdpPayload = await applyLocalDescriptionWithOpusBoost(pc, offer);
      transportRef.current?.send({
        type: 'call_signal',
        callId: active.callId,
        fromCode: me.code,
        toCode: active.peerCode,
        signal: { kind: 'offer', sdp: sdpPayload },
      });
    } catch {
      // Ignore transient renegotiation failures
    }
  }, [transportRef]);

  const switchAudioDevice = useCallback(
    async (deviceId: string) => {
      const currentStream = localStreamRef.current;
      const active = callSessionRef.current;
      if (!currentStream || !active || !navigator.mediaDevices?.getUserMedia) return;

      let nextAudioStream: MediaStream;
      try {
        nextAudioStream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId ? { ...AUDIO_CONSTRAINTS, deviceId: { exact: deviceId } } : AUDIO_CONSTRAINTS,
          video: false,
        });
      } catch {
        try {
          nextAudioStream = await navigator.mediaDevices.getUserMedia({
            audio: deviceId ? { deviceId: { ideal: deviceId } } : true,
            video: false,
          });
        } catch {
          showNotice('Could not switch to the selected microphone.');
          return;
        }
      }

      if (callSessionRef.current?.callId !== active.callId) {
        nextAudioStream.getTracks().forEach((t) => t.stop());
        return;
      }

      const newAudioTrack = nextAudioStream.getAudioTracks()[0];
      if (!newAudioTrack) {
        nextAudioStream.getTracks().forEach((t) => t.stop());
        return;
      }

      newAudioTrack.enabled = !isMutedRef.current;

      const pc = pcRef.current;
      if (pc) {
        const audioTransceiver = pc
          .getTransceivers()
          .find(
            (t) =>
              (t.sender.track?.kind === 'audio' || t.receiver.track?.kind === 'audio') &&
              t.sender !== screenAudioSenderRef.current
          );
        if (audioTransceiver) {
          const needsRenegotiation =
            audioTransceiver.direction === 'recvonly' ||
            audioTransceiver.direction === 'inactive';
          if (needsRenegotiation) {
            audioTransceiver.direction = 'sendrecv';
          }
          await audioTransceiver.sender.replaceTrack(newAudioTrack).catch(() => {});
          if (needsRenegotiation) {
            await sendRenegotiationOffer();
          }
        } else {
          pc.addTrack(newAudioTrack, currentStream);
          await sendRenegotiationOffer();
        }
      }

      const oldAudioTracks = currentStream.getAudioTracks();
      const preservedVideoTracks = currentStream.getVideoTracks();
      oldAudioTracks.forEach((track) => track.stop());

      const updatedStream = new MediaStream([...preservedVideoTracks, newAudioTrack]);
      localStreamRef.current = updatedStream;
      setLocalStream(updatedStream);
      setSelectedAudioDeviceId(newAudioTrack.getSettings().deviceId || deviceId);
      void refreshMediaDevices(updatedStream);
    },
    [refreshMediaDevices, sendRenegotiationOffer, showNotice]
  );

  const switchVideoDevice = useCallback(
    async (deviceId: string) => {
      const currentStream = localStreamRef.current;
      const active = callSessionRef.current;
      if (!currentStream || !active || active.callType !== 'video' || !navigator.mediaDevices?.getUserMedia) {
        return;
      }
      if (screenStreamRef.current) {
        showNotice('Stop screen sharing before switching webcams.');
        return;
      }

      let nextVideoStream: MediaStream;
      try {
        nextVideoStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: buildVideoConstraints(deviceId),
        });
      } catch {
        try {
          nextVideoStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: deviceId ? { deviceId: { ideal: deviceId } } : true,
          });
        } catch {
          showNotice('Could not switch to the selected webcam.');
          return;
        }
      }

      if (callSessionRef.current?.callId !== active.callId) {
        nextVideoStream.getTracks().forEach((t) => t.stop());
        return;
      }

      const newVideoTrack = nextVideoStream.getVideoTracks()[0];
      if (!newVideoTrack) {
        nextVideoStream.getTracks().forEach((t) => t.stop());
        return;
      }

      const hadVideoTrack = currentStream.getVideoTracks().length > 0;
      if (!hadVideoTrack) {
        isCameraOffRef.current = false;
        setIsCameraOff(false);
      }
      newVideoTrack.enabled = !isCameraOffRef.current;

      const oldVideoTracks = currentStream.getVideoTracks();
      const preservedAudioTracks = currentStream.getAudioTracks();
      oldVideoTracks.forEach((track) => track.stop());

      const updatedStream = new MediaStream([...preservedAudioTracks, newVideoTrack]);
      localStreamRef.current = updatedStream;
      setLocalStream(updatedStream);
      setSelectedVideoDeviceId(newVideoTrack.getSettings().deviceId || deviceId);
      void refreshMediaDevices(updatedStream);

      const pc = pcRef.current;
      if (pc) {
        const videoTransceiver = pc
          .getTransceivers()
          .find(
            (t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video'
          );

        if (videoTransceiver) {
          const needsRenegotiation =
            videoTransceiver.direction === 'recvonly' ||
            videoTransceiver.direction === 'inactive';
          if (needsRenegotiation) {
            videoTransceiver.direction = 'sendrecv';
          }
          await videoTransceiver.sender.replaceTrack(newVideoTrack).catch(() => {});
          if (needsRenegotiation) {
            await sendRenegotiationOffer();
          }
        } else {
          pc.addTrack(newVideoTrack, updatedStream);
          await sendRenegotiationOffer();
        }
      }
    },
    [refreshMediaDevices, sendRenegotiationOffer, showNotice]
  );

  // ---------------------------------------------------------------------------
  // Screen sharing
  // ---------------------------------------------------------------------------

  const sendScreenState = useCallback(
    (sharing: boolean, paused = false) => {
      const me = profileRef.current;
      const active = callSessionRef.current;
      if (!me || !active) return;
      transportRef.current?.send({
        type: 'call_signal',
        callId: active.callId,
        fromCode: me.code,
        toCode: active.peerCode,
        signal: { kind: 'screen', sharing, paused },
      });
    },
    [transportRef]
  );

  const getVideoSender = useCallback((): RTCRtpSender | null => {
    const pc = pcRef.current;
    if (!pc) return null;
    const transceiver = pc
      .getTransceivers()
      .find((t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video');
    return transceiver?.sender ?? null;
  }, []);

  /**
   * Points the outgoing video sender at `track` (or at nothing when null),
   * renegotiating only when the video transceiver was not already sending.
   */
  const setOutgoingVideoTrack = useCallback(
    async (track: MediaStreamTrack | null, fallbackStream: MediaStream): Promise<RTCRtpSender | null> => {
      const pc = pcRef.current;
      if (!pc) return null;

      const transceiver = pc
        .getTransceivers()
        .find((t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video');

      if (transceiver) {
        const needsRenegotiation =
          track !== null &&
          (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive');
        if (needsRenegotiation) {
          transceiver.direction = 'sendrecv';
        }
        await transceiver.sender.replaceTrack(track);
        if (needsRenegotiation) {
          await sendRenegotiationOffer();
        }
        return transceiver.sender;
      }

      if (!track) return null;
      const sender = pc.addTrack(track, fallbackStream);
      await sendRenegotiationOffer();
      return sender;
    },
    [sendRenegotiationOffer]
  );

  const applyScreenPreset = useCallback(
    async (
      rawTrack: MediaStreamTrack,
      outTrack: MediaStreamTrack,
      sender: RTCRtpSender | null,
      preset: ScreenSharePreset
    ) => {
      try {
        outTrack.contentHint = preset.contentHint;
      } catch {
        // contentHint is not supported everywhere
      }
      await rawTrack
        .applyConstraints({
          width: { ideal: preset.width },
          height: { ideal: preset.height },
          frameRate: { ideal: preset.frameRate, max: preset.frameRate },
        })
        .catch(() => {});
      screenCropRef.current?.setLimits(preset.width, preset.height, preset.frameRate);

      if (!sender) return;
      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }
        params.encodings[0].maxBitrate = preset.maxBitrate;
        params.encodings[0].maxFramerate = preset.frameRate;
        params.degradationPreference =
          preset.contentHint === 'motion' ? 'maintain-framerate' : 'maintain-resolution';
        await sender.setParameters(params);
      } catch {
        // Some browsers reject partial encoding updates; the track constraints still apply
      }
    },
    []
  );

  /** Sends (or silences) the captured system audio on its own sender, separate from the microphone. */
  const syncScreenAudio = useCallback(async () => {
    const pc = pcRef.current;
    const track = screenAudioTrackRef.current;
    const wanted = Boolean(
      track &&
        track.readyState === 'live' &&
        screenAudioOnRef.current &&
        screenOutgoingRef.current &&
        !isScreenPausedRef.current
    );
    try {
      let sender = screenAudioSenderRef.current;
      if (wanted && track) {
        if (sender) {
          await sender.replaceTrack(track);
        } else if (pc) {
          sender = pc.addTrack(track, localStreamRef.current ?? new MediaStream([track]));
          screenAudioSenderRef.current = sender;
          await sendRenegotiationOffer();
        }
      } else if (sender) {
        await sender.replaceTrack(null);
      }
    } catch {
      // The peer connection may be closing
    }
  }, [sendRenegotiationOffer]);

  /** Puts the outgoing video back on the camera (or nothing) after sharing ends. */
  const restoreCameraVideo = useCallback(async () => {
    const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
    const restoreTrack = cameraTrack && cameraTrack.readyState === 'live' ? cameraTrack : null;
    try {
      await setOutgoingVideoTrack(restoreTrack, localStreamRef.current ?? new MediaStream());
    } catch {
      // The peer connection may already be closing
    }
  }, [setOutgoingVideoTrack]);

  const stopScreenShare = useCallback(async () => {
    if (!screenStreamRef.current) return;
    const wasOutgoing = screenOutgoingRef.current;
    releaseScreenCapture();

    const active = callSessionRef.current;
    if (!active || !pcRef.current) return;
    if (wasOutgoing) {
      await restoreCameraVideo();
    }
    try {
      await screenAudioSenderRef.current?.replaceTrack(null);
    } catch {
      // Ignore transient sender failures
    }
    if (wasOutgoing) {
      sendScreenState(false);
    }
  }, [releaseScreenCapture, restoreCameraVideo, sendScreenState]);

  /**
   * Starts sending the current capture. `region` crops it to part of the screen; null sends everything.
   */
  const beginScreenOutgoing = useCallback(
    async (region: ScreenRegion | null): Promise<boolean> => {
      const display = screenStreamRef.current;
      const raw = display?.getVideoTracks()[0];
      if (!display || !raw) return false;
      const preset = SCREEN_SHARE_PRESETS[screenQualityRef.current];

      try {
        let out: MediaStreamTrack = raw;
        if (region) {
          const pipeline = await createCropPipeline(
            raw,
            region,
            preset.width,
            preset.height,
            preset.frameRate
          );
          if (screenStreamRef.current !== display) {
            pipeline.destroy();
            return false;
          }
          screenCropRef.current = pipeline;
          out = pipeline.track;
        }

        const sender = await setOutgoingVideoTrack(out, localStreamRef.current ?? display);
        if (!sender) throw new Error('No video sender available');
        screenOutTrackRef.current = out;
        screenOutgoingRef.current = true;
        await applyScreenPreset(raw, out, sender, preset);
      } catch {
        return false;
      }

      setScreenRegionState(region);
      setScreenStream(display);
      setScreenOutStream(new MediaStream([screenOutTrackRef.current as MediaStreamTrack]));
      isScreenPausedRef.current = false;
      setIsScreenPaused(false);
      setIsSelectingArea(false);
      screenStartingRef.current = false;
      setIsScreenStarting(false);
      await syncScreenAudio();
      sendScreenState(true, false);
      return true;
    },
    [applyScreenPreset, sendScreenState, setOutgoingVideoTrack, syncScreenAudio]
  );

  const startScreenShare = useCallback(
    async (options?: ScreenShareStartOptions) => {
      const active = callSessionRef.current;
      if (!active || active.callType !== 'video' || active.status !== 'connected') {
        showNotice('Screen sharing is available once your video call is connected.');
        return;
      }
      if (!navigator.mediaDevices?.getDisplayMedia) {
        showNotice('Screen sharing is not supported in this browser.');
        return;
      }
      if (screenStartingRef.current) return;

      const source = options?.source ?? screenSourceModeRef.current;
      const wantAudio = options?.audio ?? screenWantsAudioRef.current;
      screenSourceModeRef.current = source;
      setScreenSourceMode(source);
      screenWantsAudioRef.current = wantAudio;
      setScreenWantsAudio(wantAudio);

      screenStartingRef.current = true;
      setIsScreenStarting(true);

      const preset = SCREEN_SHARE_PRESETS[screenQualityRef.current];
      const surfaceHint = SCREEN_SHARE_SOURCES[source].displaySurface;
      const videoConstraints: Record<string, unknown> = {
        width: { ideal: preset.width },
        height: { ideal: preset.height },
        frameRate: { ideal: preset.frameRate, max: preset.frameRate },
      };
      if (surfaceHint) videoConstraints.displaySurface = surfaceHint;

      // Everything below the first two keys is a Chromium hint; other browsers ignore unknown keys.
      const displayOptions: Record<string, unknown> = {
        video: videoConstraints,
        audio: wantAudio
          ? {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
              suppressLocalAudioPlayback: true,
            }
          : false,
        systemAudio: wantAudio ? 'include' : 'exclude',
        ...(source === 'window' || source === 'tab' ? { monitorTypeSurfaces: 'exclude' } : {}),
      };

      let display: MediaStream;
      try {
        display = await navigator.mediaDevices.getDisplayMedia(displayOptions as DisplayMediaStreamOptions);
      } catch (err) {
        const name = (err as DOMException | undefined)?.name;
        if (name === 'TypeError' || name === 'NotSupportedError' || name === 'OverconstrainedError') {
          // This browser rejected the hints; retry with the bare minimum.
          try {
            display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: wantAudio });
          } catch {
            screenStartingRef.current = false;
            setIsScreenStarting(false);
            showNotice('Could not start screen sharing.');
            return;
          }
        } else {
          screenStartingRef.current = false;
          setIsScreenStarting(false);
          // Closing the browser's picker rejects with NotAllowedError/AbortError - not worth a notice.
          if (name !== 'NotAllowedError' && name !== 'AbortError') {
            showNotice('Could not start screen sharing.');
          }
          return;
        }
      }

      const track = display.getVideoTracks()[0];
      if (!track || callSessionRef.current?.callId !== active.callId) {
        display.getTracks().forEach((t) => t.stop());
        screenStartingRef.current = false;
        setIsScreenStarting(false);
        return;
      }

      // Picking a new source while already sharing: release the old capture.
      const hadPrevious = screenStreamRef.current !== null;
      const wasOutgoing = screenOutgoingRef.current;
      if (hadPrevious) {
        releaseScreenCapture();
        screenStartingRef.current = true;
        setIsScreenStarting(true);
      }

      const audioTrack = display.getAudioTracks()[0] ?? null;
      const settings = track.getSettings() as MediaTrackSettings & { displaySurface?: string };
      const surface =
        settings.displaySurface === 'monitor' ||
        settings.displaySurface === 'window' ||
        settings.displaySurface === 'browser'
          ? settings.displaySurface
          : null;

      screenStreamRef.current = display;
      setScreenSourceStream(display);
      setScreenSurface(surface);
      track.onended = () => {
        // Fired when the user clicks the browser's own "Stop sharing" button.
        if (screenStreamRef.current === display) {
          void stopScreenShare();
        }
      };

      screenAudioTrackRef.current = audioTrack;
      screenAudioOnRef.current = Boolean(audioTrack);
      setScreenAudioAvailable(Boolean(audioTrack));
      setScreenAudioOn(Boolean(audioTrack));
      if (audioTrack) {
        audioTrack.onended = () => {
          if (screenAudioTrackRef.current !== audioTrack) return;
          screenAudioTrackRef.current = null;
          screenAudioOnRef.current = false;
          setScreenAudioAvailable(false);
          setScreenAudioOn(false);
          void syncScreenAudio();
        };
      } else if (wantAudio) {
        showNotice(
          'That source has no shareable audio. Choose Entire screen or a browser tab and tick “Share audio” in the picker.'
        );
      }

      if (source === 'custom') {
        // Nothing is sent until an area is chosen, so the rest of the screen never leaks.
        if (hadPrevious && wasOutgoing) {
          await restoreCameraVideo();
          sendScreenState(false);
        }
        setIsSelectingArea(true);
        return;
      }

      const ok = await beginScreenOutgoing(null);
      if (!ok) {
        releaseScreenCapture();
        showNotice('Could not start screen sharing.');
      }
    },
    [
      beginScreenOutgoing,
      releaseScreenCapture,
      restoreCameraVideo,
      sendScreenState,
      showNotice,
      stopScreenShare,
      syncScreenAudio,
    ]
  );

  const applyScreenRegion = useCallback(
    async (region: ScreenRegion | null) => {
      const display = screenStreamRef.current;
      const raw = display?.getVideoTracks()[0];
      if (!display || !raw) return;

      if (!screenOutgoingRef.current) {
        const ok = await beginScreenOutgoing(region);
        if (!ok) {
          releaseScreenCapture();
          showNotice('Could not start screen sharing.');
        }
        return;
      }

      const preset = SCREEN_SHARE_PRESETS[screenQualityRef.current];
      try {
        let out: MediaStreamTrack = raw;
        if (region) {
          if (screenCropRef.current) {
            screenCropRef.current.setRegion(region);
            out = screenCropRef.current.track;
          } else {
            const pipeline = await createCropPipeline(raw, region, preset.width, preset.height, preset.frameRate);
            if (screenStreamRef.current !== display) {
              pipeline.destroy();
              return;
            }
            screenCropRef.current = pipeline;
            out = pipeline.track;
          }
        } else if (screenCropRef.current) {
          screenCropRef.current.destroy();
          screenCropRef.current = null;
        }

        if (screenOutTrackRef.current !== out) {
          screenOutTrackRef.current = out;
          const sender = isScreenPausedRef.current
            ? getVideoSender()
            : await setOutgoingVideoTrack(out, localStreamRef.current ?? display);
          await applyScreenPreset(raw, out, sender, preset);
          setScreenOutStream(new MediaStream([out]));
        }
        setScreenRegionState(region);
      } catch {
        showNotice('Could not change the shared area.');
      }
      setIsSelectingArea(false);
    },
    [
      applyScreenPreset,
      beginScreenOutgoing,
      getVideoSender,
      releaseScreenCapture,
      setOutgoingVideoTrack,
      showNotice,
    ]
  );

  const closeAreaPicker = useCallback(() => {
    if (!screenOutgoingRef.current) {
      // Cancelled before anything was ever sent: abandon the share entirely.
      void stopScreenShare();
      return;
    }
    setIsSelectingArea(false);
  }, [stopScreenShare]);

  const openAreaPicker = useCallback(() => {
    if (screenStreamRef.current) {
      setIsSelectingArea(true);
    }
  }, []);

  const toggleScreenSharePause = useCallback(async () => {
    const display = screenStreamRef.current;
    const out = screenOutTrackRef.current;
    if (!display || !out || !screenOutgoingRef.current) return;

    const nextPaused = !isScreenPausedRef.current;
    isScreenPausedRef.current = nextPaused;
    setIsScreenPaused(nextPaused);
    try {
      // Detaching the track freezes the peer's view on the last frame instead of sending black.
      await setOutgoingVideoTrack(nextPaused ? null : out, display);
    } catch {
      // Ignore transient sender failures
    }
    await syncScreenAudio();
    sendScreenState(true, nextPaused);
  }, [sendScreenState, setOutgoingVideoTrack, syncScreenAudio]);

  const toggleScreenAudio = useCallback(() => {
    if (!screenOutgoingRef.current) return;
    if (!screenAudioTrackRef.current) {
      // The current capture has no audio; ask the browser again with audio requested.
      void startScreenShare({ audio: true });
      return;
    }
    const next = !screenAudioOnRef.current;
    screenAudioOnRef.current = next;
    setScreenAudioOn(next);
    void syncScreenAudio();
  }, [startScreenShare, syncScreenAudio]);

  const setScreenShareQuality = useCallback(
    (quality: ScreenShareQuality) => {
      screenQualityRef.current = quality;
      setScreenQualityState(quality);
      const raw = screenStreamRef.current?.getVideoTracks()[0];
      const out = screenOutTrackRef.current;
      if (raw && out) {
        void applyScreenPreset(raw, out, getVideoSender(), SCREEN_SHARE_PRESETS[quality]);
      }
    },
    [applyScreenPreset, getVideoSender]
  );

  const setScreenShareSource = useCallback((source: ScreenShareSource) => {
    screenSourceModeRef.current = source;
    setScreenSourceMode(source);
  }, []);

  const setScreenShareWantsAudio = useCallback((value: boolean) => {
    screenWantsAudioRef.current = value;
    setScreenWantsAudio(value);
  }, []);

  const sendCallReaction = useCallback(
    (emoji: string) => {
      const me = profileRef.current;
      const active = callSessionRef.current;
      if (!me || !active) return;

      pushReaction(emoji, 'You', true);
      transportRef.current?.send({
        type: 'call_reaction',
        callId: active.callId,
        fromCode: me.code,
        toCode: active.peerCode,
        emoji,
      });
    },
    [pushReaction, transportRef]
  );

  const handlePeerStatusChange = useCallback(
    (peerCode: string, online: boolean) => {
      if (online) return;
      const active = callSessionRef.current;
      if (!active || active.peerCode !== peerCode) return;
      const recordedSec = recordFinishedCall(active, 'error');
      cleanupCallResources();
      showNotice(
        recordedSec !== null
          ? `${active.peerName} went offline · Call time ${formatCallDurationClock(recordedSec)}`
          : `${active.peerName} went offline.`
      );
    },
    [cleanupCallResources, recordFinishedCall, showNotice]
  );

  const handleCallEvent = useCallback(
    async (event: ServerOutboundEvent) => {
      const me = profileRef.current;
      if (!me) return;

      if (event.type === 'call_invite') {
        if (callSessionRef.current) {
          transportRef.current?.send({
            type: 'call_response',
            callId: event.callId,
            fromCode: me.code,
            fromName: me.name,
            toCode: event.fromCode,
            accepted: false,
            reason: 'busy',
          });
          return;
        }

        dismissNotice();
        updateSession({
          callId: event.callId,
          peerCode: event.fromCode,
          peerName: event.fromName || event.fromCode,
          callType: event.callType,
          direction: 'incoming',
          status: 'incoming',
          startedAt: null,
        });
        return;
      }

      if (event.type === 'call_ack') {
        const active = callSessionRef.current;
        if (!active || active.callId !== event.callId) return;
        if (!event.delivered) {
          cleanupCallResources();
          showNotice('Your friend is offline and cannot receive calls right now.');
        }
        return;
      }

      if (event.type === 'call_response') {
        const active = callSessionRef.current;
        if (!active || active.callId !== event.callId) return;

        if (!event.accepted) {
          cleanupCallResources();
          showNotice(
            event.reason === 'busy'
              ? `${active.peerName} is currently on another call.`
              : `${active.peerName} declined the call.`
          );
          return;
        }

        const stream = localStreamRef.current;
        if (!stream) {
          cleanupCallResources();
          return;
        }

        const pc = createPeerConnection(active.callId, active.peerCode, active.callType, stream);
        updateSession({
          ...active,
          status: 'connecting',
        });

        try {
          const offer = await pc.createOffer();
          const sdpPayload = await applyLocalDescriptionWithOpusBoost(pc, offer);

          transportRef.current?.send({
            type: 'call_signal',
            callId: active.callId,
            fromCode: me.code,
            toCode: active.peerCode,
            signal: { kind: 'offer', sdp: sdpPayload },
          });
        } catch {
          endCall(true);
          showNotice('Could not establish call connection.');
        }
        return;
      }

      if (event.type === 'call_end') {
        const active = callSessionRef.current;
        if (!active || active.callId !== event.callId) return;
        const wasIncoming = active.status === 'incoming';
        const recordedSec = recordFinishedCall(active, 'peer');
        cleanupCallResources();
        if (!wasIncoming) {
          if (recordedSec !== null) {
            showNotice(
              `${active.peerName} ended the call · Call time ${formatCallDurationClock(recordedSec)}`
            );
          } else {
            showNotice(
              event.reason === 'cancel'
                ? 'Call was cancelled.'
                : `${active.peerName} ended the call.`
            );
          }
        }
        return;
      }

      if (event.type === 'call_reaction') {
        const active = callSessionRef.current;
        if (!active || active.callId !== event.callId) return;
        pushReaction(event.emoji, event.fromName || active.peerName, false);
        return;
      }

      if (event.type === 'call_signal') {
        const active = callSessionRef.current;
        const pc = pcRef.current;
        if (!active || active.callId !== event.callId || !pc) return;

        try {
          if (event.signal.kind === 'screen') {
            const sharing = Boolean(event.signal.sharing);
            setPeerScreenSharing(sharing);
            setPeerScreenPaused(sharing && Boolean(event.signal.paused));
          } else if (event.signal.kind === 'offer') {
            const isPolite = me.code < active.peerCode;
            if (pc.signalingState !== 'stable') {
              if (!isPolite) return;
              await pc.setLocalDescription({ type: 'rollback' });
            }
            await pc.setRemoteDescription(new RTCSessionDescription(event.signal.sdp));
            await flushPendingIce(pc);
            const answer = await pc.createAnswer();
            const sdpPayload = await applyLocalDescriptionWithOpusBoost(pc, answer);

            transportRef.current?.send({
              type: 'call_signal',
              callId: active.callId,
              fromCode: me.code,
              toCode: active.peerCode,
              signal: { kind: 'answer', sdp: sdpPayload },
            });
            if (pendingRenegotiationRef.current) {
              void sendRenegotiationOffer();
            }
          } else if (event.signal.kind === 'answer') {
            if (pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(event.signal.sdp));
              await flushPendingIce(pc);
              if (pendingRenegotiationRef.current) {
                void sendRenegotiationOffer();
              }
            }
          } else if (event.signal.kind === 'ice') {
            if (pc.remoteDescription) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(event.signal.candidate));
              } catch {
                // Ignore stale/incompatible ICE candidates without ending the call
              }
            } else {
              pendingIceRef.current.push(event.signal.candidate);
            }
          }
        } catch {
          endCall(true);
          showNotice('Call signaling error occurred.');
        }
      }
    },
    [
      cleanupCallResources,
      createPeerConnection,
      dismissNotice,
      endCall,
      flushPendingIce,
      pushReaction,
      recordFinishedCall,
      sendRenegotiationOffer,
      showNotice,
      transportRef,
      updateSession,
    ]
  );

  useEffect(() => {
    const handleUnload = () => {
      const me = profileRef.current;
      const active = callSessionRef.current;
      if (active) {
        recordFinishedCall(active, 'self');
      }
      if (me && active) {
        transportRef.current?.send({
          type: 'call_end',
          callId: active.callId,
          fromCode: me.code,
          toCode: active.peerCode,
          reason: active.status === 'outgoing' ? 'cancel' : 'hangup',
        });
      }
      cleanupCallResources();
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      cleanupCallResources();
    };
  }, [cleanupCallResources, recordFinishedCall, transportRef]);

  const screenShare: ScreenShareControls = {
    isSupported:
      typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function',
    isSharing: screenOutStream !== null,
    isStarting: isScreenStarting,
    isPaused: isScreenPaused,
    peerSharing: peerScreenSharing,
    peerPaused: peerScreenPaused,
    stream: screenOutStream,
    sourceStream: screenSourceStream,
    quality: screenQuality,
    source: screenSourceMode,
    wantsAudio: screenWantsAudio,
    surface: screenSurface,
    region: screenRegion,
    audioAvailable: screenAudioAvailable,
    audioOn: screenAudioOn,
    isSelectingArea,
    start: startScreenShare,
    stop: () => void stopScreenShare(),
    togglePause: () => void toggleScreenSharePause(),
    setQuality: setScreenShareQuality,
    setSource: setScreenShareSource,
    setWantsAudio: setScreenShareWantsAudio,
    toggleAudio: toggleScreenAudio,
    openAreaPicker,
    closeAreaPicker,
    setRegion: (region) => void applyScreenRegion(region),
  };

  return {
    screenShare,
    callSession,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    callNotice,
    audioInputs,
    videoInputs,
    selectedAudioDeviceId,
    selectedVideoDeviceId,
    callReactions,
    dismissNotice,
    startCall,
    acceptIncomingCall,
    declineIncomingCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchAudioDevice,
    switchVideoDevice,
    sendCallReaction,
    handleCallEvent,
    handlePeerStatusChange,
  };
}
