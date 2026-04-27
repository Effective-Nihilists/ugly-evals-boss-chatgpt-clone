import React, { useEffect, useRef, useState } from 'react';
import { Button, Input, PageLayout, Text, useApp } from 'ugly-app/client';

interface ConversationSummary {
  id: string;
  title: string;
  created: number;
}

interface ChatMessage {
  id: string;
  userId: string;
  text: string;
  created: number;
}

type ConvSocketSend = (type: string, data: object) => Promise<unknown>;

export default function ChatPage(): React.ReactElement {
  const { socket, userId } = useApp();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState('');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;

  // Load conversation list on mount
  useEffect(() => {
    type ListResult = { conversations: ConversationSummary[] };
    void socket.request('listConversations', {}).then((res) => {
      setConversations((res as ListResult).conversations);
    });
  }, [socket]);

  // Subscribe to conv events globally
  useEffect(() => {
    const unsubs: (() => void)[] = [];

    unsubs.push(socket.on('conv:message' as never, ((data: Record<string, unknown>) => {
      const m = data as { conversationId: string; messageId: string; userId: string; text: string; created: number };
      if (m.conversationId !== activeIdRef.current) return;
      setMessages((prev) => {
        if (prev.some((p) => p.id === m.messageId)) return prev;
        return [...prev, { id: m.messageId, userId: m.userId, text: m.text, created: m.created }];
      });
      if (m.userId === 'ai') setStreaming('');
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
  }, [socket]);

  // Handle activeId changes: load history and subscribe
  useEffect(() => {
    if (!activeId) return;

    setMessages([]);
    setStreaming('');
    setSubscribed(false);

    const send = socket.send as unknown as ConvSocketSend;

    type MsgResult = { messages: ChatMessage[] };
    void socket.request('getConversationMessages', { conversationId: activeId }).then((res) => {
      setMessages((res as MsgResult).messages);
    });

    void send('conv:subscribe', { conversationId: activeId }).then(() => {
      setSubscribed(true);
    });

    return () => {
      void send('conv:unsubscribe', { conversationId: activeId }).catch(() => { /* noop */ });
    };
  }, [socket, activeId]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  async function handleNewConversation(): Promise<void> {
    type CreateResult = { id: string };
    const { id } = (await socket.request('createConversation', {})) as CreateResult;
    const newConv: ConversationSummary = { id, title: 'New conversation', created: Date.now() };
    setConversations((prev) => [newConv, ...prev]);
    setActiveId(id);
  }

  async function handleDeleteConversation(convId: string, e: React.MouseEvent): Promise<void> {
    e.stopPropagation();
    await socket.request('deleteConversation', { conversationId: convId });
    setConversations((prev) => prev.filter((c) => c.id !== convId));
    if (activeId === convId) {
      setActiveId(null);
      setMessages([]);
    }
  }

  async function handleSend(): Promise<void> {
    const text = inputText.trim();
    if (!text || !activeId || !subscribed || sending) return;
    setSending(true);
    setInputText('');

    const title = text.slice(0, 60);
    setConversations((prev) =>
      prev.map((c) => (c.id === activeId && c.title === 'New conversation' ? { ...c, title } : c)),
    );

    try {
      const send = socket.send as unknown as ConvSocketSend;
      await send('conv:ai-message', { conversationId: activeId, text });
    } finally {
      setSending(false);
    }
  }

  return (
    <PageLayout
      header={
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <Text weight="bold" size="xl">Chat</Text>
        </div>
      }
    >
      <div style={{ display: 'flex', gap: 0, height: '100%', minHeight: 500 }}>

        {/* Sidebar */}
        <div
          style={{
            width: 240,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            borderRight: '1px solid var(--app-border, #ddd)',
            paddingRight: 12,
          }}
        >
          <Button
            data-id="new-conversation"
            onClick={() => { void handleNewConversation(); }}
          >
            + New Chat
          </Button>

          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
            {conversations.length === 0 && (
              <Text size="sm" style={{ opacity: 0.5, padding: '8px 4px' }}>No conversations yet</Text>
            )}
            {conversations.map((conv) => (
              <div
                key={conv.id}
                data-id={`conversation-item-${conv.id}`}
                onClick={() => { setActiveId(conv.id); }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  background: activeId === conv.id ? 'rgba(80,140,255,0.15)' : 'transparent',
                  gap: 6,
                }}
              >
                <Text
                  size="sm"
                  style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {conv.title || 'New conversation'}
                </Text>
                <Button
                  size="sm"
                  variant="error"
                  aria-label="Delete conversation"
                  data-id={`delete-conversation-${conv.id}`}
                  onClick={(e?: React.MouseEvent) => {
                    if (e) void handleDeleteConversation(conv.id, e);
                  }}
                >
                  ✕
                </Button>
              </div>
            ))}
          </div>
        </div>

        {/* Message thread */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', paddingLeft: 16, gap: 8 }}>
          {!activeId ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ opacity: 0.4 }}>Select a conversation or start a new one</Text>
            </div>
          ) : (
            <>
              <div
                data-id="chat-messages"
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  padding: 8,
                }}
              >
                {messages.length === 0 && !streaming && (
                  <Text size="sm" style={{ opacity: 0.4, textAlign: 'center', marginTop: 40 }}>
                    {subscribed ? 'No messages yet — send one below' : 'Connecting…'}
                  </Text>
                )}
                {messages.map((m) => {
                  const isAI = m.userId === 'ai';
                  const isSelf = !isAI && m.userId === userId;
                  return (
                    <div
                      key={m.id}
                      data-role={isAI ? 'assistant' : 'user'}
                      style={{
                        alignSelf: isSelf ? 'flex-end' : 'flex-start',
                        maxWidth: '78%',
                        padding: '8px 12px',
                        borderRadius: 12,
                        background: isSelf
                          ? 'rgba(80,140,255,0.2)'
                          : 'rgba(255,255,255,0.08)',
                      }}
                    >
                      <Text size="xs" style={{ opacity: 0.5, marginBottom: 2 }}>
                        {isAI ? 'AI' : 'You'}
                      </Text>
                      <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{m.text}</Text>
                    </div>
                  );
                })}
                {streaming && (
                  <div
                    data-id="chat-streaming"
                    style={{
                      alignSelf: 'flex-start',
                      maxWidth: '78%',
                      padding: '8px 12px',
                      borderRadius: 12,
                      background: 'rgba(255,255,255,0.08)',
                    }}
                  >
                    <Text size="xs" style={{ opacity: 0.5, marginBottom: 2 }}>AI (typing…)</Text>
                    <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{streaming}</Text>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', paddingBottom: 4 }}>
                <div style={{ flex: 1 }}>
                  <Input
                    label=""
                    value={inputText}
                    onChange={setInputText}
                    placeholder={subscribed ? 'Type a message…' : 'Connecting…'}
                  />
                </div>
                <Button
                  data-id="chat-send"
                  onClick={() => { void handleSend(); }}
                  disabled={sending || !inputText.trim() || !subscribed}
                >
                  {sending ? 'Sending…' : 'Send'}
                </Button>
              </div>
            </>
          )}
        </div>

      </div>
    </PageLayout>
  );
}
