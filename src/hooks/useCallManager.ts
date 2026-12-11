import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { createMessageId } from '../lib/friendCode';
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

function buildVideoConstraints(deviceId?: string): MediaTrackConstraints {
  const base: MediaTrackConstraints = {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 24, max: 30 },
  };
  if (deviceId) {
    base.deviceId = { exact: deviceId };
  }
  return base;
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

  const profileRef = useRef<UserProfile | null>(profile);
  const callSessionRef = useRef<CallSession | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const isMutedRef = useRef(false);
  const isCameraOffRef = useRef(false);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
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

    pendingIceRef.current = [];
    isMutedRef.current = false;
    isCameraOffRef.current = false;
    setLocalStream(null);
    setRemoteStream(null);
    setIsMuted(false);
    setIsCameraOff(false);
    updateSession(null);
  }, [clearAllReactions, clearRingTimer, updateSession]);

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
          const next = new MediaStream(base.getTracks());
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
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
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
          audio: true,
          video: videoConstraints,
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

  const switchAudioDevice = useCallback(
    async (deviceId: string) => {
      const currentStream = localStreamRef.current;
      const active = callSessionRef.current;
      if (!currentStream || !active || !navigator.mediaDevices?.getUserMedia) return;

      let nextAudioStream: MediaStream;
      try {
        nextAudioStream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId ? { deviceId: { exact: deviceId } } : true,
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
        const audioSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (audioSender) {
          await audioSender.replaceTrack(newAudioTrack).catch(() => {});
        } else {
          pc.addTrack(newAudioTrack, currentStream);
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
    [refreshMediaDevices, showNotice]
  );

  const switchVideoDevice = useCallback(
    async (deviceId: string) => {
      const currentStream = localStreamRef.current;
      const active = callSessionRef.current;
      const me = profileRef.current;
      if (!currentStream || !active || active.callType !== 'video' || !navigator.mediaDevices?.getUserMedia) {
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
          const needsRenegotiation = videoTransceiver.direction === 'recvonly';
          if (needsRenegotiation) {
            videoTransceiver.direction = 'sendrecv';
          }
          await videoTransceiver.sender.replaceTrack(newVideoTrack).catch(() => {});
          if (needsRenegotiation && me && pc.signalingState === 'stable') {
            try {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              const sdpPayload = pc.localDescription
                ? { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
                : { type: offer.type, sdp: offer.sdp };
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
          }
        } else {
          pc.addTrack(newVideoTrack, updatedStream);
        }
      }
    },
    [refreshMediaDevices, showNotice, transportRef]
  );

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
          await pc.setLocalDescription(offer);
          const sdpPayload = pc.localDescription
            ? { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
            : { type: offer.type, sdp: offer.sdp };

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
          if (event.signal.kind === 'offer') {
            const isPolite = me.code < active.peerCode;
            if (pc.signalingState !== 'stable') {
              if (!isPolite) return;
              await pc.setLocalDescription({ type: 'rollback' });
            }
            await pc.setRemoteDescription(new RTCSessionDescription(event.signal.sdp));
            await flushPendingIce(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            const sdpPayload = pc.localDescription
              ? { type: pc.localDescription.type, sdp: pc.localDescription.sdp }
              : { type: answer.type, sdp: answer.sdp };

            transportRef.current?.send({
              type: 'call_signal',
              callId: active.callId,
              fromCode: me.code,
              toCode: active.peerCode,
              signal: { kind: 'answer', sdp: sdpPayload },
            });
          } else if (event.signal.kind === 'answer') {
            if (pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(event.signal.sdp));
              await flushPendingIce(pc);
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

  return {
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
