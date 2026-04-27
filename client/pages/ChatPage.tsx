import React, { useEffect, useRef, useState } from 'react';
import { Button, PageLayout, Text, useApp } from 'ugly-app/client';
import type { Conversation, Message } from '../../shared/collections';

function formatDate(value: Date | number): string {
  const d = value instanceof Date ? value : new Date(Number(value));
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function ChatPage(): React.ReactElement {
  const { socket, userId } = useApp();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [streaming, setStreaming] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = socket.trackDocs<Conversation>(
      'conversation',
      { keys: { userId } },
      (list) => {
        const sorted = [...list].sort((a, b) => {
          const aTime = a.updated instanceof Date ? a.updated.getTime() : Number(a.updated);
          const bTime = b.updated instanceof Date ? b.updated.getTime() : Number(b.updated);
          return bTime - aTime;
        });
        setConversations(sorted);
      },
    );
    return unsub;
  }, [socket, userId]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    const unsub = socket.trackDocs<Message>(
      'message',
      { keys: { conversationId: selectedId } },
      (list) => {
        const sorted = [...list].sort((a, b) => {
          const aTime = a.created instanceof Date ? a.created.getTime() : Number(a.created);
          const bTime = b.created instanceof Date ? b.created.getTime() : Number(b.created);
          return aTime - bTime;
        });
        setMessages(sorted);
      },
    );
    return unsub;
  }, [socket, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setSubscribed(false);
      return;
    }
    setSubscribed(false);
    let active = true;
    void (socket.send as (type: string, data: object) => Promise<unknown>)(
      'conv:subscribe',
      { conversationId: selectedId },
    ).then(() => {
      if (active) setSubscribed(true);
    });
    return () => {
      active = false;
      void (socket.send as (type: string, data: object) => Promise<unknown>)(
        'conv:unsubscribe',
        { conversationId: selectedId },
      ).catch(() => undefined);
    };
  }, [socket, selectedId]);

  useEffect(() => {
    const unsubs = [
      socket.on('conv:ai-stream-start' as never, (() => { setStreaming(''); }) as never),
      socket.on('conv:ai-stream-chunk' as never, ((data: { accumulated: string }) => {
        setStreaming(data.accumulated);
      }) as never),
      socket.on('conv:ai-stream-end' as never, (() => { setStreaming(''); }) as never),
    ];
    return () => { for (const unsub of unsubs) unsub(); };
  }, [socket]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  async function handleNewConversation(): Promise<void> {
    const { id } = (await socket.request('createConversation', {})) as { id: string };
    setSelectedId(id);
  }

  async function handleDeleteConversation(conversationId: string, e: React.MouseEvent): Promise<void> {
    e.stopPropagation();
    if (selectedId === conversationId) setSelectedId(null);
    await socket.request('deleteConversation', { conversationId });
  }

  async function handleSend(): Promise<void> {
    const text = inputText.trim();
    if (!text || !selectedId || !subscribed || sending) return;
    setSending(true);
    setInputText('');
    try {
      await (socket.send as (type: string, data: object) => Promise<unknown>)(
        'conv:ai-message',
        { conversationId: selectedId, text },
      );
    } finally {
      setSending(false);
    }
  }

  const selectedConv = conversations.find((c) => c._id === selectedId);

  return (
    <PageLayout>
      <div style={{ display: 'flex', height: 'calc(100vh - 80px)', overflow: 'hidden' }}>
        {/* Sidebar */}
        <div
          style={{
            width: 260,
            flexShrink: 0,
            borderRight: '1px solid rgba(128,128,128,0.2)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: '12px 10px', borderBottom: '1px solid rgba(128,128,128,0.2)' }}>
            <Button
              data-id="new-conversation"
              onClick={() => { void handleNewConversation(); }}
              style={{ width: '100%' }}
            >
              + New Chat
            </Button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {conversations.length === 0 && (
              <div style={{ padding: 16 }}>
                <Text size="sm" style={{ opacity: 0.5 }}>No conversations yet</Text>
              </div>
            )}
            {conversations.map((conv) => (
              <div
                key={conv._id}
                data-id={`conversation-item-${conv._id}`}
                onClick={() => { setSelectedId(conv._id); }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '10px 10px',
                  cursor: 'pointer',
                  background: selectedId === conv._id ? 'rgba(128,128,128,0.15)' : 'transparent',
                  borderBottom: '1px solid rgba(128,128,128,0.08)',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    size="sm"
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      display: 'block',
                    }}
                  >
                    {conv.title || 'New Chat'}
                  </Text>
                  <Text size="xs" style={{ opacity: 0.4 }}>
                    {formatDate(conv.updated)}
                  </Text>
                </div>
                <button
                  data-id={`delete-conversation-${conv._id}`}
                  aria-label="Delete conversation"
                  onClick={(e) => { void handleDeleteConversation(conv._id, e); }}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '2px 6px',
                    opacity: 0.4,
                    fontSize: 14,
                    flexShrink: 0,
                    borderRadius: 4,
                  }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Main area */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {!selectedId ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'column',
                gap: 16,
              }}
            >
              <Text size="xl" weight="bold">ChatGPT Clone</Text>
              <Text size="sm" style={{ opacity: 0.5 }}>Select a conversation or start a new one</Text>
              <Button
                data-id="start-new-chat"
                onClick={() => { void handleNewConversation(); }}
              >
                Start New Chat
              </Button>
            </div>
          ) : (
            <>
              <div
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid rgba(128,128,128,0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <div style={{ flex: 1 }}>
                  <Text weight="bold">{selectedConv?.title || 'New Chat'}</Text>
                </div>
                <Text size="xs" style={{ opacity: 0.4 }}>
                  {subscribed ? 'Connected' : 'Connecting…'}
                </Text>
              </div>

              <div
                data-id="chat-messages"
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                {messages.length === 0 && !streaming && (
                  <Text size="sm" style={{ opacity: 0.4, textAlign: 'center', marginTop: 60 }}>
                    Send a message to start the conversation
                  </Text>
                )}
                {messages.map((m) => {
                  const isAI = m.userId === 'ai';
                  return (
                    <div
                      key={m._id}
                      data-role={isAI ? 'assistant' : 'user'}
                      style={{
                        alignSelf: isAI ? 'flex-start' : 'flex-end',
                        maxWidth: '75%',
                        padding: '10px 14px',
                        borderRadius: 12,
                        background: isAI
                          ? 'rgba(128,128,128,0.12)'
                          : 'rgba(80,140,255,0.25)',
                      }}
                    >
                      <Text size="xs" style={{ opacity: 0.5, marginBottom: 4 }}>
                        {isAI ? 'Assistant' : 'You'}
                      </Text>
                      <Text size="sm" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                        {m.text}
                      </Text>
                    </div>
                  );
                })}
                {streaming && (
                  <div
                    data-id="chat-streaming"
                    style={{
                      alignSelf: 'flex-start',
                      maxWidth: '75%',
                      padding: '10px 14px',
                      borderRadius: 12,
                      background: 'rgba(128,128,128,0.12)',
                    }}
                  >
                    <Text size="xs" style={{ opacity: 0.5, marginBottom: 4 }}>Assistant (typing…)</Text>
                    <Text size="sm" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{streaming}</Text>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              <div
                style={{
                  padding: '12px 16px',
                  borderTop: '1px solid rgba(128,128,128,0.2)',
                  display: 'flex',
                  gap: 8,
                  alignItems: 'flex-end',
                }}
              >
                <textarea
                  data-id="chat-input"
                  value={inputText}
                  onChange={(e) => { setInputText(e.target.value); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={subscribed ? 'Message… (Enter to send, Shift+Enter for newline)' : 'Connecting…'}
                  disabled={!subscribed}
                  rows={1}
                  style={{
                    flex: 1,
                    resize: 'none',
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid rgba(128,128,128,0.3)',
                    background: 'rgba(128,128,128,0.05)',
                    color: 'inherit',
                    fontSize: 14,
                    fontFamily: 'inherit',
                    outline: 'none',
                    minHeight: 42,
                    maxHeight: 200,
                    overflowY: 'auto',
                  }}
                />
                <Button
                  data-id="chat-send"
                  aria-label="Send message"
                  onClick={() => { void handleSend(); }}
                  disabled={!inputText.trim() || !subscribed || sending}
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
