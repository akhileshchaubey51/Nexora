import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  MonitorOff,
  Maximize2,
  PhoneOff,
  Plus,
  LogIn,
  Search,
  Send,
  Paperclip,
  Users,
  Clock,
  CheckCircle2,
  ArrowUpRight,
  Volume2,
  Hand,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { apiRequest, getAccessToken, uploadFileWithProgress } from '../services/api';
import { useWebRTC } from '../hooks/useWebRTC';
import { VideoTile } from '../components/meeting/VideoTile';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { DashboardSkeleton, DotsLoader } from '../components/ui/Skeleton';
import { EmptyState } from '../components/ui/EmptyState';
import { useToast } from '../components/ui/Toast';

interface DashboardPayload {
  stats: {
    upcomingMeetingsCount: number;
    unreadMessagesCount: number;
    unreadNotifications: number;
    pendingTasksCount: number;
    completedTasksCount: number;
    totalTasksCount: number;
    taskCompletionRate: number;
    totalMeetingsThisWeek: number;
    totalFilesCount: number;
  };
  upcomingMeetings: Array<{
    id: string;
    code: string;
    title: string;
    status: string;
    scheduledAt: string | null;
    host: { profile?: { displayName: string } | null };
    _count: { participants: number };
  }>;
  recentMeetings: Array<{
    id: string;
    code: string;
    title: string;
    startedAt?: string | null;
    endedAt: string | null;
    summary?: { summaryText: string } | null;
  }>;
  activeRooms: Array<{
    id: string;
    name: string;
    _count: { members: number; tasks: number; files: number };
  }>;
  recentConversations: Array<{
    id: string;
    name: string;
    unreadCount: number;
    lastMessage: { content: string; createdAt: string } | null;
  }>;
  pendingTasks: Array<{
    id: string;
    title: string;
    priority: string;
    status: string;
    dueDate: string | null;
    project: { name: string; color: string } | null;
  }>;
}

interface ChatChannel {
  id: string;
  name: string | null;
  type: string;
  unreadCount: number;
  members: Array<{
    userId: string;
    user: { id: string; email: string; profile?: { displayName: string } | null };
  }>;
}

