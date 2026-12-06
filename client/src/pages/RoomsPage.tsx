import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Boxes,
  Plus,
  Users,
  Target,
  FolderOpen,
  CheckSquare,
  PenTool,
  MessageSquare,
  Video,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Skeleton } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';

interface RoomSummary {
  id: string;
  name: string;
  description: string | null;
  goal: string | null;
  _count: { members: number; files: number; tasks: number; whiteboards: number; meetings: number };
}

interface RoomDetail extends RoomSummary {
  members: Array<{ id: string; role: string; user: { id: string; email: string; profile?: { displayName: string } | null } }>;
  channels: Array<{ id: string; name: string | null }>;
  files: Array<{ id: string; originalName: string; sizeBytes: number }>;
  tasks: Array<{ id: string; title: string; status: string; priority: string }>;
  whiteboards: Array<{ id: string; title: string }>;
  meetings: Array<{ id: string; code: string; title: string; status: string }>;
}

export const RoomsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { pushToast } = useToast();

  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [selectedRoom, setSelectedRoom] = useState<RoomDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [goal, setGoal] = useState('');

  const loadRooms = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ rooms: RoomSummary[] }>('/rooms');
      setRooms(res.rooms);
      const targetId = searchParams.get('id') || res.rooms[0]?.id;
      if (targetId) {
        const detail = await apiRequest<{ room: RoomDetail }>(`/rooms/${targetId}`);
        setSelectedRoom(detail.room);
      }
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    loadRooms().catch(() => undefined);
  }, [loadRooms]);

  const selectRoom = async (id: string) => {
    const detail = await apiRequest<{ room: RoomDetail }>(`/rooms/${id}`);
    setSelectedRoom(detail.room);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ room: RoomSummary }>('/rooms', {
        method: 'POST',
        body: JSON.stringify({ name, description, goal }),
      });
      setCreateOpen(false);
      setName('');
      setDescription('');
      setGoal('');
      pushToast({ type: 'success', title: 'Focus Room created' });
      await loadRooms();
      await selectRoom(res.room.id);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to create Focus Room',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const launchRoomMeeting = async () => {
    if (!selectedRoom) return;
    const res = await apiRequest<{ meeting: { code: string } }>('/meetings', {
      method: 'POST',
      body: JSON.stringify({
        title: `${selectedRoom.name} Huddle`,
        teamId: selectedRoom.id,
        waitingRoomEnabled: false,
      }),
    });
    navigate(`/meetings/${res.meeting.code}`);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Focus Rooms</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Dedicated collaboration hubs uniting team members, goals, files, whiteboards, tasks, and chat.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
          Create Focus Room
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-80 w-full" />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            {rooms.map((room) => (
              <Card
                key={room.id}
                hoverable
                onClick={() => selectRoom(room.id)}
                className={`cursor-pointer ${
                  selectedRoom?.id === room.id ? 'border-[var(--accent-primary)]' : ''
                }`}
              >
                <div className="flex items-center gap-2">
                  <Boxes className="h-4 w-4 text-[var(--accent-primary)]" />
                  <h3 className="font-display text-sm font-semibold">{room.name}</h3>
                </div>
                {room.description && (
                  <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2">
                    {room.description}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2 text-xs text-[var(--text-muted)]">
                  <span>{room._count.members} members</span>
                  <span>· {room._count.tasks} tasks</span>
                  <span>· {room._count.files} files</span>
                </div>
              </Card>
            ))}
          </div>

          <div className="lg:col-span-8">
            {selectedRoom && (
              <Card className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
                  <div>
                    <h2 className="font-display text-xl font-bold">{selectedRoom.name}</h2>
                    {selectedRoom.description && (
                      <p className="mt-1 text-sm text-[var(--text-secondary)]">
                        {selectedRoom.description}
                      </p>
                    )}
                    {selectedRoom.goal && (
                      <div className="mt-3 inline-flex items-center gap-2 rounded-xl border border-[var(--success)]/35 bg-[var(--success-soft)] px-3 py-1.5 text-xs text-[var(--success)]">
                        <Target className="h-3.5 w-3.5" />
                        <span>Shared Goal: {selectedRoom.goal}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedRoom.channels[0] && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => navigate(`/messages?channel=${selectedRoom.channels[0]?.id}`)}
                        leftIcon={<MessageSquare className="h-3.5 w-3.5" />}
                      >
                        Room Chat
                      </Button>
                    )}
                    <Button
                      size="sm"
                      onClick={launchRoomMeeting}
                      leftIcon={<Video className="h-3.5 w-3.5" />}
                    >
                      Start Room Huddle
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-4 space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold">
                      <Users className="h-3.5 w-3.5 text-[var(--accent-secondary)]" /> Team Members (
                      {selectedRoom.members.length})
                    </p>
                    {selectedRoom.members.map((m) => (
                      <div key={m.id} className="flex items-center justify-between text-xs">
                        <span>{m.user.profile?.displayName || m.user.email}</span>
                        <Badge tone="neutral">{m.role}</Badge>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-4 space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold">
                      <CheckSquare className="h-3.5 w-3.5 text-[var(--success)]" /> Room Tasks (
                      {selectedRoom.tasks.length})
                    </p>
                    {selectedRoom.tasks.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">No tasks linked yet.</p>
                    ) : (
                      selectedRoom.tasks.slice(0, 4).map((t) => (
                        <div
                          key={t.id}
                          onClick={() => navigate('/tasks')}
                          className="flex items-center justify-between text-xs cursor-pointer hover:text-[var(--accent-secondary)]"
                        >
                          <span className="truncate">{t.title}</span>
                          <Badge tone="neutral">{t.status}</Badge>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-4 space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold">
                      <PenTool className="h-3.5 w-3.5 text-[var(--accent-primary)]" /> Whiteboards (
                      {selectedRoom.whiteboards.length})
                    </p>
                    {selectedRoom.whiteboards.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => navigate('/whiteboard')}
                        className="block text-xs text-[var(--accent-secondary)] hover:underline cursor-pointer"
                      >
                        {b.title}
                      </button>
                    ))}
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-4 space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold">
                      <FolderOpen className="h-3.5 w-3.5 text-[var(--warning)]" /> Shared Files (
                      {selectedRoom.files.length})
                    </p>
                    {selectedRoom.files.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">No room files uploaded yet.</p>
                    ) : (
                      selectedRoom.files.slice(0, 4).map((f) => (
                        <p key={f.id} className="truncate text-xs">
                          {f.originalName}
                        </p>
                      ))
                    )}
                  </div>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Focus Room">
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Room Name"
            required
            placeholder="AI Intelligence Squad"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Description"
            placeholder="Focus space for launch sprint..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Input
            label="Shared Goal"
            placeholder="Ship Language Bridge & Meeting Memory by Friday"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Focus Room</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
