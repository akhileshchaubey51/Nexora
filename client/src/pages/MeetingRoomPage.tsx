import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  MonitorOff,
  Hand,
  MessageSquare,
  Users,
  PhoneOff,
  Lock,
  Unlock,
  Maximize2,
  Minimize2,
  Activity,
  Languages,
  LayoutGrid,
  Focus,
  ShieldAlert,
  Copy,
  Send,
  VolumeX,
  UserCheck,
  UserX,
  Power,
  Smile,
  PenTool,
  ClipboardCheck,
  Download,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { apiRequest } from '../services/api';
import { useWebRTC } from '../hooks/useWebRTC';
import { VideoTile } from '../components/meeting/VideoTile';
import { CollaborativeWhiteboard } from '../components/whiteboard/CollaborativeWhiteboard';
import {
  downloadAttendanceCsv,
  downloadAttendancePdf,
  formatAttendanceTime,
  type AttendanceReportPayload,
} from '../utils/attendanceExport';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';

interface MeetingDetails {
  id: string;
  code: string;
  title: string;
  description: string | null;
  status: string;
  hostId: string;
  isLocked: boolean;
  waitingRoomEnabled: boolean;
  recordingConsentRequired: boolean;
  settings?: {
    allowMic: boolean;
    allowCamera: boolean;
    allowScreenShare: boolean;
    allowChat: boolean;
    allowWhiteboard: boolean;
  } | null;
  channels: Array<{ id: string; name: string | null }>;
  participants: Array<{
    id: string;
    userId: string;
    role: string;
    admissionStatus: string;
    user: { id: string; email: string; role?: string; profile?: { displayName: string } | null };
  }>;
}

interface CaptionItem {
  id: string;
  speaker: string;
  text: string;
  translatedText?: string;
  timestamp: string;
}

interface ReactionBurst {
  id: string;
  emoji: string;
  displayName: string;
}

const REACTION_EMOJIS = ['👍', '👏', '🔥', '🎉', '❤️', '💡'];

