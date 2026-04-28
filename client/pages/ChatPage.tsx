import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, PageLayout, Text, useApp } from 'ugly-app/client';
import { useRouter } from '../router';

interface ChatSummary {
  id: string;
  title: string;
  updated: number;
}

interface ChatMessageView {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  created: number;
}

export default function ChatPage({ chatId }: { chatId?: string }): React.ReactElement {
  const { socket } = useApp();
  const router = useRouter();
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const refreshChats = useCallback(async () => {
    const res = await socket.request('listChats', {}) as { chats: ChatSummary[] };
    setChats(res.chats);
    return res.chats;
  }, [socket]);

  const loadMessages = useCallback(async (id: string) => {
    setLoadingMessages(true);
    try {
      const res = await socket.request('listChatMessages', { chatId: id }) as { messages: ChatMessageView[] };
      setMessages(res.messages);
    } finally {
      setLoadingMessages(false);
    }
  }, [socket]);

  useEffect(() => {
    void refreshChats();
  }, [refreshChats]);

  useEffect(() => {
    if (chatId) void loadMessages(chatId);
    else setMessages([]);
  }, [chatId, loadMessages]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const handleNewChat = useCallback(async () => {
    const { id } = await socket.request('createChat', {}) as { id: string };
    await refreshChats();
    router.push('chat', { chatId: id });
  }, [socket, refreshChats, router]);

  const handleSelect = useCallback((id: string) => {
    router.push('chat', { chatId: id });
  }, [router]);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || sending) return;

    let activeId: string | undefined = chatId;
    if (!activeId) {
      const { id } = await socket.request('createChat', {}) as { id: string };
      activeId = id;
      await refreshChats();
      router.push('chat', { chatId: activeId });
    }
    const finalId: string = activeId;

    setSending(true);
    setInput('');

    const optimisticUserId = `tmp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: optimisticUserId, role: 'user', text, created: Date.now() },
    ]);

    try {
      await socket.request('sendMessage', { chatId: finalId, text });
      await loadMessages(finalId);
      await refreshChats();
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserId));
      const msg = err instanceof Error ? err.message : String(err);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: `Error: ${msg}`,
          created: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
    }
  }, [input, sending, chatId, socket, refreshChats, router, loadMessages]);

  return (
    <PageLayout
      header={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text weight="bold">AI Chat</Text>
          <a href="/" style={{ textDecoration: 'none' }}>
            <Button variant="secondary" size="sm">← Home</Button>
          </a>
        </div>
      }
    >
      <div
        data-id="chat-page"
        style={{
          display: 'flex',
          gap: 12,
          height: 'calc(100vh - 120px)',
          minHeight: 480,
        }}
      >
        {/* Sidebar */}
        <aside
          data-id="chat-sidebar"
          style={{
            width: 260,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            borderRight: '1px solid var(--app-border, #ddd)',
            paddingRight: 12,
            overflowY: 'auto',
          }}
        >
          <Button
            data-id="new-chat"
            onClick={() => { void handleNewChat(); }}
          >
            + New chat
          </Button>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
            {chats.length === 0 && (
              <Text size="sm" style={{ opacity: 0.6, padding: '8px 4px' }}>
                No chats yet
              </Text>
            )}
            {chats.map((c) => (
              <button
                key={c.id}
                data-id={`chat-item-${c.id}`}
                onClick={() => { handleSelect(c.id); }}
                style={{
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid transparent',
                  background: c.id === chatId ? 'rgba(0,0,0,0.06)' : 'transparent',
                  cursor: 'pointer',
                  fontSize: 14,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {c.title || 'New chat'}
              </button>
            ))}
          </div>
        </aside>

        {/* Thread + input */}
        <section
          data-id="chat-thread"
          style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}
        >
          <div
            ref={scrollRef}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            {!chatId && (
              <Text size="sm" style={{ opacity: 0.6 }}>
                Start a new chat or pick an existing one from the sidebar.
              </Text>
            )}
            {chatId && messages.length === 0 && !loadingMessages && (
              <Text size="sm" style={{ opacity: 0.6 }}>
                Send a message to begin the conversation.
              </Text>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                data-id={`message-${m.role}`}
                style={{
                  alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '78%',
                  padding: '10px 14px',
                  borderRadius: 12,
                  background: m.role === 'user' ? '#2563eb' : 'rgba(0,0,0,0.06)',
                  color: m.role === 'user' ? 'white' : 'inherit',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontSize: 14,
                  lineHeight: 1.4,
                }}
              >
                {m.text}
              </div>
            ))}
            {sending && (
              <div
                data-id="assistant-typing"
                style={{
                  alignSelf: 'flex-start',
                  padding: '10px 14px',
                  borderRadius: 12,
                  background: 'rgba(0,0,0,0.06)',
                  fontSize: 14,
                  fontStyle: 'italic',
                  opacity: 0.7,
                }}
              >
                Thinking…
              </div>
            )}
          </div>

          <div
            style={{
              borderTop: '1px solid var(--app-border, #ddd)',
              padding: 8,
              display: 'flex',
              gap: 8,
            }}
          >
            <textarea
              data-id="chat-input"
              value={input}
              onChange={(e) => { setInput(e.target.value); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Send a message…"
              rows={2}
              style={{
                flex: 1,
                resize: 'none',
                padding: '10px 12px',
                fontSize: 14,
                borderRadius: 8,
                border: '1px solid #ccc',
                fontFamily: 'inherit',
              }}
            />
            <Button
              data-id="chat-send"
              onClick={() => { void handleSend(); }}
              disabled={sending || !input.trim()}
            >
              {sending ? 'Sending…' : 'Send'}
            </Button>
          </div>
        </section>
      </div>
    </PageLayout>
  );
}
