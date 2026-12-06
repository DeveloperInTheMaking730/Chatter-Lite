import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { createMessageId } from '../lib/friendCode';
import type { ChatTransport } from '../lib/transport';
import type {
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

interface UseCallManagerOptions {
  profile: UserProfile | null;
  transportRef: MutableRefObject<ChatTransport | null>;
}

export function useCallManager({ profile, transportRef }: UseCallManagerOptions) {
  const [callSession, setCallSession] = useState<CallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [callNotice, setCallNotice] = useState<string | null>(null);

  const profileRef = useRef<UserProfile | null>(profile);
  const callSessionRef = useRef<CallSession | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const showNotice = useCallback((message: string) => {
    setCallNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setCallNotice(null);
      noticeTimerRef.current = null;
    }, 4500);
  }, []);

  const dismissNotice = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setCallNotice(null);
  }, []);

  const updateSession = useCallback((next: CallSession | null) => {
    callSessionRef.current = next;
    setCallSession(next);
  }, []);

  const cleanupCallResources = useCallback(() => {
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
    setLocalStream(null);
    setRemoteStream(null);
    setIsMuted(false);
    setIsCameraOff(false);
    updateSession(null);
  }, [updateSession]);

  const createPeerConnection = useCallback(
    (callId: string, peerCode: string, stream: MediaStream) => {
      const pc = new RTCPeerConnection(RTC_CONFIGURATION);
      pcRef.current = pc;

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      const inbound = new MediaStream();
      remoteStreamRef.current = inbound;
      setRemoteStream(inbound);

      pc.ontrack = (ev) => {
        const targetStream = remoteStreamRef.current ?? new MediaStream();
        if (ev.streams && ev.streams[0]) {
          ev.streams[0].getTracks().forEach((track) => {
            if (!targetStream.getTracks().some((t) => t.id === track.id)) {
              targetStream.addTrack(track);
            }
          });
        } else if (!targetStream.getTracks().some((t) => t.id === ev.track.id)) {
          targetStream.addTrack(ev.track);
        }
        const refreshed = new MediaStream(targetStream.getTracks());
        remoteStreamRef.current = refreshed;
        setRemoteStream(refreshed);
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

      const markConnectedIfReady = () => {
        const active = callSessionRef.current;
        if (!active || active.callId !== callId) return;

        if (
          pc.connectionState === 'connected' ||
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed'
        ) {
          if (active.status !== 'connected') {
            updateSession({
              ...active,
              status: 'connected',
              startedAt: active.startedAt ?? Date.now(),
            });
          }
        } else if (pc.connectionState === 'failed') {
          showNotice('Call connection failed. Please try again.');
          cleanupCallResources();
        }
      };

      pc.onconnectionstatechange = markConnectedIfReady;
      pc.oniceconnectionstatechange = markConnectedIfReady;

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

  const acquireMedia = useCallback(async (callType: CallType): Promise<MediaStream | null> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      showNotice('Voice and video calls are not supported in this browser.');
      return null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video:
          callType === 'video'
            ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }
            : false,
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      setIsMuted(false);
      setIsCameraOff(false);
      return stream;
    } catch {
      showNotice(
        callType === 'video'
          ? 'Camera or microphone access was denied or unavailable.'
          : 'Microphone access was denied or unavailable.'
      );
      return null;
    }
  }, [showNotice]);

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
    [acquireMedia, dismissNotice, showNotice, transportRef, updateSession]
  );

  const acceptIncomingCall = useCallback(async () => {
    const me = profileRef.current;
    const active = callSessionRef.current;
    if (!me || !active || active.status !== 'incoming') return;

    const stream = await acquireMedia(active.callType);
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

    createPeerConnection(active.callId, active.peerCode, stream);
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
    },
    [cleanupCallResources, transportRef]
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
    setIsMuted(nextMuted);
  }, []);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const videoTracks = stream.getVideoTracks();
    if (videoTracks.length === 0) return;
    const nextOff = videoTracks.every((t) => t.enabled);
    videoTracks.forEach((t) => {
      t.enabled = !nextOff;
    });
    setIsCameraOff(nextOff);
  }, []);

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

        const pc = createPeerConnection(active.callId, active.peerCode, stream);
        updateSession({
          ...active,
          status: 'connecting',
        });

        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          transportRef.current?.send({
            type: 'call_signal',
            callId: active.callId,
            fromCode: me.code,
            toCode: active.peerCode,
            signal: { kind: 'offer', sdp: offer },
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
        cleanupCallResources();
        if (!wasIncoming) {
          showNotice(
            event.reason === 'cancel'
              ? 'Call was cancelled.'
              : `${active.peerName} ended the call.`
          );
        }
        return;
      }

      if (event.type === 'call_signal') {
        const active = callSessionRef.current;
        const pc = pcRef.current;
        if (!active || active.callId !== event.callId || !pc) return;

        try {
          if (event.signal.kind === 'offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(event.signal.sdp));
            await flushPendingIce(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            transportRef.current?.send({
              type: 'call_signal',
              callId: active.callId,
              fromCode: me.code,
              toCode: active.peerCode,
              signal: { kind: 'answer', sdp: answer },
            });
          } else if (event.signal.kind === 'answer') {
            await pc.setRemoteDescription(new RTCSessionDescription(event.signal.sdp));
            await flushPendingIce(pc);
          } else if (event.signal.kind === 'ice') {
            if (pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(event.signal.candidate));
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
      showNotice,
      transportRef,
      updateSession,
    ]
  );

  useEffect(() => {
    const handleUnload = () => {
      const me = profileRef.current;
      const active = callSessionRef.current;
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
  }, [cleanupCallResources, transportRef]);

  return {
    callSession,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    callNotice,
    dismissNotice,
    startCall,
    acceptIncomingCall,
    declineIncomingCall,
    endCall,
    toggleMute,
    toggleCamera,
    handleCallEvent,
  };
}
