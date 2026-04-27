import type { CheckResult, TaskChecker } from './check-helpers.js';
import {
  anyFilePathUnderMatches,
  fileMatches,
  runTscInWorkspace,
  unpackArtifactWorkspace,
} from './check-helpers.js';

/**
 * Deterministic checker for `boss-chatgpt-clone`.
 *
 * Encodes the invariants the task's successCriteria calls out in
 * prose. Each check is a boolean produced by a file-content regex.
 * tsc runs on the unpacked workspace as an additional gate.
 *
 * Intentionally narrow: accepts multiple naming shapes (e.g.
 * 'conversation' | 'Conversation') because the prose explicitly
 * says names may vary. Strict on the one semantic contract that
 * matters — the server handler must call `textGen(userId` directly,
 * not `uglyBotRequest('textGen', ...)` — because the task brief
 * distinguishes these and prior cells conflated them.
 */
export const bossChatgptCloneChecker: TaskChecker = {
  taskName: 'boss-chatgpt-clone',
  async check(filesAfter, _ws) {
    const checks: CheckResult['checks'] = [];

    // 1. Conversation collection defined.
    checks.push({
      name: 'shared/collections.ts declares a Conversation collection',
      passed: fileMatches(
        filesAfter,
        'shared/collections.ts',
        /(?:conversation|Conversation)\s*:/,
      ),
    });

    // 2. Message collection defined.
    checks.push({
      name: 'shared/collections.ts declares a Message collection',
      passed: fileMatches(
        filesAfter,
        'shared/collections.ts',
        /(?:message|Message)\s*:/,
      ),
    });

    // 3. An authReq endpoint for sending a message.
    checks.push({
      name: 'shared/api.ts defines an authReq endpoint (sendMessage-like)',
      passed: fileMatches(
        filesAfter,
        'shared/api.ts',
        /(?:sendMessage|createMessage|postMessage|chatMessage)[\s\S]{0,60}authReq/,
      ),
    });

    // 4. server/index.ts calls the ugly-app text-gen factory directly.
    // Task prompt's `textGen(userId)` is shorthand — `ugly-app/server`
    // actually exports `createTextGen` (see TextGen.ts). Accept either
    // form. Rejects `uglyBotRequest('textGen', ...)` which is a
    // different API path.
    checks.push({
      name: 'server/index.ts invokes textGen(userId directly',
      passed: fileMatches(
        filesAfter,
        'server/index.ts',
        /\b(?:createTextGen|textGen)\s*\(\s*userId\b/,
      ),
    });

    // 5. /chat route registered. Match `'chat'` or `'/chat'` as a
    // key in the pages map (leading slash optional to match the
    // definePages convention).
    checks.push({
      name: 'shared/pages.ts registers a /chat route',
      passed: fileMatches(filesAfter, 'shared/pages.ts', /['"`]\/?chat['"`]/),
    });

    // 6. client/allPages.ts lazy-loads a chat page.
    checks.push({
      name: 'client/allPages.ts maps the /chat route to a lazy-loaded page',
      passed: fileMatches(filesAfter, 'client/allPages.ts', /chat/i),
    });

    // 7. A chat page component actually exists under client/pages/.
    // Match FILENAME not content so the check isn't satisfied by an
    // unrelated file merely mentioning "chat" in a comment.
    const pageComponent = anyFilePathUnderMatches(
      filesAfter,
      'client/pages',
      /chat/i,
    );
    checks.push({
      name: 'client/pages/ contains a chat page component',
      passed: pageComponent !== null,
      ...(pageComponent ? { detail: `found: ${pageComponent.path}` } : {}),
    });

    const ws = await unpackArtifactWorkspace(filesAfter);
    const tsc = await runTscInWorkspace(ws);
    return {
      checks,
      tscExit: tsc.exit,
      tscErrors: tsc.errors,
      ...(tsc.sample ? { tscErrorSample: tsc.sample } : {}),
    };
  },
};
