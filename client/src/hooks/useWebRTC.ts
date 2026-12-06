import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';

export interface PeerInfo {
  socketId: string;
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  role: string;
  isMuted: boolean;
  isCameraOff: boolean;
  isScreenSharing: boolean;
  isHandRaised: boolean;
  stream?: MediaStream;
  audioLevel?: number;
}

export interface ConnectionStats {
  quality: 'excellent' | 'fair' | 'poor' | 'idle';
  rttMs: number | null;
  packetLossPct: number | null;
  jitterMs: number | null;
  bitrateKbps: number | null;
}

interface UseWebRTCOptions {
  meetingId: string;
  socket: Socket | null;
  iceServers: RTCIceServer[];
  enabled: boolean;
  localStream: MediaStream | null;
  lowBandwidth: boolean;
}

export function useWebRTC({
  meetingId,
  socket,
  iceServers,
  enabled,
  localStream,
  lowBandwidth,
}: UseWebRTCOptions) {
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [stats, setStats] = useState<ConnectionStats>({
    quality: 'idle',
    rttMs: null,
    packetLossPct: null,
    jitterMs: null,
    bitrateKbps: null,
  });

  const pcMapRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(localStream);
  const prevBytesRef = useRef<{ bytes: number; ts: number }>({ bytes: 0, ts: 0 });
  localStreamRef.current = localStream;

  const closePeerConnection = useCallback((socketId: string) => {
    const pc = pcMapRef.current.get(socketId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      pcMapRef.current.delete(socketId);
    }
  }, []);

  const createPeerConnection = useCallback(
    (targetSocketId: string, initiator: boolean) => {
      if (pcMapRef.current.has(targetSocketId)) {
        return pcMapRef.current.get(targetSocketId)!;
      }

      const pc = new RTCPeerConnection({ iceServers });

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && socket) {
          socket.emit('webrtc:signal', {
            targetSocketId,
            meetingId,
            signal: { type: 'candidate', candidate: event.candidate },
          });
        }
      };

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (!remoteStream) return;
        setPeers((prev) =>
          prev.map((p) =>
            p.socketId === targetSocketId ? { ...p, stream: remoteStream } : p
          )
        );
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          pc.restartIce();
        }
      };

      pcMapRef.current.set(targetSocketId, pc);

      if (initiator && socket) {
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            socket.emit('webrtc:signal', {
              targetSocketId,
              meetingId,
              signal: { type: 'sdp', description: offer },
            });
          })
          .catch(() => undefined);
      }

      return pc;
    },
    [iceServers, meetingId, socket]
  );

  // Sync localStream tracks onto existing peer connections (e.g., camera/screen toggle)
  const replaceOutgoingTrack = useCallback(
    async (kind: 'video' | 'audio', newTrack: MediaStreamTrack | null) => {
      for (const pc of pcMapRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === kind);
        if (sender && newTrack) {
          await sender.replaceTrack(newTrack).catch(() => undefined);
        } else if (!sender && newTrack && localStreamRef.current) {
          pc.addTrack(newTrack, localStreamRef.current);
        }
      }
    },
    []
  );

  // Apply low-bandwidth adaptive encoding cap
  useEffect(() => {
    for (const pc of pcMapRef.current.values()) {
      for (const sender of pc.getSenders()) {
        if (sender.track?.kind === 'video') {
          const params = sender.getParameters();
          if (!params.encodings || params.encodings.length === 0) {
            params.encodings = [{}];
          }
          if (params.encodings[0]) {
            params.encodings[0].maxBitrate = lowBandwidth ? 200_000 : 1_800_000;
          }
          sender.setParameters(params).catch(() => undefined);
        }
      }
    }
  }, [lowBandwidth]);

  // Socket signaling lifecycle
  useEffect(() => {
    if (!socket || !enabled) return;

    const onPeers = (data: { meetingId: string; peers: PeerInfo[] }) => {
      if (data.meetingId !== meetingId) return;
      setPeers(data.peers);
      for (const peer of data.peers) {
        createPeerConnection(peer.socketId, true);
      }
    };

    const onPeerJoined = (peer: PeerInfo) => {
      setPeers((prev) => {
        if (prev.some((p) => p.socketId === peer.socketId)) return prev;
        return [...prev, peer];
      });
    };

    const onPeerUpdated = (update: Partial<PeerInfo> & { socketId: string }) => {
      setPeers((prev) =>
        prev.map((p) => (p.socketId === update.socketId ? { ...p, ...update } : p))
      );
    };

    const onPeerLeft = (data: { socketId: string }) => {
      closePeerConnection(data.socketId);
      setPeers((prev) => prev.filter((p) => p.socketId !== data.socketId));
    };

    const onSignal = async (data: {
      fromSocketId: string;
      meetingId: string;
      signal:
        | { type: 'sdp'; description: RTCSessionDescriptionInit }
        | { type: 'candidate'; candidate: RTCIceCandidateInit };
    }) => {
      if (data.meetingId !== meetingId) return;
      const pc = createPeerConnection(data.fromSocketId, false);

      try {
        if (data.signal.type === 'sdp') {
          const desc = data.signal.description;
          if (desc.type === 'offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(desc));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit('webrtc:signal', {
              targetSocketId: data.fromSocketId,
              meetingId,
              signal: { type: 'sdp', description: answer },
            });
          } else if (desc.type === 'answer') {
            await pc.setRemoteDescription(new RTCSessionDescription(desc));
          }
        } else if (data.signal.type === 'candidate' && data.signal.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(data.signal.candidate));
        }
      } catch {
        // Ignore stale candidate race
      }
    };

    socket.on('meeting:peers', onPeers);
    socket.on('meeting:peer-joined', onPeerJoined);
    socket.on('meeting:peer-updated', onPeerUpdated);
    socket.on('meeting:peer-left', onPeerLeft);
    socket.on('webrtc:signal', onSignal);

    return () => {
      socket.off('meeting:peers', onPeers);
      socket.off('meeting:peer-joined', onPeerJoined);
      socket.off('meeting:peer-updated', onPeerUpdated);
      socket.off('meeting:peer-left', onPeerLeft);
      socket.off('webrtc:signal', onSignal);

      for (const id of Array.from(pcMapRef.current.keys())) {
        closePeerConnection(id);
      }
      setPeers([]);
    };
  }, [socket, enabled, meetingId, createPeerConnection, closePeerConnection]);

  // Real Smart Connection Guardian telemetry via RTCPeerConnection.getStats()
  useEffect(() => {
    if (!enabled) return;

    const interval = window.setInterval(async () => {
      const firstPc = pcMapRef.current.values().next().value as RTCPeerConnection | undefined;
      if (!firstPc) {
        setStats({
          quality: 'idle',
          rttMs: null,
          packetLossPct: null,
          jitterMs: null,
          bitrateKbps: null,
        });
        return;
      }

      try {
        const report = await firstPc.getStats();
        let rttMs: number | null = null;
        let jitterMs: number | null = null;
        let packetLossPct: number | null = null;
        let totalBytes = 0;

        report.forEach((stat) => {
          if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && stat.currentRoundTripTime) {
            rttMs = Math.round(stat.currentRoundTripTime * 1000);
          }
          if (stat.type === 'inbound-rtp') {
            if (typeof stat.jitter === 'number') {
              jitterMs = Math.round(stat.jitter * 1000);
            }
            if (typeof stat.packetsLost === 'number' && typeof stat.packetsReceived === 'number') {
              const total = stat.packetsLost + stat.packetsReceived;
              if (total > 0) {
                packetLossPct = Number(((stat.packetsLost / total) * 100).toFixed(1));
              }
            }
            if (typeof stat.bytesReceived === 'number') {
              totalBytes += stat.bytesReceived;
            }
          }
          if (stat.type === 'outbound-rtp' && typeof stat.bytesSent === 'number') {
            totalBytes += stat.bytesSent;
          }
        });

        const now = Date.now();
        let bitrateKbps: number | null = null;
        if (prevBytesRef.current.ts > 0 && totalBytes >= prevBytesRef.current.bytes) {
          const dtSec = (now - prevBytesRef.current.ts) / 1000;
          if (dtSec > 0) {
            bitrateKbps = Math.round(((totalBytes - prevBytesRef.current.bytes) * 8) / dtSec / 1000);
          }
        }
        prevBytesRef.current = { bytes: totalBytes, ts: now };

        const quality: ConnectionStats['quality'] =
          (rttMs !== null && rttMs > 280) || (packetLossPct !== null && packetLossPct > 5)
            ? 'poor'
            : (rttMs !== null && rttMs > 140) || (packetLossPct !== null && packetLossPct > 1.5)
            ? 'fair'
            : 'excellent';

        setStats({ quality, rttMs, packetLossPct, jitterMs, bitrateKbps });
      } catch {
        // Ignore transient stats errors
      }
    }, 2500);

    return () => window.clearInterval(interval);
  }, [enabled]);

  return {
    peers,
    stats,
    replaceOutgoingTrack,
  };
}
