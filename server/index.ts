import {
  createApp,
  pgQuery,
  emailSend,
  flushPerf,
  pushSend,
  recordFeedback,
  recordPerf,
  uglyBotRequest,
  type AppConfigurator,
  type InboundEmail,
  type RequestHandlers,
} from 'ugly-app';
import { createTextGen } from 'ugly-app/server';
import { enableConversations } from 'ugly-app/conversation/server';
import { enableCollab } from 'ugly-app/collab/server';
import type { CronHandlers } from 'ugly-app/shared';
import { dbDefaults } from 'ugly-app/shared';
import { messages, requests } from '../shared/api';
import type { Chat, ChatMessage, Todo } from '../shared/collections';
import { collections } from '../shared/collections';
import { cronTasks } from '../shared/cron';
import { experiments } from '../shared/experiments';
import en from '../shared/lang/en';
import es from '../shared/lang/es';
import { pages } from '../shared/pages';
import { stringsDef } from '../shared/strings';

const cronHandlers: CronHandlers<typeof cronTasks> = {
  dailyCleanup: async () => {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const result = await pgQuery(
      `DELETE FROM docs_todo WHERE (data->>'done')::boolean = true AND (data->'updated')::bigint < $1`,
      [thirtyDaysAgo.getTime()],
    );
    console.log(`[Cron] dailyCleanup: deleted ${result.rowCount} old completed todos`);
  },
};

