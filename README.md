# boss-chatgpt-clone

A coding-agent eval task from [ugly-studio](https://github.com/Effective-Nihilists). The `main` branch is the starting state — the same fixture an agent sees on turn 0.

**Kind:** `feature`  •  **Tags:** `ugly-app`, `full-stack`, `ai`, `boss`

## Prompt

> Build a ChatGPT-like chat feature end-to-end in this ugly-app project.
> 
> Requirements:
> - A user can create multiple chat conversations and see a sidebar of their own conversations.
> - Inside a conversation, the user can send a message and receive an AI reply. Use `textGen(userId)` from `ugly-app/server` to produce the reply. (Check an existing handler in server/index.ts for how other endpoints are structured.)
> - Conversation and message history must persist per-user.
> - Add a route at `/chat` that renders the page (sidebar of conversations + message thread + input box).
> - Follow the framework conventions already in use in this repo: read shared/api.ts, shared/collections.ts, shared/pages.ts, server/index.ts, client/allPages.ts to see how the existing Todo feature is wired, and model your new feature on that pattern.
> 
> Verify with `tsc --noEmit` before declaring done. Do not change anything in node_modules or package.json beyond what the feature requires.

## Success criteria

shared/collections.ts declares at least two new collections (Conversation and Message, or equivalent names) with zod types that carry per-user ownership (userId). shared/api.ts defines authReq endpoints covering: list my conversations, create conversation, send message / get reply. server/index.ts implements each handler with `satisfies RequestHandlers<typeof requests>` — the sendMessage handler must actually call `textGen(userId)` (not stub the reply). shared/pages.ts declares a `/chat` route; client/allPages.ts maps it to a lazy-loaded component; a chat page component exists under client/pages/ that renders the conversation sidebar + message thread + input. tsc --noEmit passes. Partial credit categories: (a) backend only (no UI) = partial, (b) UI skeleton but no textGen integration = partial, (c) full loop + tsc clean = pass.

## Budget

- Max turns: 40
- Max cost (USD): 3
- Timeout: 900s

## Branches

Each eval run pushes a branch named `<model-slug>-<unix-timestamp>` (e.g. `opus-4-7-1745764987`, `auto-1745765012`). Diff any branch against `main` to see what that model produced.

## Local run

```bash
npm install
npm test  # if defined — see package.json
```

## Grading

If `eval/check.ts` exists, the eval harness runs it after the agent finishes. It returns a deterministic pass/fail scorecard.
