import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  Card,
  Input,
  PageLayout,
  Pressable,
  ScrollView,
  Text,
  useApp,
  useRouter,
} from 'ugly-app/client';
import { dbDefaults } from 'ugly-app/shared';

interface ChatMessage {
  id: string;
  conversationId: string;
  userId: string;
  text: string;
  created: number;
}

interface Conversation {
  _id: string;
  type: string;
  title: string;
  created: number;
  updated: number;
}

export default function ChatPage(): React.ReactElement {
  const { socket, userId } = useApp();
  const router = useRouter();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [streaming, setStreaming] = useState('');
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // ─── Load conversation list ───────────────────────────────────────────────
  const loadConversations = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await (socket.request as (name: string, data: object) => Promise<unknown>)('listConversations', {}) as { conversations: Conversation[] };
      setConversations(res.conversations ?? []);
    } catch {
      // fallback: fetch via DB query endpoint
    }
  }, [socket, userId]);

  useEffect(() => { void loadConversations(); }, [loadConversations]);

  // ─── Subscribe to active conversation ─────────────────────────────────────
  useEffect(() => {
    if (!activeConvId || !socket) return;
    let cancelled = false;

    const doSubscribe = async () => {
      try {
        await (socket.send as (type: string, data: object) => Promise<unknown>)('conv:subscribe', { conversationId: activeConvId });
      } catch { /* handled below */ }
    };
    void doSubscribe();

    return () => {
      cancelled = true;
      if (activeConvId) {
        (socket.send as (type: string, data: object) => Promise<unknown>)('conv:unsubscribe', { conversationId: activeConvId }).catch(() => { /* noop */ });
      }
    };
  }, [socket, activeConvId]);

  // ─── Listen for conversation messages & AI stream ──────────────────────────
  useEffect(() => {
    if (!socket || !activeConvId) return;
    const unsubs: (() => void)[] = [];

    unsubs.push(socket.on('conv:message' as never, ((data: Record<string, unknown>) => {
      const m = data as { conversationId: string; messageId: string; userId: string; text: string; created: number };
      if (m.conversationId !== activeConvId) return;
      const role = m.userId === 'ai' ? 'assistant' : 'user';
      setMessages((prev) => {
        if (prev.some((p) => p.id === m.messageId)) return prev;
        return [...prev, { id: m.messageId, conversationId: m.conversationId, userId: m.userId, text: m.text, created: m.created }];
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

    unsubs.push(socket.on('conv:ai-stream-end' as never, (() => {
      setStreaming('');
    }) as never));

    return () => { for (const unsub of unsubs) unsub(); };
  }, [socket, activeConvId]);

  // ─── Auto-scroll ──────────────────────────────────────────────────────────
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  // ─── Create new conversation ───────────────────────────────────────────────
  const handleNewConversation = async () => {
    if (!userId || creating) return;
    setCreating(true);
    try {
      const res = await (socket.request as (name: string, data: object) => Promise<unknown>)('createConversation', {}) as { id: string };
      await loadConversations();
      setActiveConvId(res.id);
      setMessages([]);
    } catch (err) {
      console.error('[Chat] createConversation failed:', err);
    } finally {
      setCreating(false);
    }
  };

  // ─── Select conversation ───────────────────────────────────────────────────
  const handleSelectConversation = (convId: string) => {
    setActiveConvId(convId);
    setMessages([]);
    setStreaming('');
  };

  // ─── Send message ──────────────────────────────────────────────────────────
  const handleSend = async () => {
    if (!inputText.trim() || !activeConvId || !socket) return;
    setLoading(true);
    const text = inputText.trim();
    setInputText('');
    try {
      await (socket.send as (type: string, data: object) => Promise<unknown>)('conv:ai-message', {
        conversationId: activeConvId,
        text,
      });
    } catch (err) {
      console.error('[Chat] send failed:', err);
      setInputText(text);
    } finally {
      setLoading(false);
    }
  };

  const activeConv = conversations.find((c) => c._id === activeConvId);

  return (
    <PageLayout
      header={
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Pressable data-id="chat-back" onPress={() => router.back()} aria-label="Back">
            <Text size="sm">← Back</Text>
          </Pressable>
          <Text size="md" style={{ fontWeight: 600 }}>
            {activeConv?.title || 'Chat'}
          </Text>
        </div>
      }
    >
      <div style={{ display: 'flex', height: 'calc(100vh - 80px)', gap: 0 }}>

        {/* ── Sidebar ── */}
        <div
          data-id="chat-sidebar"
          style={{
            width: 240,
            borderRight: '1px solid rgba(255,255,255,0.1)',
            display: 'flex',
            flexDirection: 'column',
            flexShrink: 0,
          }}
        >
          <div style={{ padding: '12px 8px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            <Button
              data-id="chat-new-conversation"
              onPress={handleNewConversation}
              disabled={creating}
              style={{ width: '100%' }}
            >
              {creating ? 'Creating…' : '+ New Chat'}
            </Button>
          </div>

          <ScrollView style={{ flex: 1 }}>
            {conversations.length === 0 && (
              <div style={{ padding: '16px 12px' }}>
                <Text size="xs" style={{ opacity: 0.5, textAlign: 'center' }}>
                  No conversations yet
                </Text>
              </div>
            )}
            {conversations.map((conv) => (
              <Pressable
                key={conv._id}
                data-id={`chat-conv-${conv._id}`}
                onPress={() => handleSelectConversation(conv._id)}
                style={{
                  display: 'block',
                  padding: '10px 12px',
                  cursor: 'pointer',
                  background: conv._id === activeConvId ? 'rgba(255,255,255,0.08)' : 'transparent',
                  borderLeft: conv._id === activeConvId ? '2px solid var(--app-primary, #5b8ff9)' : '2px solid transparent',
                }}
              >
                <Text size="sm" style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  opacity: conv._id === activeConvId ? 1 : 0.7,
                }}>
                  {conv.title || 'New conversation'}
                </Text>
                <Text size="xs" style={{ opacity: 0.4, marginTop: 2 }}>
                  {new Date(conv.updated).toLocaleDateString()}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </div>

        {/* ── Message thread ── */}
        <div
          data-id="chat-thread"
          style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}
        >
          {!activeConvId ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Text size="sm" style={{ opacity: 0.4 }}>Select a conversation or start a new one</Text>
            </div>
          ) : (
            <>
              {/* Messages */}
              <ScrollView
                data-id="chat-messages"
                style={{ flex: 1, padding: '16px 12px' }}
              >
                {messages.length === 0 && !streaming && (
                  <div style={{ textAlign: 'center', marginTop: 48 }}>
                    <Text size="sm" style={{ opacity: 0.4 }}>Send a message to start the conversation</Text>
                  </div>
                )}
                {messages.map((m) => (
                  <div
                    key={m.id}
                    data-id={`chat-msg-${m.id}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: m.userId === 'ai' ? 'flex-start' : 'flex-end',
                      marginBottom: 12,
                    }}
                  >
                    <div
                      style={{
                        maxWidth: '72%',
                        padding: '8px 14px',
                        borderRadius: 14,
                        background: m.userId === 'ai' ? 'rgba(255,255,255,0.08)' : 'rgba(80,120,255,0.22)',
                      }}
                    >
                      <Text size="xs" style={{ opacity: 0.5, marginBottom: 2 }}>
                        {m.userId === 'ai' ? 'Assistant' : 'You'}
                      </Text>
                      <Text size="sm">{m.text}</Text>
                    </div>
                  </div>
                ))}
                {streaming && (
                  <div
                    data-id="chat-streaming"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      marginBottom: 12,
                    }}
                  >
                    <div
                      style={{
                        maxWidth: '72%',
                        padding: '8px 14px',
                        borderRadius: 14,
                        background: 'rgba(255,255,255,0.08)',
                      }}
                    >
                      <Text size="xs" style={{ opacity: 0.5, marginBottom: 2 }}>Assistant (typing…)</Text>
                      <Text size="sm">{streaming}</Text>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </ScrollView>

              {/* Input */}
              <div
                data-id="chat-input-area"
                style={{
                  padding: '12px 16px',
                  borderTop: '1px solid rgba(255,255,255,0.06)',
                  display: 'flex',
                  gap: 8,
                  alignItems: 'flex-end',
                }}
              >
                <div style={{ flex: 1 }}>
                  <Input
                    data-id="chat-input"
                    label=""
                    value={inputText}
                    onChange={setInputText}
                    placeholder="Message the assistant…"
                    onSubmit={() => { void handleSend(); }}
                  />
                </div>
                <Button
                  data-id="chat-send"
                  onPress={() => { void handleSend(); }}
                  disabled={loading || !inputText.trim()}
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
