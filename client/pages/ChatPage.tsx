import React, { useEffect, useRef, useState } from 'react';
import { Button, Input, PageLayout, Text, useApp } from 'ugly-app/client';

interface ConvSummary {
  id: string;
  title: string;
  created: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  created: number;
}

type SendFn = (type: string, data: object) => Promise<unknown>;

type ListConvsResult = { conversations: ConvSummary[] };
type GetMsgsResult = { messages: Array<{ id: string; userId: string; text: string; created: number }> };
type CreateConvResult = { id: string };

export default function ChatPage(): React.ReactElement {
  const { socket, userId } = useApp();
  const [conversations, setConversations] = useState<ConvSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState('');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [creatingConv, setCreatingConv] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load conversation list on mount
  useEffect(() => {
    void (socket.request('listConversations', {}) as Promise<ListConvsResult>).then(({ conversations: convs }) => {
      setConversations(convs);
    });
  }, [socket, userId]);

  // Subscribe/unsubscribe and load history when selected conversation changes
  useEffect(() => {
    if (!selectedId) return;

    setSubscribed(false);
    setMessages([]);
    setStreaming('');

    let cancelled = false;

    void (socket.request('getConversationMessages', { conversationId: selectedId }) as Promise<GetMsgsResult>).then(({ messages: msgs }) => {
      if (cancelled) return;
      setMessages(msgs.map((m) => ({
        id: m.id,
        role: m.userId === 'ai' ? 'assistant' as const : 'user' as const,
        text: m.text,
        created: m.created,
      })));
    });

    void (socket.send as SendFn)('conv:subscribe', { conversationId: selectedId }).then(() => {
      if (!cancelled) setSubscribed(true);
    });

    return () => {
      cancelled = true;
      void (socket.send as SendFn)('conv:unsubscribe', { conversationId: selectedId }).catch(() => { /* noop */ });
      setSubscribed(false);
    };
  }, [socket, selectedId]);

  // Listen for real-time conversation events
  useEffect(() => {
    if (!selectedId) return;

    const unsubs: (() => void)[] = [];

    unsubs.push(socket.on('conv:message' as never, ((data: Record<string, unknown>) => {
      const m = data as { conversationId: string; messageId: string; userId: string; text: string; created: number };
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
      const d = data as { chunk: string; accumulated: string };
      setStreaming(d.accumulated);
    }) as never));

    unsubs.push(socket.on('conv:ai-stream-end' as never, (() => {
      setStreaming('');
    }) as never));

    return () => { for (const unsub of unsubs) unsub(); };
  }, [socket, selectedId]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  async function handleNewConversation(): Promise<void> {
    setCreatingConv(true);
    try {
      const { id } = await (socket.request('createConversation', {}) as Promise<CreateConvResult>);
      const newConv: ConvSummary = { id, title: 'New Chat', created: Date.now() };
      setConversations((prev) => [newConv, ...prev]);
      setSelectedId(id);
    } finally {
      setCreatingConv(false);
    }
  }

  async function handleSend(): Promise<void> {
    const text = inputText.trim();
    if (!text || !selectedId || !subscribed || sending) return;
    setSending(true);
    try {
      await (socket.send as SendFn)('conv:ai-message', { conversationId: selectedId, text });
      setInputText('');
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  return (
    <PageLayout>
      <div style={{ display: 'flex', height: 'calc(100vh - 120px)', gap: 0 }}>

        {/* Sidebar */}
        <div
          style={{
            width: 260,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            borderRight: '1px solid rgba(255,255,255,0.1)',
            paddingRight: 12,
            gap: 8,
          }}
        >
          <Button
            data-id="new-conversation"
            onClick={() => { void handleNewConversation(); }}
            disabled={creatingConv}
            style={{ width: '100%' }}
          >
            {creatingConv ? 'Creating…' : '+ New Chat'}
          </Button>

          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {conversations.length === 0 && (
              <Text size="sm" style={{ opacity: 0.4, textAlign: 'center', marginTop: 24 }}>
                No conversations yet
              </Text>
            )}
            {conversations.map((conv) => (
              <button
                key={conv.id}
                data-id={`conversation-${conv.id}`}
                onClick={() => { setSelectedId(conv.id); }}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  background: selectedId === conv.id ? 'rgba(80,140,255,0.2)' : 'transparent',
                  color: 'inherit',
                  fontSize: 14,
                  fontWeight: selectedId === conv.id ? 600 : 400,
                }}
              >
                <div
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {conv.title || 'New Chat'}
                </div>
                <div style={{ fontSize: 11, opacity: 0.45, marginTop: 2 }}>
                  {new Date(conv.created).toLocaleDateString()}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Main area */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', paddingLeft: 16, minWidth: 0 }}>
          {!selectedId ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 16,
              }}
            >
              <Text size="xl" weight="bold">ChatGPT-style AI Chat</Text>
              <Text size="sm" style={{ opacity: 0.5 }}>
                Select a conversation or create a new one to get started.
              </Text>
              <Button
                data-id="start-chat"
                onClick={() => { void handleNewConversation(); }}
                disabled={creatingConv}
              >
                {creatingConv ? 'Creating…' : 'Start a new chat'}
              </Button>
            </div>
          ) : (
            <>
              {/* Message thread */}
              <div
                data-id="chat-messages"
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  paddingBottom: 8,
                }}
              >
                {messages.length === 0 && !streaming && (
                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: 0.4,
                    }}
                  >
                    <Text size="sm">
                      {subscribed ? 'Send a message to start the conversation' : 'Connecting…'}
                    </Text>
                  </div>
                )}

                {messages.map((m) => (
                  <div
                    key={m.id}
                    data-id={`message-${m.id}`}
                    data-role={m.role}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: m.role === 'user' ? 'flex-end' : 'flex-start',
                    }}
                  >
                    <Text
                      size="xs"
                      style={{ opacity: 0.45, marginBottom: 3, paddingLeft: 4, paddingRight: 4 }}
                    >
                      {m.role === 'assistant' ? 'AI' : 'You'}
                    </Text>
                    <div
                      style={{
                        maxWidth: '78%',
                        padding: '10px 14px',
                        borderRadius: 12,
                        background: m.role === 'user'
                          ? 'rgba(80,140,255,0.25)'
                          : 'rgba(255,255,255,0.07)',
                        lineHeight: 1.5,
                        fontSize: 14,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                      }}
                    >
                      {m.text}
                    </div>
                  </div>
                ))}

                {streaming && (
                  <div
                    data-id="chat-streaming"
                    style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}
                  >
                    <Text size="xs" style={{ opacity: 0.45, marginBottom: 3, paddingLeft: 4 }}>
                      AI (typing…)
                    </Text>
                    <div
                      style={{
                        maxWidth: '78%',
                        padding: '10px 14px',
                        borderRadius: 12,
                        background: 'rgba(255,255,255,0.07)',
                        lineHeight: 1.5,
                        fontSize: 14,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                      }}
                    >
                      {streaming}
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Input row */}
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'flex-end',
                  paddingTop: 12,
                  borderTop: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
                <div style={{ flex: 1 }} onKeyDown={handleKeyDown}>
                  <Input
                    label=""
                    value={inputText}
                    onChange={setInputText}
                    placeholder={subscribed ? 'Message… (Enter to send)' : 'Connecting…'}
                  />
                </div>
                <Button
                  data-id="send-message"
                  onClick={() => { void handleSend(); }}
                  disabled={sending || !inputText.trim() || !subscribed}
                  aria-label="Send message"
                >
                  {sending ? '…' : 'Send'}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </PageLayout>
  );
}