interface ChatMsg {
  id: string;
  channelId: string;
  senderId: string;
  content: string;
  createdAt: string;
  sender: { id: string; email: string; profile?: { displayName: string } | null };
  reactions: Array<{ id: string; emoji: string }>;
  attachments: Array<{ id: string; file: { id: string; originalName: string } }>;
}

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const { socket, connected } = useSocket();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meetingSearch, setMeetingSearch] = useState('');

  // Live Central Meeting Stage State (Real WebRTC)
  const [liveActive, setLiveActive] = useState(false);
  const [activeMeeting, setActiveMeeting] = useState<{ id: string; code: string; title: string } | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [iceServers, setIceServers] = useState<RTCIceServer[]>([
    { urls: 'stun:stun.l.google.com:19302' },
  ]);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);

  // Right Chat Room Sidebar State (Real Socket.IO + DB)
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [typingUsers, setTypingUsers] = useState<string[]>([]);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dash, chRes] = await Promise.all([
        apiRequest<DashboardPayload>('/dashboard'),
        apiRequest<{ channels: ChatChannel[] }>('/chat/channels'),
      ]);
      setData(dash);
      setChannels(chRes.channels);
      if (!activeChannelId && chRes.channels[0]) {
        setActiveChannelId(chRes.channels[0].id);
      }
      if (!activeMeeting && dash.upcomingMeetings[0]) {
        setActiveMeeting({
          id: dash.upcomingMeetings[0].id,
          code: dash.upcomingMeetings[0].code,
          title: dash.upcomingMeetings[0].title,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load dashboard.';
      setError(msg);
      pushToast({ type: 'error', title: 'Dashboard error', description: msg });
    } finally {
      setLoading(false);
    }
  }, [activeChannelId, activeMeeting, pushToast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Load Right Chat Sidebar Messages
  useEffect(() => {
    if (!activeChannelId) return;
    apiRequest<{ messages: ChatMsg[] }>(`/chat/channels/${activeChannelId}/messages`)
      .then((res) => {
        setChatMessages(res.messages);
        window.setTimeout(() => chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      })
      .catch(() => undefined);
  }, [activeChannelId]);

  useEffect(() => {
    if (!socket || !activeChannelId) return;
    socket.emit('channel:join', activeChannelId);

    const onMsg = (msg: ChatMsg) => {
      if (msg.channelId !== activeChannelId) return;
      setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      window.setTimeout(() => chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    };
    const onTyping = (d: { channelId: string; userId: string; displayName: string; isTyping: boolean }) => {
      if (d.channelId !== activeChannelId || d.userId === user?.id) return;
      setTypingUsers((prev) =>
        d.isTyping
          ? Array.from(new Set([...prev, d.displayName]))
          : prev.filter((n) => n !== d.displayName)
      );
    };

    socket.on('chat:message', onMsg);
    socket.on('chat:typing', onTyping);
    return () => {
      socket.emit('channel:leave', activeChannelId);
      socket.off('chat:message', onMsg);
      socket.off('chat:typing', onTyping);
    };
  }, [socket, activeChannelId, user?.id]);

  // Live Central Stage WebRTC
  const { peers, stats, replaceOutgoingTrack } = useWebRTC({
    meetingId: activeMeeting?.id || '',
    socket,
    iceServers,
    enabled: liveActive && Boolean(activeMeeting?.id),
    localStream,
    lowBandwidth: false,
  });

  useEffect(() => {
    return () => {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const startLiveStage = async () => {
    let target = activeMeeting;
    if (!target) {
      const created = await apiRequest<{ meeting: { id: string; code: string; title: string } }>(
        '/meetings',
        {
          method: 'POST',
          body: JSON.stringify({
            title: `${user?.profile?.displayName || 'Workspace'} Live Stage`,
            waitingRoomEnabled: false,
          }),
        }
      );
      target = created.meeting;
      setActiveMeeting(target);
    }

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        localStreamRef.current = stream;
        setLocalStream(stream);
        setMediaNotice(null);
      } catch {
        setIsCameraOff(true);
        setIsMuted(true);
        setMediaNotice('Camera/mic unavailable — connected in spectator mode.');
      }
    }

    try {
      const joinRes = await apiRequest<{ iceServers: RTCIceServer[] }>(
        `/meetings/${target.id}/join`,
        { method: 'POST' }
      );
      if (joinRes.iceServers?.length) setIceServers(joinRes.iceServers);
    } catch {
      // Proceed cleanly
    }

    setLiveActive(true);
    socket?.emit('meeting:join', { meetingId: target.id, isMuted, isCameraOff });
    pushToast({ type: 'success', title: `Connected to ${target.code}` });
  };

  const stopLiveStage = async () => {
    if (activeMeeting) {
      socket?.emit('meeting:leave', activeMeeting.id);
      await apiRequest(`/meetings/${activeMeeting.id}/leave`, { method: 'POST' }).catch(() => undefined);
    }
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    screenStreamRef.current = null;
    setLocalStream(null);
    setIsScreenSharing(false);
    setLiveActive(false);
  };

  const toggleMic = () => {
    const next = !isMuted;
    localStreamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setIsMuted(next);
    if (activeMeeting && liveActive) {
      socket?.emit('meeting:media-state', { meetingId: activeMeeting.id, isMuted: next });
    }
  };

  const toggleCam = () => {
    const next = !isCameraOff;
    localStreamRef.current?.getVideoTracks().forEach((t) => (t.enabled = !next));
    setIsCameraOff(next);
    if (activeMeeting && liveActive) {
      socket?.emit('meeting:media-state', { meetingId: activeMeeting.id, isCameraOff: next });
    }
  };

  const toggleScreenShare = async () => {
    if (isScreenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setIsScreenSharing(false);
      await replaceOutgoingTrack('video', localStreamRef.current?.getVideoTracks()[0] || null);
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      pushToast({ type: 'warning', title: 'Screen sharing unavailable in this browser' });
      return;
    }
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      screenStreamRef.current = display;
      const track = display.getVideoTracks()[0];
      if (track) {
        track.onended = () => toggleScreenShare();
        await replaceOutgoingTrack('video', track);
      }
      setIsScreenSharing(true);
    } catch {
      // Cancelled
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannelId || !chatDraft.trim()) return;
    const content = chatDraft.trim();
    setChatDraft('');
    try {
      const res = await apiRequest<{ message: ChatMsg }>(
        `/chat/channels/${activeChannelId}/messages`,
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

  const handleUploadChatFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeChannelId) return;
    const form = new FormData();
    form.append('file', file);
    form.append('visibility', 'TEAM');
    try {
      const uploaded = await uploadFileWithProgress<{ file: { id: string; originalName: string } }>(
        '/files/upload',
        form,
        () => undefined
      );
      const res = await apiRequest<{ message: ChatMsg }>(
        `/chat/channels/${activeChannelId}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            content: `Shared file: ${uploaded.file.originalName}`,
            fileIds: [uploaded.file.id],
          }),
        }
      );
      setChatMessages((prev) => [...prev, res.message]);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Upload failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleReact = async (msgId: string, emoji: string) => {
    const res = await apiRequest<{ reactions: ChatMsg['reactions'] }>(
      `/chat/messages/${msgId}/reactions`,
      { method: 'POST', body: JSON.stringify({ emoji }) }
    );
    setChatMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, reactions: res.reactions } : m))
    );
  };

  const downloadAttachment = async (fileId: string, name: string) => {
    const res = await fetch(`/api/v1/files/${fileId}/download`, {
      credentials: 'include',
      headers: { Authorization: `Bearer ${getAccessToken() || ''}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingTitle.trim()) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{ meeting: { code: string } }>('/meetings', {
        method: 'POST',
        body: JSON.stringify({ title: meetingTitle.trim(), waitingRoomEnabled: false }),
      });
      setCreateOpen(false);
      setMeetingTitle('');
      navigate(`/meetings/${res.meeting.code}`);
    } finally {
      setSubmitting(false);
    }
  };

  const filteredUpcoming = useMemo(() => {
    if (!data) return [];
    const q = meetingSearch.trim().toLowerCase();
    if (!q) return data.upcomingMeetings;
    return data.upcomingMeetings.filter(
      (m) => m.title.toLowerCase().includes(q) || m.code.toLowerCase().includes(q)
    );
  }, [data, meetingSearch]);

  if (loading) return <DashboardSkeleton />;

  if (error || !data) {
    return (
      <EmptyState
        title="Could not load your workspace dashboard"
        description={error || 'Server connection interrupted.'}
        action={<Button onClick={loadDashboard}>Retry</Button>}
      />
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header Row */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone="primary" dot>
              {connected ? 'LIVE SYNC' : 'CONNECTING'}
            </Badge>
            <span className="text-xs text-[var(--text-muted)]">
              {data.stats.upcomingMeetingsCount} scheduled · {data.stats.pendingTasksCount} pending
              tasks
            </span>
          </div>
          <h1 className="mt-1.5 font-display text-2xl font-bold sm:text-3xl">
            Welcome back, {user?.profile?.displayName || 'Collaborator'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-56">
            <Input
              placeholder="Search meetings..."
              value={meetingSearch}
              onChange={(e) => setMeetingSearch(e.target.value)}
              leftIcon={<Search className="h-3.5 w-3.5" />}
              className="py-1.5 text-xs"
            />
          </div>
          <Button size="sm" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
            New Meeting
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setJoinOpen(true)}
            leftIcon={<LogIn className="h-4 w-4" />}
          >
            Join Code
          </Button>
        </div>
      </div>

      {/* Reference-1 Main 2-Column Center + Right Chat Layout (3-Column with AppShell Sidebar) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* MAIN CENTER AREA: Live Video Stage + Participant Strip + Meeting Insights */}
        <div className="space-y-5 lg:col-span-8">
          {/* LIVE MEETING AREA */}
          <Card padding="sm" className="nexora-video-stage space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <Badge tone={liveActive ? 'success' : 'primary'} dot>
                  {liveActive ? 'LIVE WEBRTC' : 'MEETING STAGE'}
                </Badge>
                <span className="font-display text-sm font-semibold text-[#F5F8F2]">
                  {activeMeeting?.title || 'Instant Collaboration Room'}
                </span>
                {activeMeeting && (
                  <span className="whitespace-nowrap font-mono text-xs text-[#B7CDBB]">
                    {activeMeeting.code}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {stats.rttMs !== null && (
                  <Badge tone="neutral">{stats.rttMs} ms</Badge>
                )}
                {activeMeeting && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => navigate(`/meetings/${activeMeeting.code}`)}
                    rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
                  >
                    Full Studio
                  </Button>
                )}
              </div>
            </div>

            {mediaNotice && (
              <div className="mx-2 rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning)]">
                {mediaNotice}
              </div>
            )}

            {/* Central Video Canvas */}
            <div ref={stageContainerRef} className="relative overflow-hidden rounded-2xl">
              {liveActive ? (
                <VideoTile
                  stream={isScreenSharing ? screenStreamRef.current : localStream}
                  displayName={user?.profile?.displayName || 'You'}
                  isLocal
                  isMuted={isMuted}
                  isCameraOff={isCameraOff}
                  isScreenSharing={isScreenSharing}
                  role="HOST"
                  spotlight
                />
              ) : (
                <div className="flex min-h-[300px] sm:min-h-[340px] flex-col items-center justify-center rounded-2xl border border-[#D9F45A]/15 bg-[#092B1B]/90 p-6 text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#238653]/30 text-[#D9F45A] border border-[#D9F45A]/30">
                    <Video className="h-7 w-7" />
                  </div>
                  <h2 className="mt-4 font-display text-lg font-bold text-[#F5F8F2]">
                    {activeMeeting?.title || 'Ready for Live Collaboration'}
                  </h2>
                  <p className="mt-1 max-w-md text-xs text-[#B7CDBB]">
                    Start live WebRTC video & audio directly from your dashboard or enter the full
                    meeting studio.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                    <Button onClick={startLiveStage} leftIcon={<Video className="h-4 w-4" />}>
                      Start Live Video
                    </Button>
                    {activeMeeting && (
                      <Button
                        variant="secondary"
                        onClick={() => navigate(`/meetings/${activeMeeting.code}`)}
                      >
                        Pre-Join Lobby
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Floating Meeting Controls Bar */}
              {liveActive && (
                <div className="nexora-video-toolbar mt-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant={isMuted ? 'danger' : 'secondary'}
                      onClick={toggleMic}
                      leftIcon={isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    >
                      {isMuted ? 'Unmute' : 'Mic'}
                    </Button>
                    <Button
                      size="sm"
                      variant={isCameraOff ? 'danger' : 'secondary'}
                      onClick={toggleCam}
                      leftIcon={isCameraOff ? <VideoOff className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
                    >
                      {isCameraOff ? 'Cam Off' : 'Camera'}
                    </Button>
                    <Button
                      size="sm"
                      variant={isScreenSharing ? 'success' : 'secondary'}
                      onClick={toggleScreenShare}
                      leftIcon={
                        isScreenSharing ? <MonitorOff className="h-3.5 w-3.5" /> : <MonitorUp className="h-3.5 w-3.5" />
                      }
                    >
                      {isScreenSharing ? 'Stop Share' : 'Share'}
                    </Button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Badge tone="neutral">
                      <Volume2 className="h-3 w-3" /> Audio Active
                    </Badge>
                    <button
                      type="button"
                      onClick={() => stageContainerRef.current?.requestFullscreen().catch(() => undefined)}
                      title="Fullscreen"
                      className="rounded-lg p-1.5 text-[#B7CDBB] hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <Maximize2 className="h-4 w-4" />
                    </button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={stopLiveStage}
                      leftIcon={<PhoneOff className="h-3.5 w-3.5" />}
                    >
                      End Call
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* PARTICIPANT STRIP */}
            <div className="rounded-2xl border border-[#D9F45A]/15 bg-[#092B1B]/75 p-3">
              <div className="mb-2 flex items-center justify-between text-xs text-[#B7CDBB]">
                <span className="flex items-center gap-1.5 font-semibold text-[#F5F8F2]">
                  <Users className="h-3.5 w-3.5 text-[#D9F45A]" />
                  Participants ({liveActive ? peers.length + 1 : 0})
                </span>
                <span>
                  {filteredUpcoming.length} upcoming rooms available
                </span>
              </div>

              {liveActive ? (
                <div className="flex gap-2.5 overflow-x-auto pb-1">
                  <div className="min-w-[165px] shrink-0 rounded-xl border border-[#D9F45A]/35 bg-[#102E20] px-3 py-2 text-xs text-[#F5F8F2]">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold truncate">
                        {user?.profile?.displayName || 'You'}
                      </span>
                      {isMuted ? (
                        <MicOff className="h-3.5 w-3.5 text-[var(--danger)]" />
                      ) : (
                        <Mic className="h-3.5 w-3.5 text-[#D9F45A]" />
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[#91CBA3]">Host · Active</p>
                  </div>

                  {peers.map((p) => (
                    <div
                      key={p.socketId}
                      className="min-w-[165px] shrink-0 rounded-xl border border-white/10 bg-[#102E20] px-3 py-2 text-xs text-[#F5F8F2]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold truncate">{p.displayName}</span>
                        <div className="flex items-center gap-1">
                          {p.isHandRaised && <Hand className="h-3 w-3 text-[#D9F45A]" />}
                          {p.isMuted ? (
                            <MicOff className="h-3.5 w-3.5 text-[var(--danger)]" />
                          ) : (
                            <Mic className="h-3.5 w-3.5 text-[#91CBA3]" />
                          )}
                        </div>
                      </div>
                      <p className="mt-0.5 text-xs text-[#B7CDBB]">{p.role}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {filteredUpcoming.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActiveMeeting({ id: m.id, code: m.code, title: m.title })}
                      className={`shrink-0 rounded-xl border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        activeMeeting?.id === m.id
                          ? 'border-[#D9F45A] bg-[#17432D] text-[#F5F8F2]'
                          : 'border-white/10 bg-[#102E20] text-[#B7CDBB] hover:border-[#91CBA3]'
                      }`}
                    >
                      <p className="font-semibold truncate max-w-[190px]">{m.title}</p>
                      <p className="mt-0.5 font-mono text-xs text-[#91CBA3]">
                        {m.code} · {m._count.participants} invited
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {/* MEETING INSIGHTS: Recent Meetings + Follow-up Tasks + Progress */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Card className="space-y-3" spotlight>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold">Recent Meetings & History</h2>
                <Button variant="ghost" size="sm" onClick={() => navigate('/meetings')}>
                  All
                </Button>
              </div>
              <div className="space-y-2.5">
                {data.recentMeetings.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">No completed meetings yet.</p>
                ) : (
                  data.recentMeetings.slice(0, 3).map((m) => {
                    const durationMin =
                      m.startedAt && m.endedAt
                        ? Math.max(
                            1,
                            Math.round(
                              (new Date(m.endedAt).getTime() - new Date(m.startedAt).getTime()) /
                                60000
                            )
                          )
                        : null;
                    return (
                      <div
                        key={m.id}
                        onClick={() => navigate('/ai')}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/65 p-3 hover:border-[var(--accent-primary)] cursor-pointer transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold">{m.title}</span>
                          <Badge tone="neutral">{m.code}</Badge>
                        </div>
                        <p className="mt-1 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                          <Clock className="h-3 w-3" />
                          {durationMin ? `${durationMin} min` : 'Recorded'} ·{' '}
                          {m.endedAt ? new Date(m.endedAt).toLocaleDateString() : 'Completed'}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>

            <Card className="space-y-3" spotlight>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-semibold">Follow-Up Tasks & Progress</h2>
                <Button variant="ghost" size="sm" onClick={() => navigate('/tasks')}>
                  Board
                </Button>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/70 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Completion Progress</span>
                  <span className="font-mono font-semibold text-[var(--accent-primary)]">
                    {data.stats.completedTasksCount}/{data.stats.totalTasksCount} (
                    {data.stats.taskCompletionRate}%)
                  </span>
                </div>
                <div className="nexora-kpi-bar mt-2">
                  <div
                    className="nexora-kpi-bar__fill"
                    style={{ width: `${data.stats.taskCompletionRate}%` }}
                  />
                </div>
              </div>

              <div className="space-y-2">
                {data.pendingTasks.slice(0, 3).map((t) => (
                  <div
                    key={t.id}
                    onClick={() => navigate('/tasks')}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/45 px-3 py-2 cursor-pointer hover:border-[var(--accent-primary)]"
                  >
                    <span className="flex items-center gap-2 truncate text-xs font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-secondary)]" />
                      <span className="truncate">{t.title}</span>
                    </span>
                    <Badge tone={t.priority === 'URGENT' ? 'danger' : 'primary'}>
                      {t.priority}
                    </Badge>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>

        {/* RIGHT CHAT SIDEBAR */}
        <Card padding="none" className="flex h-[680px] flex-col overflow-hidden lg:col-span-4">
          <div className="border-b border-[var(--border-subtle)] px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold">Chat Room</h2>
              <Button size="sm" variant="ghost" onClick={() => navigate('/messages')}>
                Expand
              </Button>
            </div>
            <select
              value={activeChannelId}
              onChange={(e) => setActiveChannelId(e.target.value)}
              aria-label="Active chat channel"
              className="nexora-input mt-2.5 px-3 py-1.5 text-xs"
            >
              {channels.map((c) => {
                const label =
                  c.name ||
                  c.members
                    .filter((m) => m.userId !== user?.id)
                    .map((m) => m.user.profile?.displayName || m.user.email)
                    .join(', ') ||
                  'Direct Message';
                return (
                  <option key={c.id} value={c.id}>
                    {label} {c.unreadCount > 0 ? `(${c.unreadCount} unread)` : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {chatMessages.length === 0 ? (
              <p className="py-12 text-center text-xs text-[var(--text-muted)]">
                No messages in this channel yet. Start the conversation below.
              </p>
            ) : (
              chatMessages.map((msg) => {
                const isMine = msg.senderId === user?.id;
                const initials = (msg.sender.profile?.displayName || msg.sender.email)
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`flex gap-2.5 ${isMine ? 'flex-row-reverse text-right' : ''}`}
                  >
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent-primary)]">
                      {initials}
                    </div>
                    <div
                      className={`max-w-[78%] rounded-2xl border px-3 py-2 text-xs ${
                        isMine
                          ? 'border-[var(--border-strong)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-secondary)]/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--accent-secondary)]">
                          {msg.sender.profile?.displayName || 'Member'}
                        </span>
                        <span>
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="mt-1 text-left text-[var(--text-primary)] whitespace-pre-wrap">
                        {msg.content}
                      </p>
                      {msg.attachments?.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {msg.attachments.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => downloadAttachment(a.file.id, a.file.originalName)}
                              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-0.5 text-xs text-[var(--accent-primary)] cursor-pointer"
                            >
                              📎 {a.file.originalName}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="mt-1.5 flex items-center gap-1">
                        {['👍', '🔥'].map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => handleReact(msg.id, em)}
                            className="rounded px-1 text-xs hover:bg-[var(--surface-highlight)] cursor-pointer"
                          >
                            {em}
                          </button>
                        ))}
                        {msg.reactions?.length > 0 && (
                          <span className="text-xs text-[var(--text-muted)]">
                            {msg.reactions.length}
                          </span>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })
            )}
            <div ref={chatBottomRef} />
          </div>

          {typingUsers.length > 0 && (
            <div className="flex items-center gap-2 px-4 pb-1 text-xs italic text-[var(--accent-secondary)]">
              <DotsLoader />
              <span>{typingUsers.join(', ')} typing...</span>
            </div>
          )}

          <form
            onSubmit={handleSendChat}
            className="flex items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 p-3"
          >
            <label
              title="Attach file"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Paperclip className="h-4 w-4" />
              <input type="file" className="hidden" onChange={handleUploadChatFile} />
            </label>
            <input
              value={chatDraft}
              onChange={(e) => {
                setChatDraft(e.target.value);
                if (socket && activeChannelId) {
                  socket.emit('chat:typing', { channelId: activeChannelId, isTyping: true });
                }
              }}
              placeholder="Message chat room..."
              className="nexora-input h-9 px-3 text-xs"
            />
            <Button size="icon" type="submit" aria-label="Send message">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </Card>
      </div>

      {/* Create Meeting Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Instant Meeting">
        <form onSubmit={handleCreateMeeting} className="space-y-4">
          <Input
            label="Meeting Title"
            required
            placeholder="Product Architecture Review"
            value={meetingTitle}
            onChange={(e) => setMeetingTitle(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>
              Launch Meeting
            </Button>
          </div>
        </form>
      </Modal>

      {/* Join Code Modal */}
      <Modal open={joinOpen} onClose={() => setJoinOpen(false)} title="Join by Code" size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (joinCode.trim()) {
              setJoinOpen(false);
              navigate(`/meetings/${joinCode.trim().toUpperCase()}`);
            }
          }}
          className="space-y-4"
        >
          <Input
            label="Meeting Code"
            required
            placeholder="NXR-XXXX-XXXX"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setJoinOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Join Studio</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
