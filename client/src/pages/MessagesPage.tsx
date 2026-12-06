import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Send,
  Search,
  Plus,
  Pin,
  Reply,
  Edit3,
  Trash2,
  Paperclip,
  Smile,
  Hash,
  MessageSquare,
  ExternalLink,
  Download,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { apiRequest, getAccessToken, uploadFileWithProgress } from '../services/api';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { DotsLoader } from '../components/ui/Skeleton';
import { useToast } from '../components/ui/Toast';

interface ChannelItem {
  id: string;
  type: 'DIRECT' | 'GROUP' | 'TEAM' | 'MEETING';
  name: string | null;
  unreadCount: number;
  members: Array<{
    userId: string;
    user: { id: string; email: string; profile?: { displayName: string; presenceStatus: string } | null };
  }>;
  messages: Array<{ content: string; createdAt: string }>;
}

interface ChatMessage {
  id: string;
  channelId: string;
  senderId: string;
  content: string;
  isPinned: boolean;
  editedAt: string | null;
  createdAt: string;
  sender: { id: string; email: string; profile?: { displayName: string } | null };
  parent?: { id: string; content: string; sender: { profile?: { displayName: string } | null } } | null;
  reactions: Array<{ id: string; emoji: string; userId: string }>;
  attachments: Array<{
    id: string;
    file: { id: string; originalName: string; mimeType: string; sizeBytes: number };
  }>;
}

const QUICK_REACTIONS = ['👍', '❤️', '🎉', '🔥', '👀'];

function extractFirstUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s]+/i);
  return match ? match[0] : null;
}