const app = createApp(
  { requests, messages },
  {
    createTodo: async (userId, { text }) => {
      const _id = crypto.randomUUID();
      const todo: Todo = { _id, userId, text, done: false, ...dbDefaults() };
      await app.db.setDoc(collections.todo, todo);
      return { id: _id };
    },

    toggleTodo: async (userId, { todoId }) => {
      const todo = await app.db.getDoc(collections.todo, todoId);
      if (!todo?.userId || todo.userId !== userId) throw new Error('Todo not found');
      const updated: Todo = { ...todo, done: !todo.done, ...dbDefaults() };
      await app.db.setDoc(collections.todo, updated);
      return { done: updated.done };
    },

    deleteTodo: async (userId, { todoId }) => {
      const todo = await app.db.getDoc(collections.todo, todoId);
      if (!todo?.userId || todo.userId !== userId) throw new Error('Todo not found');
      await app.db.deleteDoc(collections.todo, todoId);
      return { ok: true };
    },

    sendPush: async (_userId, { targetUserId, title, body, path, query, imageUrl }) => {
      try {
        const result = await pushSend({ targetUserId, title, body, path, ...(query ? { query } : {}), ...(imageUrl ? { imageUrl } : {}) });
        return { sent: result.sent };
      } catch (e) {
        console.error(e);
        return { sent: false };
      }
    },

    triggerTestError: (_userId, { message }) => {
      const msg = message ?? 'Test server error triggered intentionally';
      throw new Error(msg);
    },

    testWorkerThrow: (_userId, { message }) => {
      const msg = message ?? 'Worker task exception test';
      throw new Error(msg);
    },

    testWorkerDbMutation: async (userId, { text }): Promise<{ id: string; verified: boolean }> => {
      const _id = `worker-test-${crypto.randomUUID()}`;
      const todo: Todo = { _id, userId, text, done: false, ...dbDefaults() };
      await app.db.setDoc(collections.todo, todo);
      const readBack = await app.db.getDoc(collections.todo, _id);
      const verified = readBack?._id === _id && readBack?.text === text;
      await app.db.deleteDoc(collections.todo, _id);
      return { id: _id, verified };
    },

    // eslint-disable-next-line @typescript-eslint/require-await
    testWorkerConsoleError: async (_userId, { message }) => {
      const msg = message ?? `[WorkerTest] console.error test ${Date.now()}`;
      console.error(msg);
      return { logged: true };
    },

    triggerTestPerf: async (userId, { operation, durationMs }) => {
      recordPerf(operation, durationMs, userId);
      await flushPerf();
      return { ok: true };
    },

    triggerTestFeedback: async (userId, { type, description }) => {
      await recordFeedback({ type, description, userId });
      return { ok: true };
    },

    sendTestEmail: async (_userId, { userId, subject, html, id }) => {
      await emailSend({ userId, subject, html, id });
      return { ok: true };
    },

    // ─── Chat (ChatGPT-like AI chat) ──────────────────────────────────────
    listChats: async (userId): Promise<{ chats: Array<{ id: string; title: string; updated: number }> }> => {
      const chats: Chat[] = await app.db.find(collections.chat, { userId });
      const sorted = [...chats].sort((a, b) => {
        const ua = a.updated instanceof Date ? a.updated.getTime() : Number(a.updated);
        const ub = b.updated instanceof Date ? b.updated.getTime() : Number(b.updated);
        return ub - ua;
      });
      return {
        chats: sorted.map((c) => ({
          id: c._id,
          title: c.title,
          updated: c.updated instanceof Date ? c.updated.getTime() : Number(c.updated),
        })),
      };
    },

    createChat: async (userId, { title }): Promise<{ id: string }> => {
      const _id = crypto.randomUUID();
      const chat: Chat = {
        _id,
        userId,
        title: title?.trim() || 'New chat',
        ...dbDefaults(),
      };
      await app.db.setDoc(collections.chat, chat);
      return { id: _id };
    },

    listChatMessages: async (userId, { chatId }): Promise<{ messages: Array<{ id: string; role: 'user' | 'assistant'; text: string; created: number }> }> => {
      const chat: Chat | null = await app.db.getDoc(collections.chat, chatId);
      if (!chat || chat.userId !== userId) throw new Error('Chat not found');
      const msgs: ChatMessage[] = await app.db.find(collections.chatMessage, { chatId });
      const sorted = [...msgs].sort((a, b) => {
        const ca = a.created instanceof Date ? a.created.getTime() : Number(a.created);
        const cb = b.created instanceof Date ? b.created.getTime() : Number(b.created);
        return ca - cb;
      });
      return {
        messages: sorted.map((m) => ({
          id: m._id,
          role: m.role,
          text: m.text,
          created: m.created instanceof Date ? m.created.getTime() : Number(m.created),
        })),
      };
    },

    sendMessage: async (userId, { chatId, text }): Promise<{ userMessageId: string; assistantMessageId: string; reply: string }> => {
      const chat: Chat | null = await app.db.getDoc(collections.chat, chatId);
      if (!chat || chat.userId !== userId) throw new Error('Chat not found');

      const userMessageId = crypto.randomUUID();
      const userMsg: ChatMessage = {
        _id: userMessageId,
        chatId,
        userId,
        role: 'user',
        text,
        ...dbDefaults(),
      };
      await app.db.setDoc(collections.chatMessage, userMsg);

      const history: ChatMessage[] = await app.db.find(collections.chatMessage, { chatId });
      const ordered = [...history].sort((a, b) => {
        const ca = a.created instanceof Date ? a.created.getTime() : Number(a.created);
        const cb = b.created instanceof Date ? b.created.getTime() : Number(b.created);
        return ca - cb;
      });

      const reply = await createTextGen(userId).generate(
        ordered.map((m) => ({ role: m.role, content: m.text })),
        { maxTokens: 1024 },
      );

      const assistantMessageId = crypto.randomUUID();
      const assistantMsg: ChatMessage = {
        _id: assistantMessageId,
        chatId,
        userId,
        role: 'assistant',
        text: reply,
        ...dbDefaults(),
      };
      await app.db.setDoc(collections.chatMessage, assistantMsg);

      if (!chat.title || chat.title === 'New chat') {
        const newTitle = text.trim().slice(0, 60);
        await app.db.setDoc(collections.chat, {
          ...chat,
          title: newTitle || chat.title,
          ...dbDefaults(),
        });
      } else {
        await app.db.setDoc(collections.chat, { ...chat, ...dbDefaults() });
      }

      return { userMessageId, assistantMessageId, reply };
    },
  } satisfies RequestHandlers<typeof requests>,
  collections,
  (configurator: AppConfigurator) => {
    configurator.setPages({ pages });
    configurator.setExperiments(experiments);
    const tables: Record<string, Record<string, string>> = {
      en: en as unknown as Record<string, string>,
      es: es as unknown as Record<string, string>,
    };
    configurator.setStrings({
      defaultLang: stringsDef.defaultLang,
      langs: stringsDef.langs,
      criticalKeys: stringsDef.criticalKeys,
      getTable: (lang) => tables[lang] ?? tables[stringsDef.defaultLang]!,
    });
    configurator.setCronTasks(cronTasks, cronHandlers);
    configurator.setOnEmail(async (inbound: InboundEmail) => {
      await Promise.resolve();
      console.log('[Email] Received:', { from: inbound.from, id: inbound.id, subject: inbound.subject });
    });

    // ── Conversations (AI chat) ────────────────────────────────────────────
    // Note: ConversationDeps.db is set lazily since `app` isn't assigned yet during createApp.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const convDeps: any = { db: null, collections: {}, userGet: () => null, userPrivateGet: () => null };
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    const convServer = enableConversations(configurator, {
      conversationCollection: 'conversation',
      messageCollection: 'message',
      aiChat: {
        async *onMessage(session, userMessage) {
          const data = await uglyBotRequest<{ message: { content: string } }>('textGen', {
            model: 'gemini_2_5_flash',
            messages: [
              ...session.messages.map((m) => ({ role: m.role, content: m.text })),
              { role: 'user', content: userMessage },
            ],
            options: { maxTokens: 512 },
          });
          yield data.message.content;
        },
      },
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    }, convDeps);

    // ── Collaborative editing ──────────────────────────────────────────────
    enableCollab(configurator, {
      async loadState(docId) {
        try {
          const doc = await app.db.getDoc(collections.collabDoc, docId);
          return doc?.yjsState ?? null;
        } catch { return null; }
      },
      async saveState(docId, state, serialized) {
        await app.db.setDoc(collections.collabDoc, {
          _id: docId,
          yjsState: state.yjsState,
          serialized,
          lastSyncedAt: state.lastSyncedAt,
          ...dbDefaults(),
        });
      },
    });

    // Set db after app is initialized (app isn't available during createApp)
    // eslint-disable-next-line @typescript-eslint/require-await
    configurator.setOnAfterStart(async (db) => {
      convDeps.db = db;
      convServer.setDb(db);
    });
  },
);

// eslint-disable-next-line @typescript-eslint/dot-notation
const port = parseInt(process.env['PORT'] ?? '4321');
await app.start(port);
