import React, { useEffect, useRef, useState } from 'react';
import { Button, Card, Input, PageLayout, Text, useApp } from 'ugly-app/client';
import type { Conversation, Message } from '../../shared/collections';

// ─── ChatSidebar ──────────────────────────────────────────────────────────────
function ChatSidebar({
  conversations,
  selectedId,
  onSelect,
  onNew,
}: {
  conversations: Conversation[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
}): React.ReactElement {
  return (
    <div style={{ width: 240, borderRight: '1px solid #333', display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '12px 16px', borderBottom: '1px solid #333', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text weight="bold" size="sm">Chats</Text>
        <Button size="sm" onClick={onNew} data-id="chat-new-conv">+ New</Button>
      </div>
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {conversations.length === 0 && (
          <Text size="xs" style={{ padding: 16, opacity: 0.5, textAlign: 'center' }}>
            No conversations yet
          </Text>
        )}
        {conversations.map((conv) => (
          <div
            key={conv._id}
            data-id={`conv-item-${conv._id}`}
            onClick={() => onSelect(conv._id)}
            style={{
              padding: '10px 16px',
              cursor: 'pointer',
              background: selectedId === conv._id ? 'rgba(255,255,255,0.08)' : 'transparent',
              borderBottom: '1px solid rgba(255,255,255,0.05)',
            }}
          >
            <Text size="sm" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {conv.title || 'New conversation'}
            </Text>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── ChatThread ───────────────────────────────────────────────────────────────
function ChatThread({
  messages,
  streaming,
}: {
  messages: Message[];
  streaming: string;
}): React.ReactElement {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      {messages.length === 0 && !streaming && (
        <Text size="sm" style={{ opacity: 0.4, textAlign: 'center', marginTop: 60 }}>
          Send a message to start the conversation
        </Text>
      )}
      {messages.map((m) => (
        <div
          key={m._id}
          data-role={m.userId === 'ai' ? 'assistant' : 'user'}
          style={{
            alignSelf: m.userId === 'ai' ? 'flex-start' : 'flex-end',
            maxWidth: '75%',
            padding: '10px 14px',
            borderRadius: 16,
            background: m.userId === 'ai' ? 'rgba(255,255,255,0.07)' : 'rgba(80,120,255,0.18)',
          }}
        >
          <Text size="xs" style={{ opacity: 0.5, marginBottom: 2 }}>
            {m.userId === 'ai' ? 'AI' : 'You'}
          </Text>
          <Text size="sm">{m.text}</Text>
        </div>
      ))}
      {streaming && (
        <div
          data-id="chat-streaming"
          style={{
            alignSelf: 'flex-start',
            maxWidth: '75%',
            padding: '10px 14px',
            borderRadius: 16,
            background: 'rgba(255,255,255,0.07)',
          }}
        >
          <Text size="xs" style={{ opacity: 0.5 }}>AI (typing…)</Text>
          <Text size="sm">{streaming}</Text>
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}

// ─── ChatInput ────────────────────────────────────────────────────────────────
function ChatInput({
  value,
  onChange,
  onSend,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  disabled: boolean;
}): React.ReactElement {
  return (
    <div style={{ padding: '12px 16px', borderTop: '1px solid #333', display: 'flex', gap: 8, alignItems: 'flex-end' }}>
      <div style={{ flex: 1 }}>
        <Input
          data-id="chat-input"
          value={value}
          onChange={onChange}
          placeholder="Ask anything…"
          disabled={disabled}
        />
      </div>
      <Button
        data-id="chat-send"
        onClick={() => { void onSend(); }}
        disabled={disabled || !value.trim()}
      >
        Send
      </Button>
    </div>
  );
}

// ─── ChatPage ────────────────────────────────────────────────────────────────
export default function ChatPage(): React.ReactElement {
  const { socket } = useApp();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState('');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [subscribed, setSubscribed] = useState(false);

  // Track user's conversations
  useEffect(() => {
    const unsub = socket.trackDocs<Conversation>(
      'conversation',
      { keys: {} },
      (docs) => { setConversations(docs); },
    );
    return unsub;
  }, [socket]);

  // Track messages for selected conversation
  useEffect(() => {
    setMessages([]);
    setSubscribed(false);
    if (!selectedId) return;

    let cancelled = false;
    const doSub = async () => {
      try {
        await (socket.send as (type: string, data: object) => Promise<unknown>)('conv:subscribe', { conversationId: selectedId });
        if (!cancelled) setSubscribed(true);
      } catch { /* ignore */ }
    };
    void doSub();
    return () => {
      cancelled = true;
      (socket.send as (type: string, data: object) => Promise<unknown>)('conv:unsubscribe', { conversationId: selectedId }).catch(() => { /* noop */ });
    };
  }, [socket, selectedId]);

  // Listen for conversation events
  useEffect(() => {
    const unsubs: (() => void)[] = [];

    unsubs.push(socket.on('conv:message' as never, ((data: Record<string, unknown>) => {
      const m = data as { conversationId: string; messageId: string; userId: string; text: string; created: number };
      if (m.conversationId !== selectedId) return;
      const role = m.userId === 'ai' ? 'assistant' as const : 'user' as const;
      setMessages((prev) => {
        if (prev.some((p) => p._id === m.messageId)) return prev;
        return [...prev, { _id: m.messageId, conversationId: m.conversationId, userId: m.userId, text: m.text, created: new Date(m.created) } as unknown as Message];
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
  }, [socket, selectedId]);

  async function handleSend(): Promise<void> {
    const text = inputText.trim();
    if (!text || !selectedId || sending) return;
    setSending(true);
    setInputText('');
    try {
      await (socket.send as (type: string, data: object) => Promise<unknown>)('conv:ai-message', {
        conversationId: selectedId,
        text,
      });
    } catch {
      setInputText(text);
    } finally {
      setSending(false);
    }
  }

  async function handleNewConversation(): Promise<void> {
    const _id = crypto.randomUUID();
    await (socket.send as (type: string, data: object) => Promise<unknown>)('conv:subscribe', { conversationId: _id });
    setSelectedId(_id);
  }

  return (
    <PageLayout>
      <ChatSidebar
        conversations={conversations}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onNew={handleNewConversation}
      />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {!selectedId ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Text size="sm" style={{ opacity: 0.4 }}>Select or create a conversation</Text>
          </div>
        ) : (
          <>
            <div style={{ padding: '8px 16px', borderBottom: '1px solid #333', display: 'flex', alignItems: 'center' }}>
              <Text size="sm" weight="medium">
                {conversations.find((c) => c._id === selectedId)?.title || 'New conversation'}
              </Text>
            </div>
            <ChatThread messages={messages} streaming={streaming} />
            <ChatInput
              value={inputText}
              onChange={setInputText}
              onSend={handleSend}
              disabled={!subscribed || sending}
            />
          </>
        )}
      </div>
    </PageLayout>
  );
}