export const MessagesPage: React.FC = () => {
  const { user } = useAuth();
  const { socket } = useSocket();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string>(searchParams.get('channel') || '');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<Array<{ id: string; originalName: string }>>([]);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [contacts, setContacts] = useState<Array<{ id: string; email: string; profile?: { displayName: string } | null }>>([]);
  const [selectedContactId, setSelectedContactId] = useState('');
  const [groupName, setGroupName] = useState('');
  const typingTimeoutRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadChannels = useCallback(async () => {
    const res = await apiRequest<{ channels: ChannelItem[] }>('/chat/channels');
    setChannels(res.channels);
    if (!activeChannelId && res.channels[0]) {
      setActiveChannelId(res.channels[0].id);
    }
  }, [activeChannelId]);

  useEffect(() => {
    loadChannels().catch(() => undefined);
  }, [loadChannels]);

  const loadMessages = useCallback(async () => {
    if (!activeChannelId) return;
    const res = await apiRequest<{ messages: ChatMessage[] }>(
      `/chat/channels/${activeChannelId}/messages${
        searchQuery.trim() ? `?q=${encodeURIComponent(searchQuery.trim())}` : ''
      }`
    );
    setMessages(res.messages);
    setChannels((prev) =>
      prev.map((c) => (c.id === activeChannelId ? { ...c, unreadCount: 0 } : c))
    );
    window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  }, [activeChannelId, searchQuery]);

  useEffect(() => {
    loadMessages().catch(() => undefined);
  }, [loadMessages]);

  // Socket room subscription & real-time events
  useEffect(() => {
    if (!socket || !activeChannelId) return;
    socket.emit('channel:join', activeChannelId);

    const onMessage = (msg: ChatMessage) => {
      if (msg.channelId !== activeChannelId) return;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    };

    const onUpdated = (msg: ChatMessage) => {
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
    };

    const onDeleted = (data: { id: string }) => {
      setMessages((prev) => prev.filter((m) => m.id !== data.id));
    };

    const onReactions = (data: { messageId: string; reactions: ChatMessage['reactions'] }) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === data.messageId ? { ...m, reactions: data.reactions } : m))
      );
    };

    const onTyping = (data: { channelId: string; userId: string; displayName: string; isTyping: boolean }) => {
      if (data.channelId !== activeChannelId || data.userId === user?.id) return;
      setTypingUsers((prev) =>
        data.isTyping
          ? Array.from(new Set([...prev, data.displayName]))
          : prev.filter((name) => name !== data.displayName)
      );
    };

    socket.on('chat:message', onMessage);
    socket.on('chat:message-updated', onUpdated);
    socket.on('chat:message-deleted', onDeleted);
    socket.on('chat:reactions-updated', onReactions);
    socket.on('chat:typing', onTyping);

    return () => {
      socket.emit('channel:leave', activeChannelId);
      socket.off('chat:message', onMessage);
      socket.off('chat:message-updated', onUpdated);
      socket.off('chat:message-deleted', onDeleted);
      socket.off('chat:reactions-updated', onReactions);
      socket.off('chat:typing', onTyping);
    };
  }, [socket, activeChannelId, user?.id]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) || null,
    [channels, activeChannelId]
  );

  const getChannelLabel = (ch: ChannelItem) => {
    if (ch.name) return ch.name;
    const others = ch.members.filter((m) => m.userId !== user?.id);
    return others.map((m) => m.user.profile?.displayName || m.user.email).join(', ') || 'Direct Message';
  };

  const handleTyping = (val: string) => {
    setDraft(val);
    if (!socket || !activeChannelId) return;
    socket.emit('chat:typing', { channelId: activeChannelId, isTyping: true });
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      socket.emit('chat:typing', { channelId: activeChannelId, isTyping: false });
    }, 1400);
  };

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    form.append('visibility', 'TEAM');
    try {
      const res = await uploadFileWithProgress<{ file: { id: string; originalName: string } }>(
        '/files/upload',
        form,
        () => undefined
      );
      setPendingFiles((prev) => [...prev, res.file]);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Attachment upload failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannelId || (!draft.trim() && pendingFiles.length === 0)) return;

    try {
      if (editingMsg) {
        const res = await apiRequest<{ message: ChatMessage }>(`/chat/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ content: draft.trim() }),
        });
        setMessages((prev) => prev.map((m) => (m.id === editingMsg.id ? res.message : m)));
        setEditingMsg(null);
      } else {
        const res = await apiRequest<{ message: ChatMessage }>(
          `/chat/channels/${activeChannelId}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({
              content: draft.trim() || 'Shared an attachment',
              parentId: replyTo?.id ?? null,
              fileIds: pendingFiles.map((f) => f.id),
            }),
          }
        );
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
      }
      setDraft('');
      setReplyTo(null);
      setPendingFiles([]);
      socket?.emit('chat:typing', { channelId: activeChannelId, isTyping: false });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Message failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleReact = async (msgId: string, emoji: string) => {
    const res = await apiRequest<{ reactions: ChatMessage['reactions'] }>(
      `/chat/messages/${msgId}/reactions`,
      { method: 'POST', body: JSON.stringify({ emoji }) }
    );
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, reactions: res.reactions } : m))
    );
  };

  const handlePin = async (msg: ChatMessage) => {
    const res = await apiRequest<{ message: ChatMessage }>(`/chat/messages/${msg.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isPinned: !msg.isPinned }),
    });
    setMessages((prev) => prev.map((m) => (m.id === msg.id ? res.message : m)));
  };

  const handleDelete = async (msgId: string) => {
    await apiRequest(`/chat/messages/${msgId}`, { method: 'DELETE' });
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
  };

  const downloadAttachment = async (fileId: string, filename: string) => {
    const res = await fetch(`/api/v1/files/${fileId}/download`, {
      credentials: 'include',
      headers: { Authorization: `Bearer ${getAccessToken() || ''}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openNewChannel = async () => {
    setNewChannelOpen(true);
    const res = await apiRequest<{ contacts: typeof contacts }>('/users/contacts');
    setContacts(res.contacts.filter((c) => c.id !== user?.id));
  };

  const createChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContactId) return;
    const res = await apiRequest<{ channel: ChannelItem }>('/chat/channels', {
      method: 'POST',
      body: JSON.stringify({
        type: groupName.trim() ? 'GROUP' : 'DIRECT',
        name: groupName.trim() || undefined,
        memberIds: [selectedContactId],
      }),
    });
    setNewChannelOpen(false);
    setGroupName('');
    await loadChannels();
    setActiveChannelId(res.channel.id);
    setSearchParams({ channel: res.channel.id });
  };

  const pinnedMessages = messages.filter((m) => m.isPinned);

  return (
    <div className="mx-auto grid h-[calc(100vh-7.5rem)] max-w-7xl grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Channels Sidebar */}
      <Card padding="sm" className="flex flex-col lg:col-span-4 overflow-hidden">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
          <h1 className="font-display text-base font-bold">Messages & Channels</h1>
          <Button size="sm" onClick={openNewChannel} leftIcon={<Plus className="h-3.5 w-3.5" />}>
            New Chat
          </Button>
        </div>
        <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto">
          {channels.map((ch) => {
            const active = ch.id === activeChannelId;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  setActiveChannelId(ch.id);
                  setSearchParams({ channel: ch.id });
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] border border-[var(--border-strong)]'
                    : 'hover:bg-white/5 border border-transparent'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Hash className="h-3.5 w-3.5 shrink-0 text-[var(--accent-secondary)]" />
                    <span className="truncate text-sm font-medium">{getChannelLabel(ch)}</span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                    {ch.messages[0]?.content || ch.type}
                  </p>
                </div>
                {ch.unreadCount > 0 && <Badge tone="cyan">{ch.unreadCount}</Badge>}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Active Conversation Stream */}
      <Card padding="none" className="flex flex-col lg:col-span-8 overflow-hidden">
        {!activeChannel ? (
          <div className="flex flex-1 items-center justify-center p-6">
            <EmptyState
              icon={<MessageSquare className="h-5 w-5" />}
              title="Select a conversation"
              description="Choose a team channel or start a direct message."
            />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
              <div>
                <h2 className="font-display text-base font-semibold">
                  {getChannelLabel(activeChannel)}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {activeChannel.members.length} participants · {activeChannel.type}
                </p>
              </div>
              <div className="w-56">
                <Input
                  placeholder="Search messages..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  leftIcon={<Search className="h-3.5 w-3.5" />}
                  className="py-1.5 text-xs"
                />
              </div>
            </div>

            {pinnedMessages.length > 0 && (
              <div className="border-b border-[var(--border-subtle)] bg-[var(--accent-soft)] px-5 py-2 text-xs flex items-center gap-2">
                <Pin className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span className="font-medium truncate">
                  Pinned: {pinnedMessages[pinnedMessages.length - 1]?.content}
                </span>
              </div>
            )}

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {messages.map((msg) => {
                const isMine = msg.senderId === user?.id;
                const urlPreview = extractFirstUrl(msg.content);
                const groupedReactions = msg.reactions.reduce<Record<string, number>>((acc, r) => {
                  acc[r.emoji] = (acc[r.emoji] || 0) + 1;
                  return acc;
                }, {});

                return (
                  <div
                    key={msg.id}
                    className="group rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/55 p-3.5"
                  >
                    {msg.parent && (
                      <div className="mb-2 rounded-lg border-l-2 border-[var(--accent-secondary)] bg-white/5 px-2.5 py-1 text-xs text-[var(--text-secondary)]">
                        Replying to{' '}
                        <strong>{msg.parent.sender.profile?.displayName || 'User'}</strong>:{' '}
                        {msg.parent.content.slice(0, 80)}
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--accent-secondary)]">
                          {msg.sender.profile?.displayName || msg.sender.email}
                        </span>
                        <span className="text-xs text-[var(--text-muted)]">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          {msg.editedAt ? ' (edited)' : ''}
                        </span>
                        {msg.isPinned && <Badge tone="primary">Pinned</Badge>}
                      </div>

                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        {QUICK_REACTIONS.slice(0, 3).map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => handleReact(msg.id, em)}
                            className="rounded px-1 text-xs hover:bg-white/10 cursor-pointer"
                          >
                            {em}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setReplyTo(msg)}
                          title="Reply"
                          className="rounded p-1 text-[var(--text-muted)] hover:text-white cursor-pointer"
                        >
                          <Reply className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePin(msg)}
                          title="Pin / Unpin"
                          className="rounded p-1 text-[var(--text-muted)] hover:text-white cursor-pointer"
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        {isMine && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(msg);
                                setDraft(msg.content);
                              }}
                              title="Edit"
                              className="rounded p-1 text-[var(--text-muted)] hover:text-white cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(msg.id)}
                              title="Delete"
                              className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <p className="mt-1.5 whitespace-pre-wrap text-sm text-[var(--text-primary)]">
                      {msg.content}
                    </p>

                    {urlPreview && (
                      <a
                        href={urlPreview}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-white/5 px-2.5 py-1 text-xs text-[var(--accent-secondary)] hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" /> {urlPreview}
                      </a>
                    )}

                    {msg.attachments.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {msg.attachments.map((att) => (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() =>
                              downloadAttachment(att.file.id, att.file.originalName)
                            }
                            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-xs hover:border-[var(--accent-primary)] cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5 text-[var(--accent-secondary)]" />
                            <span>{att.file.originalName}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {Object.keys(groupedReactions).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {Object.entries(groupedReactions).map(([emoji, count]) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleReact(msg.id, emoji)}
                            className="rounded-full border border-[var(--border-subtle)] bg-white/5 px-2 py-0.5 text-xs cursor-pointer"
                          >
                            {emoji} {count}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {typingUsers.length > 0 && (
              <div className="flex items-center gap-2 px-5 pb-1.5 text-xs italic text-[var(--mod-chat)]">
                <DotsLoader label="Typing indicator" />
                <span>{typingUsers.join(', ')} typing...</span>
              </div>
            )}

            <form
              onSubmit={handleSend}
              className="border-t border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-3.5 space-y-2"
            >
              {(replyTo || editingMsg || pendingFiles.length > 0) && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {replyTo && (
                    <Badge tone="cyan">
                      Replying to {replyTo.sender.profile?.displayName}
                      <button
                        type="button"
                        className="ml-1.5 underline cursor-pointer"
                        onClick={() => setReplyTo(null)}
                      >
                        cancel
                      </button>
                    </Badge>
                  )}
                  {editingMsg && (
                    <Badge tone="warning">
                      Editing message
                      <button
                        type="button"
                        className="ml-1.5 underline cursor-pointer"
                        onClick={() => {
                          setEditingMsg(null);
                          setDraft('');
                        }}
                      >
                        cancel
                      </button>
                    </Badge>
                  )}
                  {pendingFiles.map((f) => (
                    <Badge key={f.id} tone="primary">
                      {f.originalName}
                    </Badge>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <label
                  title="Attach file"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Paperclip className="h-4 w-4" />
                  <input type="file" className="hidden" onChange={handleAttachFile} />
                </label>
                <input
                  value={draft}
                  onChange={(e) => handleTyping(e.target.value)}
                  placeholder="Write a message..."
                  className="h-10 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 text-sm focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <Button type="submit" leftIcon={<Send className="h-4 w-4" />}>
                  {editingMsg ? 'Update' : 'Send'}
                </Button>
              </div>
            </form>
          </>
        )}
      </Card>

      <Modal open={newChannelOpen} onClose={() => setNewChannelOpen(false)} title="Start Conversation" size="sm">
        <form onSubmit={createChannel} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Select Contact
            </label>
            <select
              required
              value={selectedContactId}
              onChange={(e) => setSelectedContactId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2.5 text-sm"
            >
              <option value="">Choose a teammate...</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.profile?.displayName || c.email}
                </option>
              ))}
            </select>
          </div>
          <Input
            label="Group Name (optional — leave empty for Direct Message)"
            placeholder="Design Sync Thread"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setNewChannelOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Open Chat</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
