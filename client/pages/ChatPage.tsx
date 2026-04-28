import React, { useEffect, useRef, useState } from 'react';
import { Button, Input, PageLayout, Text, useApp } from 'ugly-app/client';

interface ChatConversation {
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

interface ListConversationsResponse {
  conversations: ChatConversation[];
}

interface GetMessagesResponse {
  messages: ChatMessage[];
}

interface CreateConversationResponse {
  id: string;
}

interface SendMessageResponse {
  userMessageId: string;
  assistantMessageId: string;
}

export default function ChatPage(): React.ReactElement {
  const { socket } = useApp();
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void socket.request('listChatConversations', {}).then((res: unknown) => {
      const data = res as ListConversationsResponse;
      setConversations(data.conversations);
      if (data.conversations.length > 0 && !activeId) {
        setActiveId(data.conversations[0]!.id);
      }
    });
  }, [socket]);

  useEffect(() => {
    if (!activeId) { setMessages([]); return; }
    void socket.request('getChatMessages', { conversationId: activeId }).then((res: unknown) => {
      setMessages((res as GetMessagesResponse).messages);
    });
  }, [socket, activeId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function handleNewChat(): Promise<void> {
    const res = (await socket.request('createChatConversation', { title: 'New Chat' })) as CreateConversationResponse;
    const conv: ChatConversation = { id: res.id, title: 'New Chat', created: Date.now() };
    setConversations((prev) => [conv, ...prev]);
    setActiveId(res.id);
    setMessages([]);
  }

  async function handleSend(): Promise<void> {
    const text = input.trim();
    if (!text || !activeId || loading) return;
    setLoading(true);
    const optimistic: ChatMessage = { id: 'pending-user', role: 'user', text, created: Date.now() };
    setMessages((prev) => [...prev, optimistic]);
    setInput('');
    try {
      await socket.request('sendChatMessage', { conversationId: activeId, text }) as SendMessageResponse;
      const refreshed = (await socket.request('getChatMessages', { conversationId: activeId })) as GetMessagesResponse;
      setMessages(refreshed.messages);
      const convs = (await socket.request('listChatConversations', {})) as ListConversationsResponse;
      setConversations(convs.conversations);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== 'pending-user'));
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <PageLayout
      header={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text weight="bold">Chat</Text>
        </div>
      }
    >
      <div style={{ display: 'flex', height: 'calc(100vh - 120px)', gap: 0 }}>
        {/* Sidebar */}
        <div
          data-id="chat-sidebar"
          style={{
            width: 260,
            minWidth: 260,
            borderRight: '1px solid var(--app-border, #ddd)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: 12 }}>
            <Button
              data-id="new-chat-button"
              onClick={() => { void handleNewChat(); }}
              style={{ width: '100%' }}
            >
              + New Chat
            </Button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px' }}>
            {conversations.map((conv) => (
              <div
                key={conv.id}
                data-id={`chat-conversation-${conv.id}`}
                onClick={() => { setActiveId(conv.id); }}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  cursor: 'pointer',
                  marginBottom: 4,
                  background: activeId === conv.id ? 'rgba(80,140,255,0.15)' : 'transparent',
                  fontWeight: activeId === conv.id ? 600 : 400,
                  fontSize: 14,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {conv.title}
              </div>
            ))}
            {conversations.length === 0 && (
              <Text size="sm" style={{ opacity: 0.5, padding: 12 }}>No conversations yet</Text>
            )}
          </div>
        </div>

        {/* Main chat area */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {/* Messages */}
          <div
            data-id="chat-messages"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            {!activeId && (
              <Text style={{ opacity: 0.5, textAlign: 'center', marginTop: 40 }}>
                Select a conversation or start a new chat
              </Text>
            )}
            {activeId && messages.length === 0 && (
              <Text style={{ opacity: 0.5, textAlign: 'center', marginTop: 40 }}>
                Send a message to start the conversation
              </Text>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                data-role={m.role}
                style={{
                  alignSelf: m.role === 'assistant' ? 'flex-start' : 'flex-end',
                  maxWidth: '75%',
                  padding: '10px 14px',
                  borderRadius: 12,
                  background: m.role === 'assistant'
                    ? 'rgba(255,255,255,0.08)'
                    : 'rgba(80,140,255,0.2)',
                }}
              >
                <Text size="xs" style={{ opacity: 0.5, marginBottom: 2 }}>
                  {m.role === 'assistant' ? 'AI' : 'You'}
                </Text>
                <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{m.text}</Text>
              </div>
            ))}
            {loading && (
              <div
                data-id="chat-loading"
                style={{
                  alignSelf: 'flex-start',
                  padding: '10px 14px',
                  borderRadius: 12,
                  background: 'rgba(255,255,255,0.08)',
                }}
              >
                <Text size="sm" style={{ opacity: 0.6 }}>AI is thinking…</Text>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div
            style={{
              padding: 12,
              borderTop: '1px solid var(--app-border, #ddd)',
              display: 'flex',
              gap: 8,
              alignItems: 'flex-end',
            }}
          >
            <div style={{ flex: 1 }}>
              <Input
                data-id="chat-input"
                label=""
                value={input}
                onChange={setInput}
                placeholder={activeId ? 'Type a message…' : 'Select a conversation first'}
              />
            </div>
            <Button
              data-id="chat-send"
              onClick={() => { void handleSend(); }}
              disabled={!input.trim() || !activeId || loading}
            >
              Send
            </Button>
          </div>
        </div>
      </div>
    </PageLayout>
  );
}
