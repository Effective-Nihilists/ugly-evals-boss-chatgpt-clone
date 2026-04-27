import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  FlatList,
  Input,
  PageLayout,
  Pressable,
  Text,
  useApp,
} from 'ugly-app/client';

interface Conversation {
  _id: string;
  title: string;
  created: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  created: number;
}

export default function ChatPage(): React.ReactElement {
  const { socket } = useApp();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [streaming, setStreaming] = useState('');
  const [loading, setLoading] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [showNewForm, setShowNewForm] = useState(false);

  // Load conversations on mount
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await (socket.send as (type: string, data: object) => Promise<unknown>)('listConversations', {});
        const data = res as { conversations: Conversation[] };
        if (!cancelled) setConversations(data.conversations ?? []);
      } catch (e) {
        console.error('[Chat] Failed to load conversations', e);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [socket]);

  // Subscribe to selected conversation messages
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;

    const doSub = async () => {
      try {
        await (socket.send as (type: string, data: object) => Promise<unknown>)('conv:subscribe', { conversationId: selectedId });
        if (cancelled) {
          void (socket.send as (type: string, data: object) => Promise<unknown>)('conv:unsubscribe', { conversationId: selectedId });
          return;
        }
        setSubscribed(true);
      } catch (e) {
        console.error('[Chat] Subscribe failed', e);
      }
    };
    void doSub();

    return () => {
      cancelled = true;
      void (socket.send as (type: string, data: object) => Promise<unknown>)('conv:unsubscribe', { conversationId: selectedId });
      setSubscribed(false);
    };
  }, [socket, selectedId]);

  // Listen for conversation messages
  useEffect(() => {
    if (!selectedId) return;
    const unsubs: (() => void)[] = [];

    unsubs.push(socket.on('conv:message' as never, ((data: Record<string, unknown>) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const m = data as any;
      if (m.conversationId !== selectedId) return;
      const role = m.userId === 'ai' ? 'assistant' as const : 'user' as const;
      setMessages((prev) => {
        if (prev.some((p) => p.id === m.messageId)) return prev;
        return [...prev, { id: m.messageId, role, text: m.text, created: m.created }];
      });
      if (role === 'assistant') setStreaming('');
    }) as never));

    unsubs.push(socket.on('conv:ai-stream-start' as never, (() => {
      setStreaming('');
    }) as never));

    unsubs.push(socket.on('conv:ai-stream-chunk' as never, ((data: Record<string, unknown>) => {
      const d = data as { accumulated: string };
      setStreaming(d.accumulated);
    }) as never));

    unsubs.push(socket.on('conv:ai-stream-end' as never, ((_data: Record<string, unknown>) => {
      setStreaming('');
    }) as never));

    return () => { for (const u of unsubs) u(); };
  }, [socket, selectedId]);

  // Auto-scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  const handleCreateConversation = useCallback(async () => {
    if (!newTitle.trim()) return;
    try {
      const res = await (socket.send as (type: string, data: object) => Promise<unknown>)('createConversation', { title: newTitle.trim() });
      const data = res as { conversationId: string };
      setConversations((prev) => [{ _id: data.conversationId, title: newTitle.trim(), created: Date.now() }, ...prev]);
      setSelectedId(data.conversationId);
      setMessages([]);
      setNewTitle('');
      setShowNewForm(false);
    } catch (e) {
      console.error('[Chat] Create conversation failed', e);
    }
  }, [socket, newTitle]);

  const handleDeleteConversation = useCallback(async (id: string) => {
    try {
      await (socket.send as (type: string, data: object) => Promise<unknown>)('deleteConversation', { conversationId: id });
      setConversations((prev) => prev.filter((c) => c._id !== id));
      if (selectedId === id) { setSelectedId(null); setMessages([]); }
    } catch (e) {
      console.error('[Chat] Delete conversation failed', e);
    }
  }, [socket, selectedId]);

  const handleSend = useCallback(async () => {
    if (!inputText.trim() || !subscribed) return;
    setLoading(true);
    try {
      await (socket.send as (type: string, data: object) => Promise<unknown>)('conv:ai-message', {
        conversationId: selectedId,
        text: inputText,
      });
      setInputText('');
    } catch (e) {
      console.error('[Chat] Send failed', e);
    } finally {
      setLoading(false);
    }
  }, [socket, inputText, subscribed, selectedId]);

  const selected = conversations.find((c) => c._id === selectedId);

  return (
    <PageLayout data-id="chat-layout">
      <div style={{ display: 'flex', flexDirection: 'row', height: '100%', width: '100%' }}>
        {/* ── Sidebar ───────────────────────────────────────────────────── */}
        <div data-id="chat-sidebar" style={{ width: 260, borderRight: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: 12, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            <Text size="sm" style={{ fontWeight: 600, marginBottom: 8 }}>Conversations</Text>
            {showNewForm ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Input
                  label="Title"
                  value={newTitle}
                  onChange={setNewTitle}
                  placeholder="New chat…"
                  data-id="chat-new-title"
                />
                <div style={{ display: 'flex', gap: 4 }}>
                  <Button size="sm" data-id="chat-create-confirm" onClick={() => { void handleCreateConversation(); }}>Create</Button>
                  <Button size="sm" data-id="chat-create-cancel" onClick={() => setShowNewForm(false)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <Button size="sm" data-id="chat-new-btn" onClick={() => setShowNewForm(true)}>+ New Chat</Button>
            )}
          </div>
          <FlatList
            data={conversations as unknown[]}
            keyExtractor={(item) => (item as Conversation)._id}
            renderItem={({ item }) => {
              const conv = item as Conversation;
              return (
                <Pressable
                  data-id={`chat-conv-${conv._id}`}
                  onPress={() => { setSelectedId(conv._id); setMessages([]); setStreaming(''); }}
                  style={{
                    padding: '10px 12px',
                    borderBottom: '1px solid rgba(255,255,255,0.04)',
                    background: conv._id === selectedId ? 'rgba(255,255,255,0.08)' : 'transparent',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text size="sm" style={{ opacity: conv._id === selectedId ? 1 : 0.7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {conv.title || 'Untitled'}
                    </Text>
                    <Pressable
                      data-id={`chat-delete-${conv._id}`}
                      onPress={(e: unknown) => { void handleDeleteConversation(conv._id); }}
                      aria-label={`Delete ${conv.title}`}
                      style={{ padding: '2px 6px', opacity: 0.4, fontSize: 12 }}
                    >
                      <Text size="xs">✕</Text>
                    </Pressable>
                  </div>
                </Pressable>
              );
            }}
            ListEmpty={
              <div style={{ padding: 20, textAlign: 'center' }}>
                <Text size="xs" style={{ opacity: 0.4 }}>No conversations yet</Text>
              </div>
            }
          />
        </div>

        {/* ── Message thread ────────────────────────────────────────────── */}
        <div data-id="chat-main" style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          {!selectedId ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Text size="sm" style={{ opacity: 0.4 }}>Select a conversation or create a new one</Text>
            </div>
          ) : (
            <>
              {/* Header */}
              <div style={{ padding: '12px 16px', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center' }}>
                <Text size="sm" style={{ fontWeight: 600 }}>{selected?.title ?? 'Chat'}</Text>
              </div>

              {/* Messages */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                {messages.length === 0 && !streaming && (
                  <div style={{ textAlign: 'center', marginTop: 40 }}>
                    <Text size="sm" style={{ opacity: 0.4 }}>Send a message to start the conversation</Text>
                  </div>
                )}
                {messages.map((m) => (
                  <div
                    key={m.id}
                    data-role={m.role}
                    style={{
                      alignSelf: m.role === 'assistant' ? 'flex-start' : 'flex-end',
                      maxWidth: '75%',
                      padding: '10px 14px',
                      borderRadius: 14,
                      background: m.role === 'assistant' ? 'rgba(255,255,255,0.07)' : 'rgba(80,120,255,0.2)',
                    }}
                  >
                    <Text size="xs" style={{ opacity: 0.5, marginBottom: 2 }}>{m.role === 'assistant' ? 'AI' : 'You'}</Text>
                    <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{m.text}</Text>
                  </div>
                ))}
                {streaming && (
                  <div
                    data-id="chat-streaming"
                    style={{
                      alignSelf: 'flex-start',
                      maxWidth: '75%',
                      padding: '10px 14px',
                      borderRadius: 14,
                      background: 'rgba(255,255,255,0.07)',
                    }}
                  >
                    <Text size="xs" style={{ opacity: 0.5, marginBottom: 2 }}>AI</Text>
                    <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{streaming}</Text>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Input */}
              <div style={{ padding: '12px 16px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <div style={{ flex: 1 }}>
                  <Input
                    data-id="chat-input"
                    label="Message"
                    value={inputText}
                    onChange={setInputText}
                    placeholder={subscribed ? 'Type a message…' : 'Connecting…'}
                  />
                </div>
                <Button
                  data-id="chat-send"
                  onClick={() => { void handleSend(); }}
                  disabled={loading || !inputText.trim() || !subscribed}
                >
                  {loading ? '…' : 'Send'}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </PageLayout>
  );
}