export const MeetingRoomPage: React.FC = () => {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { socket } = useSocket();
  const { pushToast } = useToast();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const [meeting, setMeeting] = useState<MeetingDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Lobby & Join State
  const [stage, setStage] = useState<'lobby' | 'waiting' | 'active' | 'ended'>('lobby');
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [iceServers, setIceServers] = useState<RTCIceServer[]>([
    { urls: 'stun:stun.l.google.com:19302' },
  ]);

  // Local Media & Devices
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedCam, setSelectedCam] = useState('');
  const [selectedMic, setSelectedMic] = useState('');
  const [selectedSpeaker, setSelectedSpeaker] = useState('');
  const [localSpeaking, setLocalSpeaking] = useState(false);

  // UI & Layout
  const [layout, setLayout] = useState<'grid' | 'speaker'>('grid');
  const [showWhiteboard, setShowWhiteboard] = useState(false);
  const [boardPresenter, setBoardPresenter] = useState<string | null>(null);
  const [pinnedSocketId, setPinnedSocketId] = useState<string | null>(null);
  const [sidePanel, setSidePanel] = useState<'none' | 'chat' | 'participants' | 'guardian' | 'captions'>('none');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullViewport, setFullViewport] = useState(false);
  const [attendanceReport, setAttendanceReport] = useState<AttendanceReportPayload | null>(null);
  const [downloadingAttendance, setDownloadingAttendance] = useState(false);
  const [attendanceMenuOpen, setAttendanceMenuOpen] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [reactions, setReactions] = useState<ReactionBurst[]>([]);
  const [emojiMenuOpen, setEmojiMenuOpen] = useState(false);

  // Innovations: Connection Guardian & Language Bridge
  const [lowBandwidth, setLowBandwidth] = useState(
    Boolean(user?.preferences?.lowBandwidthDefault)
  );
  const [captionsOn, setCaptionsOn] = useState(false);
  const [captionLang, setCaptionLang] = useState(user?.preferences?.captionLanguage || 'en-US');
  const [translateTo, setTranslateTo] = useState('');
  const [captions, setCaptions] = useState<CaptionItem[]>([]);
  const [aiAvailable, setAiAvailable] = useState<boolean>(false);

  // Meeting Chat
  const [chatMessages, setChatMessages] = useState<
    Array<{ id: string; content: string; createdAt: string; sender: { profile?: { displayName: string } | null } }>
  >([]);
  const [chatDraft, setChatDraft] = useState('');

  const isHost = useMemo(() => {
    if (!meeting || !user) return false;
    return (
      meeting.hostId === user.id ||
      user.role === 'TEAM_ADMIN' ||
      user.role === 'MEETING_HOST' ||
      user.role === 'PLATFORM_ADMIN'
    );
  }, [meeting, user]);

  const micLockedForMe = Boolean(meeting?.settings && !meeting.settings.allowMic && !isHost);
  const camLockedForMe = Boolean(meeting?.settings && !meeting.settings.allowCamera && !isHost);
  const screenLockedForMe = Boolean(
    meeting?.settings && !meeting.settings.allowScreenShare && !isHost
  );
  const chatLockedForMe = Boolean(meeting?.settings && !meeting.settings.allowChat && !isHost);

  // Fetch meeting metadata
  const fetchMeeting = useCallback(async () => {
    if (!code) return;
    try {
      const res = await apiRequest<{ meeting: MeetingDetails }>(`/meetings/${code}`);
      setMeeting(res.meeting);
      if (res.meeting.status === 'ENDED' || res.meeting.status === 'CANCELLED') {
        setStage('ended');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Meeting not found.';
      setError(msg);
      pushToast({ type: 'error', title: 'Unable to load meeting', description: msg });
    } finally {
      setLoading(false);
    }
  }, [code, pushToast]);

  useEffect(() => {
    fetchMeeting();
    apiRequest<{ configured: boolean }>('/ai/status')
      .then((s) => setAiAvailable(s.configured))
      .catch(() => undefined);
  }, [fetchMeeting]);

  // Initialize local camera/mic preview gracefully
  const initLocalMedia = useCallback(async (camId?: string, micId?: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaWarning(
        'Browser media APIs are unavailable (HTTPS or localhost required). You can still join in listen-only mode.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: camId ? { deviceId: { exact: camId } } : true,
        audio: micId ? { deviceId: { exact: micId } } : true,
      });
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = stream;
      setLocalStream(stream);
      setMediaWarning(null);

      const devList = await navigator.mediaDevices.enumerateDevices();
      setDevices(devList);
    } catch {
      // Fallback to audio-only
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        localStreamRef.current = audioOnly;
        setLocalStream(audioOnly);
        setIsCameraOff(true);
        setMediaWarning('Camera unavailable or permission denied. Joined with audio only.');
      } catch {
        setIsCameraOff(true);
        setIsMuted(true);
        setMediaWarning(
          'Camera and microphone permissions were denied or no hardware was found. Joined in spectator mode.'
        );
      }
    }
  }, []);

  useEffect(() => {
    initLocalMedia();
    return () => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [initLocalMedia]);

  // Active speaker volume detection on local mic
  useEffect(() => {
    if (!localStream || isMuted) {
      setLocalSpeaking(false);
      return;
    }
    const audioTrack = localStream.getAudioTracks()[0];
    if (!audioTrack) return;

    let rafId = 0;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(localStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setLocalSpeaking(avg > 18);
        rafId = window.requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // AudioContext blocked before gesture
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      ctx?.close().catch(() => undefined);
    };
  }, [localStream, isMuted]);

  const { peers, stats, replaceOutgoingTrack } = useWebRTC({
    meetingId: meeting?.id || '',
    socket,
    iceServers,
    enabled: stage === 'active' && Boolean(meeting?.id),
    localStream,
    lowBandwidth,
  });

  const fetchLiveAttendance = useCallback(async () => {
    if (!meeting) return null;
    const report = await apiRequest<AttendanceReportPayload>(
      `/meetings/${meeting.id}/attendance`
    );
    setAttendanceReport(report);
    return report;
  }, [meeting]);

  useEffect(() => {
    if (sidePanel === 'participants' && meeting?.id && stage === 'active') {
      fetchLiveAttendance().catch(() => undefined);
    }
  }, [sidePanel, meeting?.id, stage, peers.length, fetchLiveAttendance]);

  const handleOneClickAttendanceDownload = async (format: 'pdf' | 'csv' = 'pdf') => {
    if (!meeting) return;
    setDownloadingAttendance(true);
    try {
      const report = await fetchLiveAttendance();
      if (!report) return;
      if (format === 'csv') {
        downloadAttendanceCsv(report);
      } else {
        downloadAttendancePdf(report);
      }
      pushToast({
        type: 'success',
        title: `Live Attendance (${format.toUpperCase()}) downloaded`,
        description: `Present now: ${report.summary.currentlyPresent} · Left: ${report.summary.leftCount} · Total attended: ${report.summary.totalAttended}`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Attendance download failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDownloadingAttendance(false);
    }
  };

  // Meeting timer
  useEffect(() => {
    if (stage !== 'active') return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [stage]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  // Join meeting API + Socket room (automatically enters fullscreen meeting studio)
  const handleEnterMeeting = async () => {
    if (!meeting) return;
    document.documentElement.requestFullscreen?.().catch(() => undefined);
    try {
      const res = await apiRequest<{
        meetingId: string;
        admissionStatus: string;
        iceServers: RTCIceServer[];
      }>(`/meetings/${meeting.id}/join`, { method: 'POST' });

      if (res.iceServers?.length) setIceServers(res.iceServers);

      if (res.admissionStatus === 'WAITING') {
        setStage('waiting');
        socket?.emit('meeting:join', { meetingId: meeting.id, isMuted, isCameraOff });
      } else {
        setStage('active');
        setFullViewport(true);
        setIsFullscreen(Boolean(document.fullscreenElement));
        socket?.emit('meeting:join', { meetingId: meeting.id, isMuted, isCameraOff });
        if (meeting.channels[0]?.id) {
          socket?.emit('channel:join', meeting.channels[0].id);
          apiRequest<{ messages: typeof chatMessages }>(
            `/chat/channels/${meeting.channels[0].id}/messages`
          )
            .then((c) => setChatMessages(c.messages))
            .catch(() => undefined);
        }
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Cannot join meeting',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  // Socket events for host actions, waiting room, chat, reactions, captions
  useEffect(() => {
    if (!socket || !meeting) return;

    const onHostEvent = async (ev: { meetingId: string; action: string; targetUserId?: string }) => {
      if (ev.meetingId !== meeting.id) return;
      if (ev.action === 'END_MEETING') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => undefined);
        }
        setFullViewport(false);
        setStage('ended');
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        pushToast({ type: 'info', title: 'Host ended the meeting' });
      } else if (ev.action === 'MUTE_ALL' && !isHost) {
        localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = false));
        setIsMuted(true);
        pushToast({ type: 'warning', title: 'Host muted all participants' });
      } else if (ev.action === 'ADMIT' && ev.targetUserId === user?.id) {
        setStage('active');
        socket.emit('meeting:join', { meetingId: meeting.id, isMuted, isCameraOff });
        pushToast({ type: 'success', title: 'Host admitted you to the meeting' });
      } else if (
        (ev.action === 'REMOVE' || ev.action === 'DENY') &&
        ev.targetUserId === user?.id
      ) {
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        pushToast({ type: 'error', title: 'You were removed or denied entry by the host' });
        navigate('/meetings');
      }
      fetchMeeting();
    };

    const onWaitingUpdated = () => {
      fetchMeeting();
    };

    const onReaction = (burst: ReactionBurst) => {
      setReactions((prev) => [...prev.slice(-8), burst]);
      window.setTimeout(() => {
        setReactions((prev) => prev.filter((r) => r.id !== burst.id));
      }, 2600);
    };

    const onChatMsg = (msg: (typeof chatMessages)[number] & { channelId?: string }) => {
      if (msg.channelId === meeting.channels[0]?.id) {
        setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      }
    };

    const onCaption = async (data: { speaker: string; text: string; timestamp: string }) => {
      let translatedText: string | undefined;
      if (translateTo && aiAvailable) {
        try {
          const res = await apiRequest<{ translatedText: string }>('/ai/translate', {
            method: 'POST',
            body: JSON.stringify({ text: data.text, targetLanguage: translateTo }),
          });
          translatedText = res.translatedText;
        } catch {
          // Leave untranslated if error
        }
      }
      setCaptions((prev) => [
        ...prev.slice(-30),
        { id: `${Date.now()}-${Math.random()}`, ...data, translatedText },
      ]);
    };

    const onWhiteboardFocus = (data: {
      meetingId: string;
      active: boolean;
      presenterName?: string;
    }) => {
      if (data.meetingId !== meeting.id) return;
      setShowWhiteboard(data.active);
      setBoardPresenter(data.active ? data.presenterName || 'Teammate' : null);
      if (data.active) {
        pushToast({
          type: 'info',
          title: 'Meeting Whiteboard active',
          description: `${data.presenterName || 'A teammate'} opened the shared whiteboard — no screen share needed.`,
        });
      }
    };

    socket.on('meeting:host-event', onHostEvent);
    socket.on('meeting:waiting-updated', onWaitingUpdated);
    socket.on('meeting:reaction', onReaction);
    socket.on('chat:message', onChatMsg);
    socket.on('meeting:caption', onCaption);
    socket.on('meeting:whiteboard-focus', onWhiteboardFocus);

    return () => {
      socket.off('meeting:host-event', onHostEvent);
      socket.off('meeting:waiting-updated', onWaitingUpdated);
      socket.off('meeting:reaction', onReaction);
      socket.off('chat:message', onChatMsg);
      socket.off('meeting:caption', onCaption);
      socket.off('meeting:whiteboard-focus', onWhiteboardFocus);
    };
  }, [socket, meeting, user?.id, isHost, isMuted, isCameraOff, navigate, fetchMeeting, pushToast, translateTo, aiAvailable]);

  // Toggle Mic & Camera
  const toggleMic = useCallback(() => {
    if (micLockedForMe && isMuted) {
      pushToast({
        type: 'warning',
        title: 'Microphone locked',
        description: 'The Host or Team Leader has locked participant microphones.',
      });
      return;
    }
    const tracks = localStreamRef.current?.getAudioTracks() || [];
    const nextMuted = !isMuted;
    tracks.forEach((t) => (t.enabled = !nextMuted));
    setIsMuted(nextMuted);
    if (meeting && stage === 'active') {
      socket?.emit('meeting:media-state', { meetingId: meeting.id, isMuted: nextMuted });
    }
  }, [isMuted, meeting, stage, socket, micLockedForMe, pushToast]);

  const toggleCamera = useCallback(() => {
    if (camLockedForMe && isCameraOff) {
      pushToast({
        type: 'warning',
        title: 'Camera locked',
        description: 'The Host or Team Leader has disabled participant cameras.',
      });
      return;
    }
    const tracks = localStreamRef.current?.getVideoTracks() || [];
    const nextOff = !isCameraOff;
    tracks.forEach((t) => (t.enabled = !nextOff));
    setIsCameraOff(nextOff);
    if (meeting && stage === 'active') {
      socket?.emit('meeting:media-state', { meetingId: meeting.id, isCameraOff: nextOff });
    }
  }, [isCameraOff, meeting, stage, socket, camLockedForMe, pushToast]);

  // Enforce active locks immediately if Host/Team Leader updates settings mid-call
  useEffect(() => {
    if (stage !== 'active' || !meeting?.settings || isHost) return;
    if (!meeting.settings.allowMic && !isMuted) {
      localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = false));
      setIsMuted(true);
      pushToast({ type: 'warning', title: 'Host/Team Leader locked participant microphones' });
    }
    if (!meeting.settings.allowCamera && !isCameraOff) {
      localStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = false));
      setIsCameraOff(true);
      pushToast({ type: 'warning', title: 'Host/Team Leader disabled participant cameras' });
    }
    if (!meeting.settings.allowScreenShare && isScreenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setIsScreenSharing(false);
      pushToast({ type: 'warning', title: 'Host/Team Leader locked screen sharing' });
    }
  }, [
    stage,
    meeting?.settings?.allowMic,
    meeting?.settings?.allowCamera,
    meeting?.settings?.allowScreenShare,
    isHost,
    isMuted,
    isCameraOff,
    isScreenSharing,
    pushToast,
  ]);

  // Keyboard shortcuts inside active meeting: Ctrl/Cmd+Shift+M, Ctrl/Cmd+Shift+V
  useEffect(() => {
    if (stage !== 'active') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMic();
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        toggleCamera();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stage, toggleMic, toggleCamera]);

  // Screen Sharing (getDisplayMedia)
  const stopScreenShare = useCallback(async () => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    setIsScreenSharing(false);
    const camTrack = localStreamRef.current?.getVideoTracks()[0] || null;
    await replaceOutgoingTrack('video', camTrack);
    if (meeting) {
      socket?.emit('meeting:media-state', { meetingId: meeting.id, isScreenSharing: false });
    }
  }, [meeting, replaceOutgoingTrack, socket]);

  const startScreenShare = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      pushToast({
        type: 'error',
        title: 'Screen sharing unavailable',
        description: 'Requires a supported desktop browser over HTTPS or localhost.',
      });
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = displayStream;
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenTrack.onended = () => {
        stopScreenShare();
      };

      await replaceOutgoingTrack('video', screenTrack);
      setIsScreenSharing(true);
      setLayout('speaker');
      if (meeting) {
        socket?.emit('meeting:media-state', { meetingId: meeting.id, isScreenSharing: true });
      }
    } catch {
      pushToast({
        type: 'info',
        title: 'Screen sharing cancelled',
        description: 'Permission was not granted or dialog was dismissed.',
      });
    }
  };

  // Language Bridge live speech captions
  useEffect(() => {
    if (!captionsOn || stage !== 'active' || !meeting) return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      pushToast({
        type: 'warning',
        title: 'Browser speech recognition unavailable',
        description: 'Use Chrome or Edge for live browser captions.',
      });
      setCaptionsOn(false);
      return;
    }

    const recognition = new SpeechRec() as {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onresult: (ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void;
      onerror: () => void;
      start: () => void;
      stop: () => void;
    };
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = captionLang;

    recognition.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      if (!last || !last.isFinal) return;
      const text = last[0].transcript.trim();
      if (!text) return;

      const ts = formatTimer(elapsedSec);
      const speaker = user?.profile?.displayName || 'You';
      setCaptions((prev) => [
        ...prev.slice(-30),
        { id: `${Date.now()}`, speaker, text, timestamp: ts },
      ]);
      socket?.emit('meeting:caption', {
        meetingId: meeting.id,
        text,
        language: captionLang,
        timestamp: ts,
      });
      apiRequest(`/ai/meetings/${meeting.id}/transcript`, {
        method: 'POST',
        body: JSON.stringify({ speaker, text, timestamp: ts, language: captionLang }),
      }).catch(() => undefined);
    };

    recognition.onerror = () => undefined;
    try {
      recognition.start();
    } catch {
      // Ignore double-start
    }

    return () => {
      try {
        recognition.stop();
      } catch {
        // Ignore
      }
    };
  }, [captionsOn, stage, meeting, captionLang, socket, user, elapsedSec, pushToast]);

  const handleHostAction = async (
    action:
      | 'ADMIT'
      | 'DENY'
      | 'REMOVE'
      | 'LOCK'
      | 'UNLOCK'
      | 'MUTE_ALL'
      | 'END_MEETING'
      | 'TOGGLE_MIC_LOCK'
      | 'TOGGLE_CAMERA_LOCK'
      | 'TOGGLE_SCREEN_LOCK'
      | 'TOGGLE_CHAT_LOCK',
    targetUserId?: string
  ) => {
    if (!meeting) return;
    try {
      await apiRequest(`/meetings/${meeting.id}/host-action`, {
        method: 'PATCH',
        body: JSON.stringify({ action, targetUserId }),
      });
      socket?.emit('meeting:host-broadcast', { meetingId: meeting.id, action, targetUserId });
      await fetchMeeting();
      if (action === 'END_MEETING') {
        setStage('ended');
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Host action failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleLeave = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
    setFullViewport(false);
    if (meeting) {
      socket?.emit('meeting:leave', meeting.id);
      await apiRequest(`/meetings/${meeting.id}/leave`, { method: 'POST' }).catch(() => undefined);
    }
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    navigate('/meetings');
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatDraft.trim() || !meeting?.channels[0]?.id) return;
    const content = chatDraft.trim();
    setChatDraft('');
    try {
      const res = await apiRequest<{ message: (typeof chatMessages)[number] }>(
        `/chat/channels/${meeting.channels[0].id}/messages`,
        { method: 'POST', body: JSON.stringify({ content }) }
      );
      setChatMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Message failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (document.fullscreenElement || fullViewport) {
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => undefined);
      }
      setFullViewport(false);
      setIsFullscreen(false);
    } else {
      setFullViewport(true);
      await document.documentElement.requestFullscreen?.().catch(() => undefined);
      setIsFullscreen(true);
    }
  };

  if (loading) return <Skeleton className="h-[75vh] w-full" />;

  if (error || !meeting) {
    return (
      <Card className="mx-auto max-w-lg text-center py-12">
        <h2 className="font-display text-xl font-bold">Meeting Unavailable</h2>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">{error || 'Room not found.'}</p>
        <Button className="mt-5" onClick={() => navigate('/meetings')}>
          Back to Meetings
        </Button>
      </Card>
    );
  }

  if (stage === 'ended') {
    return (
      <Card className="mx-auto max-w-lg text-center py-12 space-y-4">
        <Badge tone="neutral">Meeting Ended</Badge>
        <h2 className="font-display text-2xl font-bold">{meeting.title}</h2>
        <p className="text-sm text-[var(--text-secondary)]">
          This session has concluded. Visit AI Assistant & Meeting Memory to inspect any saved
          transcripts or generate a summary.
        </p>
        <div className="flex justify-center gap-3">
          <Button variant="secondary" onClick={() => navigate('/meetings')}>
            All Meetings
          </Button>
          <Button onClick={() => navigate('/ai')}>Open Meeting Memory</Button>
        </div>
      </Card>
    );
  }

  // PRE-JOIN LOBBY
  if (stage === 'lobby') {
    const cams = devices.filter((d) => d.kind === 'videoinput');
    const mics = devices.filter((d) => d.kind === 'audioinput');
    const speakers = devices.filter((d) => d.kind === 'audiooutput');

    return (
      <div className="mx-auto max-w-5xl grid grid-cols-1 gap-6 lg:grid-cols-12 items-center">
        <div className="lg:col-span-7 space-y-4">
          <VideoTile
            stream={localStream}
            displayName={user?.profile?.displayName || 'You'}
            isLocal
            isMuted={isMuted}
            isCameraOff={isCameraOff}
            isSpeaking={localSpeaking}
            spotlight
          />
          <div className="flex justify-center gap-3">
            <Button
              variant={isMuted ? 'danger' : 'secondary'}
              onClick={toggleMic}
              leftIcon={isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            >
              {isMuted ? 'Mic Off' : 'Mic On'}
            </Button>
            <Button
              variant={isCameraOff ? 'danger' : 'secondary'}
              onClick={toggleCamera}
              leftIcon={isCameraOff ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
            >
              {isCameraOff ? 'Camera Off' : 'Camera On'}
            </Button>
          </div>
        </div>

        <Card className="lg:col-span-5 space-y-4">
          <div>
            <Badge tone="cyan" dot>
              {meeting.code}
            </Badge>
            <h1 className="mt-2 font-display text-2xl font-bold">{meeting.title}</h1>
            {meeting.description && (
              <p className="mt-1 text-xs text-[var(--text-secondary)]">{meeting.description}</p>
            )}
          </div>

          {mediaWarning && (
            <div className="rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning)]">
              {mediaWarning}
            </div>
          )}

          <div className="space-y-2.5 text-xs">
            {cams.length > 0 && (
              <div>
                <label className="block mb-1 text-[var(--text-secondary)]">Camera</label>
                <select
                  value={selectedCam}
                  onChange={(e) => {
                    setSelectedCam(e.target.value);
                    initLocalMedia(e.target.value, selectedMic || undefined);
                  }}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2"
                >
                  {cams.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Camera ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {mics.length > 0 && (
              <div>
                <label className="block mb-1 text-[var(--text-secondary)]">Microphone</label>
                <select
                  value={selectedMic}
                  onChange={(e) => {
                    setSelectedMic(e.target.value);
                    initLocalMedia(selectedCam || undefined, e.target.value);
                  }}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2"
                >
                  {mics.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {speakers.length > 0 && (
              <div>
                <label className="block mb-1 text-[var(--text-secondary)]">Speaker Output</label>
                <select
                  value={selectedSpeaker}
                  onChange={(e) => setSelectedSpeaker(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2"
                >
                  {speakers.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Speaker ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {meeting.recordingConsentRequired && (
            <label className="flex items-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-3 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 accent-[var(--accent-primary)]"
              />
              <span>
                WebRTC media uses DTLS-SRTP transport encryption. Optional live captions or AI
                summaries are only processed when explicitly enabled by participants.
              </span>
            </label>
          )}

          <Button
            size="lg"
            className="w-full"
            disabled={meeting.recordingConsentRequired && !consentAccepted}
            onClick={handleEnterMeeting}
          >
            {meeting.waitingRoomEnabled && !isHost ? 'Request Admission' : 'Join Meeting Now'}
          </Button>
        </Card>
      </div>
    );
  }

  // WAITING ROOM
  if (stage === 'waiting') {
    return (
      <Card className="mx-auto max-w-md text-center py-12 space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-primary)]">
          <ShieldAlert className="h-7 w-7 animate-pulse" />
        </div>
        <h2 className="font-display text-xl font-bold">Waiting Room</h2>
        <p className="text-sm text-[var(--text-secondary)]">
          The host of <strong>{meeting.title}</strong> has been notified. You will enter
          automatically once admitted.
        </p>
        <Button variant="secondary" onClick={handleLeave}>
          Leave Waiting Room
        </Button>
      </Card>
    );
  }

  const waitingParticipants = meeting.participants.filter((p) => p.admissionStatus === 'WAITING');
  const presenterPeer = peers.find((p) => p.isScreenSharing);
  const pinnedPeer = peers.find((p) => p.socketId === pinnedSocketId);

  // ACTIVE MEETING STUDIO
  return (
    <div
      ref={containerRef}
      className={`nexora-video-stage flex flex-col overflow-hidden ${
        fullViewport
          ? 'fixed inset-0 z-40 rounded-none bg-[#071F14] p-2 gap-1.5'
          : showWhiteboard
          ? 'relative h-[calc(100vh-5.75rem)] gap-1.5 p-2'
          : 'relative h-[calc(100vh-7.5rem)] gap-2.5 p-3'
      }`}
    >
      {/* Top Studio Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[var(--bg-glass)] px-3 ${
          showWhiteboard || fullViewport ? 'py-1' : 'px-4 py-2'
        }`}
      >
        <div className="flex items-center gap-2">
          <Badge tone="success" dot className="px-2 py-0.5 text-[11px]">
            LIVE
          </Badge>
          <h2 className="font-display text-xs sm:text-sm font-semibold text-white truncate max-w-[240px] sm:max-w-none">
            {meeting.title}
          </h2>
          <span className="text-[11px] text-[var(--text-secondary)]">
            {meeting.code} · {formatTimer(elapsedSec)} · {peers.length + 1} in room
          </span>
          {meeting.isLocked && (
            <Badge tone="warning" className="px-2 py-0.5 text-[11px]">
              Locked
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isHost && (
            <div className="relative">
              <Button
                size="sm"
                variant="primary"
                className="h-7 px-2 text-xs"
                isLoading={downloadingAttendance}
                onClick={() => {
                  const next = !attendanceMenuOpen;
                  setAttendanceMenuOpen(next);
                  if (next) fetchLiveAttendance().catch(() => undefined);
                }}
                title="Choose Excel Sheet or PDF Attendance Report"
                leftIcon={<ClipboardCheck className="h-3 w-3" />}
              >
                Attendance ▾
              </Button>
              {attendanceMenuOpen && (
                <div className="absolute right-0 top-9 z-50 w-56 rounded-2xl border border-[#D9F45A]/30 bg-[#0D3824] p-2 shadow-2xl">
                  <div className="mb-1.5 border-b border-white/10 px-2 pb-1.5">
                    <p className="text-xs font-bold text-[#F5F8F2]">Download Attendance</p>
                    <p className="text-[11px] text-[#B7CDBB]">
                      {attendanceReport
                        ? `Present: ${attendanceReport.summary.currentlyPresent} · Left: ${attendanceReport.summary.leftCount}`
                        : 'Loading live status...'}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAttendanceMenuOpen(false);
                        handleOneClickAttendanceDownload('csv');
                      }}
                      className="flex items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[#F5F8F2] hover:bg-[#238653] cursor-pointer"
                    >
                      <span>Excel Sheet (.csv)</span>
                      <Download className="h-3.5 w-3.5 text-[#D9F45A]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAttendanceMenuOpen(false);
                        handleOneClickAttendanceDownload('pdf');
                      }}
                      className="flex items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[#F5F8F2] hover:bg-[#238653] cursor-pointer"
                    >
                      <span>PDF Report (.pdf)</span>
                      <Download className="h-3.5 w-3.5 text-[#D9F45A]" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            onClick={() => {
              navigator.clipboard.writeText(window.location.href);
              pushToast({ type: 'info', title: 'Meeting link copied' });
            }}
            leftIcon={<Copy className="h-3 w-3" />}
          >
            Copy
          </Button>
          {!showWhiteboard && (
            <>
              <Button
                size="sm"
                className="h-7 px-2 text-xs"
                variant={layout === 'grid' ? 'primary' : 'secondary'}
                onClick={() => setLayout('grid')}
                leftIcon={<LayoutGrid className="h-3 w-3" />}
              >
                Grid
              </Button>
              <Button
                size="sm"
                className="h-7 px-2 text-xs"
                variant={layout === 'speaker' ? 'primary' : 'secondary'}
                onClick={() => setLayout('speaker')}
                leftIcon={<Focus className="h-3 w-3" />}
              >
                Focus
              </Button>
            </>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle fullscreen"
            title={fullViewport || isFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white cursor-pointer"
          >
            {fullViewport || isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Main Stage (Video Tiles OR 2-Part Split Meeting Whiteboard + Small Corner Video Rail) + Optional Side Drawer */}
      <div className="relative flex min-h-0 flex-1 gap-2.5">
        <div
          className={
            showWhiteboard
              ? 'relative flex flex-1 flex-col overflow-hidden'
              : 'relative flex-1 overflow-y-auto'
          }
        >
          {showWhiteboard ? (
            <div className="flex h-full flex-col sm:flex-row gap-2 overflow-hidden">
              {/* Part 1 (Large): Full-Height Whiteboard & Big PDF Canvas */}
              <div className="min-w-0 min-h-[280px] flex-1">
                <CollaborativeWhiteboard
                  meetingId={meeting.id}
                  compact
                  forceReadOnly={Boolean(
                    meeting.settings && !meeting.settings.allowWhiteboard && !isHost
                  )}
                  onPresentToMeeting={() => {
                    socket?.emit('meeting:whiteboard-focus', {
                      meetingId: meeting.id,
                      active: true,
                    });
                    pushToast({
                      type: 'success',
                      title: 'Whiteboard shared with all participants',
                      description: 'Everyone in this meeting sees the live board without screen sharing.',
                    });
                  }}
                />
              </div>

              {/* Part 2 (Small Side Corner): Participant Camera Thumbnails */}
              <div className="flex shrink-0 flex-row sm:flex-col gap-2 overflow-auto rounded-2xl border border-white/10 bg-[#0D3824]/70 p-2 sm:w-36 md:w-40 lg:w-44 xl:w-48">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-[#91CBA3]">
                    Room ({peers.length + 1})
                  </span>
                  {boardPresenter && (
                    <Badge tone="cyan" dot>
                      Live
                    </Badge>
                  )}
                </div>
                <div className="w-32 sm:w-full shrink-0">
                  <VideoTile
                    stream={localStream}
                    displayName={user?.profile?.displayName || 'You'}
                    isLocal
                    isMuted={isMuted}
                    isCameraOff={isCameraOff}
                    isHandRaised={isHandRaised}
                    isSpeaking={localSpeaking}
                    role={isHost ? 'HOST' : 'PARTICIPANT'}
                  />
                </div>
                {peers.map((p) => (
                  <div key={p.socketId} className="w-32 sm:w-full shrink-0">
                    <VideoTile
                      stream={p.stream}
                      displayName={p.displayName}
                      isMuted={p.isMuted}
                      isCameraOff={p.isCameraOff}
                      isScreenSharing={p.isScreenSharing}
                      isHandRaised={p.isHandRaised}
                      role={p.role}
                      speakerDeviceId={selectedSpeaker}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : layout === 'speaker' || isScreenSharing || presenterPeer ? (
            <div className="flex h-full flex-col gap-3">
              <div className="flex-1 min-h-0">
                {isScreenSharing ? (
                  <VideoTile
                    stream={screenStreamRef.current}
                    displayName={`${user?.profile?.displayName || 'You'} (Screen)`}
                    isLocal
                    isMuted={isMuted}
                    isCameraOff={false}
                    isScreenSharing
                    spotlight
                  />
                ) : presenterPeer || pinnedPeer ? (
                  <VideoTile
                    stream={(presenterPeer || pinnedPeer)!.stream}
                    displayName={(presenterPeer || pinnedPeer)!.displayName}
                    isMuted={(presenterPeer || pinnedPeer)!.isMuted}
                    isCameraOff={(presenterPeer || pinnedPeer)!.isCameraOff}
                    isScreenSharing={(presenterPeer || pinnedPeer)!.isScreenSharing}
                    isHandRaised={(presenterPeer || pinnedPeer)!.isHandRaised}
                    speakerDeviceId={selectedSpeaker}
                    spotlight
                  />
                ) : (
                  <VideoTile
                    stream={localStream}
                    displayName={user?.profile?.displayName || 'You'}
                    isLocal
                    isMuted={isMuted}
                    isCameraOff={isCameraOff}
                    isHandRaised={isHandRaised}
                    isSpeaking={localSpeaking}
                    role={isHost ? 'HOST' : 'PARTICIPANT'}
                    spotlight
                  />
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <VideoTile
                  stream={localStream}
                  displayName={user?.profile?.displayName || 'You'}
                  isLocal
                  isMuted={isMuted}
                  isCameraOff={isCameraOff}
                  isHandRaised={isHandRaised}
                  isSpeaking={localSpeaking}
                  role={isHost ? 'HOST' : 'PARTICIPANT'}
                />
                {peers.map((p) => (
                  <VideoTile
                    key={p.socketId}
                    stream={p.stream}
                    displayName={p.displayName}
                    isMuted={p.isMuted}
                    isCameraOff={p.isCameraOff}
                    isScreenSharing={p.isScreenSharing}
                    isHandRaised={p.isHandRaised}
                    role={p.role}
                    speakerDeviceId={selectedSpeaker}
                    onPin={() => setPinnedSocketId(p.socketId)}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div
              className={`grid h-full gap-3 ${
                peers.length === 0
                  ? 'grid-cols-1'
                  : peers.length === 1
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              <VideoTile
                stream={localStream}
                displayName={user?.profile?.displayName || 'You'}
                isLocal
                isMuted={isMuted}
                isCameraOff={isCameraOff}
                isHandRaised={isHandRaised}
                isSpeaking={localSpeaking}
                role={isHost ? 'HOST' : 'PARTICIPANT'}
              />
              {peers.map((p) => (
                <VideoTile
                  key={p.socketId}
                  stream={p.stream}
                  displayName={p.displayName}
                  isMuted={p.isMuted}
                  isCameraOff={p.isCameraOff}
                  isScreenSharing={p.isScreenSharing}
                  isHandRaised={p.isHandRaised}
                  role={p.role}
                  speakerDeviceId={selectedSpeaker}
                  onPin={() => {
                    setPinnedSocketId(p.socketId);
                    setLayout('speaker');
                  }}
                />
              ))}
            </div>
          )}

          {/* Floating Reactions */}
          <div className="pointer-events-none absolute right-6 bottom-6 flex flex-col items-end gap-1.5">
            <AnimatePresence>
              {reactions.map((r) => (
                <motion.div
                  key={r.id}
                  initial={{ opacity: 0, y: 12, scale: 0.8 }}
                  animate={{ opacity: 1, y: -12, scale: 1 }}
                  exit={{ opacity: 0, y: -32 }}
                  className="rounded-full bg-black/70 px-3 py-1 text-sm text-white backdrop-blur-md"
                >
                  {r.emoji} <span className="text-xs text-[var(--text-secondary)]">{r.displayName}</span>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          {/* Live Caption Overlay */}
          {captionsOn && captions.length > 0 && (() => {
            const latestCaption = captions[captions.length - 1];
            if (!latestCaption) return null;
            return (
              <div className="pointer-events-none absolute right-4 bottom-4 left-4 mx-auto max-w-2xl rounded-xl bg-black/75 px-4 py-2.5 text-center backdrop-blur-md">
                <p className="text-xs font-medium text-white">
                  <span className="text-[var(--accent-secondary)]">{latestCaption.speaker}: </span>
                  {latestCaption.text}
                </p>
                {latestCaption.translatedText && (
                  <p className="mt-0.5 text-xs text-[var(--success)]">
                    {latestCaption.translatedText}
                  </p>
                )}
              </div>
            );
          })()}
        </div>

        {/* Collapsible Side Drawer */}
        {sidePanel !== 'none' && (
          <div className="w-80 shrink-0 flex flex-col rounded-2xl border border-white/10 bg-[var(--bg-secondary)] p-4 text-[var(--text-primary)] overflow-hidden">
            {sidePanel === 'chat' && (
              <>
                <h3 className="font-display text-sm font-semibold pb-3 border-b border-white/10">
                  Meeting Chat
                </h3>
                <div className="flex-1 space-y-2.5 overflow-y-auto py-3">
                  {chatMessages.map((msg) => (
                    <div key={msg.id} className="rounded-xl bg-white/5 p-2.5">
                      <p className="text-xs font-semibold text-[var(--accent-secondary)]">
                        {msg.sender.profile?.displayName || 'Participant'}
                      </p>
                      <p className="mt-0.5 text-xs text-white/90">{msg.content}</p>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleSendChat} className="flex gap-2 pt-2 border-t border-white/10">
                  <input
                    value={chatDraft}
                    disabled={chatLockedForMe}
                    onChange={(e) => setChatDraft(e.target.value)}
                    placeholder={chatLockedForMe ? 'Chat locked by Host/Leader' : 'Send a message...'}
                    className="flex-1 rounded-xl border border-white/10 bg-[var(--bg-input)] px-3 py-2 text-xs text-white focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
                  />
                  <Button size="icon" type="submit" disabled={chatLockedForMe}>
                    <Send className="h-3.5 w-3.5" />
                  </Button>
                </form>
              </>
            )}

            {sidePanel === 'participants' && (
              <div className="flex-1 overflow-y-auto space-y-4">
                <h3 className="font-display text-sm font-semibold pb-2 border-b border-white/10">
                  Participants ({peers.length + 1})
                </h3>

                <div className="space-y-2 rounded-xl border border-[#D9F45A]/25 bg-[#10452C]/45 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#D9F45A]">
                      Live Attendance
                    </span>
                    {attendanceReport && (
                      <span className="text-[11px] text-[#B7CDBB]">
                        Present: {attendanceReport.summary.currentlyPresent} · Left:{' '}
                        {attendanceReport.summary.leftCount}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      size="sm"
                      isLoading={downloadingAttendance}
                      onClick={() => handleOneClickAttendanceDownload('pdf')}
                      leftIcon={<Download className="h-3 w-3" />}
                    >
                      PDF Report
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      isLoading={downloadingAttendance}
                      onClick={() => handleOneClickAttendanceDownload('csv')}
                      leftIcon={<Download className="h-3 w-3" />}
                    >
                      CSV Sheet
                    </Button>
                  </div>
                  {attendanceReport && attendanceReport.records.length > 0 && (
                    <div className="max-h-36 space-y-1 overflow-y-auto pt-1">
                      {attendanceReport.records.map((rec) => (
                        <div
                          key={rec.userId}
                          className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-2 py-1 text-[11px]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-white">{rec.displayName}</p>
                            <p className="text-[10px] text-[#B7CDBB]">
                              In: {formatAttendanceTime(rec.firstJoinedAt)} ·{' '}
                              {rec.liveStatus === 'PRESENT'
                                ? 'Live'
                                : `Out: ${formatAttendanceTime(rec.leftAt)}`}
                            </p>
                          </div>
                          <Badge
                            tone={rec.liveStatus === 'PRESENT' ? 'success' : 'warning'}
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {rec.liveStatus === 'PRESENT' ? rec.durationFormatted : 'Left'}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {isHost && (
                  <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                      Host &amp; Team Leader Controls
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleHostAction('MUTE_ALL')}
                        leftIcon={<VolumeX className="h-3.5 w-3.5" />}
                      >
                        Mute All
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleHostAction(meeting.isLocked ? 'UNLOCK' : 'LOCK')}
                        leftIcon={
                          meeting.isLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />
                        }
                      >
                        {meeting.isLocked ? 'Unlock Room' : 'Lock Room'}
                      </Button>
                      <Button
                        size="sm"
                        variant={meeting.settings?.allowMic === false ? 'danger' : 'secondary'}
                        onClick={() => handleHostAction('TOGGLE_MIC_LOCK')}
                      >
                        {meeting.settings?.allowMic === false ? 'Mics Locked' : 'Mics Open'}
                      </Button>
                      <Button
                        size="sm"
                        variant={meeting.settings?.allowCamera === false ? 'danger' : 'secondary'}
                        onClick={() => handleHostAction('TOGGLE_CAMERA_LOCK')}
                      >
                        {meeting.settings?.allowCamera === false ? 'Cams Locked' : 'Cams Open'}
                      </Button>
                      <Button
                        size="sm"
                        variant={meeting.settings?.allowScreenShare === false ? 'danger' : 'secondary'}
                        onClick={() => handleHostAction('TOGGLE_SCREEN_LOCK')}
                      >
                        {meeting.settings?.allowScreenShare === false ? 'Share Locked' : 'Share Open'}
                      </Button>
                      <Button
                        size="sm"
                        variant={meeting.settings?.allowChat === false ? 'danger' : 'secondary'}
                        onClick={() => handleHostAction('TOGGLE_CHAT_LOCK')}
                      >
                        {meeting.settings?.allowChat === false ? 'Chat Locked' : 'Chat Open'}
                      </Button>
                    </div>
                  </div>
                )}

                {isHost && waitingParticipants.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase text-[var(--warning)]">
                      Waiting Room ({waitingParticipants.length})
                    </p>
                    {waitingParticipants.map((wp) => (
                      <div
                        key={wp.id}
                        className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-xs"
                      >
                        <span className="truncate">
                          {wp.user.profile?.displayName || wp.user.email}
                        </span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => handleHostAction('ADMIT', wp.userId)}
                            className="rounded-lg bg-[var(--success-soft)] p-1 text-[var(--success)] cursor-pointer"
                            title="Admit"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleHostAction('DENY', wp.userId)}
                            className="rounded-lg bg-[var(--danger-soft)] p-1 text-[var(--danger)] cursor-pointer"
                            title="Deny"
                          >
                            <UserX className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-xs">
                    <span>{user?.profile?.displayName || 'You'} (You)</span>
                    <Badge tone={isMuted ? 'danger' : 'success'}>
                      {isMuted ? 'Muted' : 'Live'}
                    </Badge>
                  </div>
                  {peers.map((p) => (
                    <div
                      key={p.socketId}
                      className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-xs"
                    >
                      <span className="truncate">{p.displayName}</span>
                      <div className="flex items-center gap-1.5">
                        {isHost && p.userId !== meeting.hostId && (
                          <button
                            type="button"
                            onClick={() => handleHostAction('REMOVE', p.userId)}
                            title="Remove participant"
                            className="text-[var(--danger)] hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {sidePanel === 'guardian' && (
              <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <h3 className="font-display text-sm font-semibold">Smart Connection Guardian</h3>
                  <Badge
                    tone={
                      stats.quality === 'excellent'
                        ? 'success'
                        : stats.quality === 'fair'
                        ? 'warning'
                        : stats.quality === 'poor'
                        ? 'danger'
                        : 'cyan'
                    }
                  >
                    {stats.quality.toUpperCase()}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-white/5 p-3">
                    <p className="text-[var(--text-secondary)]">Latency (RTT)</p>
                    <p className="mt-1 font-mono text-base font-bold">
                      {stats.rttMs !== null ? `${stats.rttMs} ms` : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/5 p-3">
                    <p className="text-[var(--text-secondary)]">Packet Loss</p>
                    <p className="mt-1 font-mono text-base font-bold">
                      {stats.packetLossPct !== null ? `${stats.packetLossPct}%` : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/5 p-3">
                    <p className="text-[var(--text-secondary)]">Jitter</p>
                    <p className="mt-1 font-mono text-base font-bold">
                      {stats.jitterMs !== null ? `${stats.jitterMs} ms` : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/5 p-3">
                    <p className="text-[var(--text-secondary)]">Bitrate</p>
                    <p className="mt-1 font-mono text-base font-bold">
                      {stats.bitrateKbps !== null ? `${stats.bitrateKbps} kbps` : '—'}
                    </p>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 p-3 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lowBandwidth}
                    onChange={(e) => setLowBandwidth(e.target.checked)}
                    className="mt-0.5 accent-[var(--accent-primary)]"
                  />
                  <div>
                    <p className="font-semibold">Low-Bandwidth Audio Priority</p>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Caps outgoing video bitrate to 200 kbps to preserve clear voice audio.
                    </p>
                  </div>
                </label>
              </div>
            )}

            {sidePanel === 'captions' && (
              <div className="flex flex-1 flex-col min-h-0 space-y-3">
                <h3 className="font-display text-sm font-semibold border-b border-white/10 pb-2">
                  Language Bridge
                </h3>
                <div className="space-y-2 text-xs">
                  <label className="block text-[var(--text-secondary)]">Spoken Language</label>
                  <select
                    value={captionLang}
                    onChange={(e) => setCaptionLang(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[var(--bg-input)] px-3 py-2"
                  >
                    <option value="en-US">English (US)</option>
                    <option value="es-ES">Spanish</option>
                    <option value="fr-FR">French</option>
                    <option value="de-DE">German</option>
                    <option value="hi-IN">Hindi</option>
                  </select>

                  <label className="block text-[var(--text-secondary)]">Translate Captions To</label>
                  <select
                    value={translateTo}
                    onChange={(e) => setTranslateTo(e.target.value)}
                    disabled={!aiAvailable}
                    className="w-full rounded-xl border border-white/10 bg-[var(--bg-input)] px-3 py-2 disabled:opacity-50"
                  >
                    <option value="">Off (Original language)</option>
                    <option value="Spanish">Spanish</option>
                    <option value="French">French</option>
                    <option value="German">German</option>
                    <option value="Japanese">Japanese</option>
                  </select>
                  {!aiAvailable && (
                    <p className="text-xs text-[var(--warning)]">
                      Translation unavailable — configure GEMINI_API_KEY or OPENAI_API_KEY in server .env.
                    </p>
                  )}
                </div>

                <Button
                  size="sm"
                  variant={captionsOn ? 'danger' : 'primary'}
                  onClick={() => setCaptionsOn((v) => !v)}
                >
                  {captionsOn ? 'Stop Live Captions' : 'Start Live Captions'}
                </Button>

                <div className="flex-1 overflow-y-auto space-y-2 pt-2">
                  {captions.map((c) => (
                    <div key={c.id} className="rounded-xl bg-white/5 p-2 text-xs">
                      <span className="font-semibold text-[var(--accent-secondary)]">{c.speaker}: </span>
                      <span>{c.text}</span>
                      {c.translatedText && (
                        <p className="mt-0.5 text-[var(--success)]">{c.translatedText}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Meeting Toolbar */}
      <div className="relative flex flex-wrap items-center justify-between gap-1 rounded-xl border border-white/10 bg-[var(--bg-glass-strong)] px-2.5 py-1">
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant={isMuted ? 'danger' : 'secondary'}
            disabled={micLockedForMe && isMuted}
            onClick={toggleMic}
            leftIcon={isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          >
            {micLockedForMe && isMuted ? 'Mic Locked' : isMuted ? 'Unmute' : 'Mute'}
          </Button>
          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant={isCameraOff ? 'danger' : 'secondary'}
            disabled={camLockedForMe && isCameraOff}
            onClick={toggleCamera}
            leftIcon={isCameraOff ? <VideoOff className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
          >
            {camLockedForMe && isCameraOff ? 'Cam Locked' : isCameraOff ? 'Video' : 'Stop Video'}
          </Button>
          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant={isScreenSharing ? 'success' : 'secondary'}
            disabled={screenLockedForMe && !isScreenSharing}
            onClick={isScreenSharing ? stopScreenShare : startScreenShare}
            leftIcon={
              isScreenSharing ? <MonitorOff className="h-3.5 w-3.5" /> : <MonitorUp className="h-3.5 w-3.5" />
            }
          >
            {screenLockedForMe ? 'Locked' : isScreenSharing ? 'Stop Share' : 'Share'}
          </Button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant={isHandRaised ? 'primary' : 'secondary'}
            onClick={() => {
              const next = !isHandRaised;
              setIsHandRaised(next);
              socket?.emit('meeting:media-state', { meetingId: meeting.id, isHandRaised: next });
            }}
            leftIcon={<Hand className="h-3.5 w-3.5" />}
          >
            Hand
          </Button>

          <div className="relative">
            <Button
              size="sm"
              className="h-7 px-2 text-xs"
              variant="secondary"
              onClick={() => setEmojiMenuOpen((v) => !v)}
              leftIcon={<Smile className="h-3.5 w-3.5" />}
            >
              React
            </Button>
            {emojiMenuOpen && (
              <div className="absolute bottom-10 left-0 flex gap-1 rounded-2xl border border-white/10 bg-[var(--bg-card)] p-1.5 shadow-xl z-30">
                {REACTION_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      socket?.emit('meeting:reaction', { meetingId: meeting.id, emoji: em });
                      setEmojiMenuOpen(false);
                    }}
                    className="rounded-xl p-1.5 text-lg hover:bg-white/10 cursor-pointer"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>

          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant={showWhiteboard ? 'primary' : 'secondary'}
            onClick={() => {
              const next = !showWhiteboard;
              setShowWhiteboard(next);
              if (next) {
                socket?.emit('meeting:whiteboard-focus', {
                  meetingId: meeting.id,
                  active: true,
                });
              }
            }}
            leftIcon={<PenTool className="h-3.5 w-3.5" />}
          >
            {showWhiteboard ? 'Video' : 'Whiteboard'}
          </Button>
          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant={sidePanel === 'captions' ? 'primary' : 'secondary'}
            onClick={() => setSidePanel((p) => (p === 'captions' ? 'none' : 'captions'))}
            leftIcon={<Languages className="h-3.5 w-3.5" />}
          >
            Captions
          </Button>
          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant={sidePanel === 'guardian' ? 'primary' : 'secondary'}
            onClick={() => setSidePanel((p) => (p === 'guardian' ? 'none' : 'guardian'))}
            leftIcon={<Activity className="h-3.5 w-3.5" />}
          >
            Net
          </Button>
          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant={sidePanel === 'chat' ? 'primary' : 'secondary'}
            onClick={() => setSidePanel((p) => (p === 'chat' ? 'none' : 'chat'))}
            leftIcon={<MessageSquare className="h-3.5 w-3.5" />}
          >
            Chat
          </Button>
          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant={sidePanel === 'participants' ? 'primary' : 'secondary'}
            onClick={() => setSidePanel((p) => (p === 'participants' ? 'none' : 'participants'))}
            leftIcon={<Users className="h-3.5 w-3.5" />}
          >
            People
          </Button>
        </div>

        <div className="flex items-center gap-1">
          {isHost && (
            <Button
              size="sm"
              className="h-7 px-2 text-xs"
              variant="danger"
              onClick={() => handleHostAction('END_MEETING')}
              leftIcon={<Power className="h-3.5 w-3.5" />}
            >
              End
            </Button>
          )}
          <Button
            size="sm"
            className="h-7 px-2 text-xs"
            variant="danger"
            onClick={handleLeave}
            leftIcon={<PhoneOff className="h-3.5 w-3.5" />}
          >
            Leave
          </Button>
        </div>
      </div>
    </div>
  );
};
