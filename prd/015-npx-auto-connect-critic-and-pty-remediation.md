# 015 — PRD: `npx` Auto-Connect Critic Remediation (`autoStarted` Single-Tab Reuse, `AbortController` Start Cancel, Real-TTY `stdin.pause()` Exit & Relative PRD Paths)

Today: 2026-12-03

## Pre-Design Checkpoint

1. **Files, schemas & contracts verified (`0` DB changes, `0` npm dependencies)**:
   - Verified `src/wizard.mjs` (`L5-L16` imports from `./config-store.mjs`, `L47-L85` `detectCliHostIde`, `L255-L326` `createConnectWizardController` & `fetchWithTimeout`, `L464-L532` `handleConnectAccount` start flow, `L679-L748` `ensurePendingConnect`, `L757-L794` `createLineReader`).
   - Verified `src/config-store.mjs` (`L165-L190` `HARNESS_REGISTRY` indexed by `entry.id`).
   - Verified `src/server.mjs` (`L292-L308` `callTool` unauthenticated auto-pair error message).
   - Verified `prd/014-npx-auto-connect-and-v111-release.md` (`L126`), `prd/013-remove-legacy-memoria-commands.md` (`L84`), `prd/012-opencode-connect-auto-poll.md` (`L105`), and `prd/011-local-loopback-and-connect-e2e.md` (`L47`).
2. **States and constraints verified**:
   - `connect_account` output statuses remain `['already_connected', 'waiting_for_browser', 'connected', 'not_started', 'denied', 'expired']`.
3. **Every referenced function behaves as claimed**:
   - `src/wizard.mjs#handleConnectAccount` (`L465`) currently calls `close()` unconditionally on `action === 'start'`, clobbering an active or newly-approved `ensurePendingConnect` session and opening a duplicate browser tab.
   - `src/wizard.mjs#ensurePendingConnect` (`L712-L728`) races `handleConnectAccount` against a `3000ms` timer without passing an `AbortSignal`, allowing a slow `/v1/auth/device/start` response (`>3s`) to finish in the background and pop open a zombie browser tab.
   - `src/wizard.mjs#createLineReader.close` (`L790-L792`) calls `rl.close()` without `input.pause?.()`, leaving real interactive TTY `process.stdin` (`!EOF`) active after `runCliSetupWizard` finishes.
4. **Concrete `file#symbol` references**: Every workstream specifies exact `file#symbol` and `Lstart-Lend` anchors.
5. **Complete lifecycle traced end-to-end**:
   - Turn-1 `ensurePendingConnect` marks `autoStarted = true` with an `AbortController` (`3000ms`). If an LLM subsequently calls `connect_account({ action: "start" })` (without a conflicting `tool` override), `handleConnectAccount` consumes `autoStarted = false` and returns the active `waiting_for_browser` code (or `connected` if already approved) with `0` extra `/v1/auth/device/start` requests and `0` extra browser tabs. Subsequent explicit `action: "start"` calls (`autoStarted === false`) still generate fresh device codes as before.
   - Interactive TTY `npx -y @kolivri/memoreal-mcp` reads Choice `[1]`, calls `createLineReader.close()` -> `rl.close()` + `input.pause()`, completes browser pairing, and exits `0` immediately on real kernel PTYs (`/dev/pts/*`).
6. **Callers and existing tests checked**:
   - Verified `test/wizard-unit.test.mjs`, `test/memoria-mcp.test.mjs`, `test/local-mode-and-connect.e2e.test.mjs` (`L582-L618`), `test/connect-wizard.test.mjs`, `test/readme-and-install.test.mjs`, and `test/npx-auto-connect.e2e.test.mjs`.

### Problem Solver Decision Record
- **Broken Assumption & Escape Altitude $L^*$**: Shattered two assumptions at `L3` / `L6` (Local State Machine & Process IO): (1) that `ensurePendingConnect` and `POLITE_ONBOARDING_ACTION`'s `connect_account({ action: "start" })` won't both run in the same Turn-1 sequence, and (2) that `rl.close()` pauses a real non-EOF TTY `process.stdin`.
- **Concept-Tree Occam Prune**: Pruned external lock files in favor of a single boolean transition flag (`autoStarted`) on `createConnectWizardController` + standard `AbortController` propagation + `input.pause()` in `createLineReader.close()`.
- **Unified Concept Set (Speed & Reliability)**: Idempotent `autoStarted` handoff (`ensurePendingConnect` -> `handleConnectAccount({ action: "start" })`) + `AbortController` cancellation + `input.pause()` FD release.
- **Rejected Epicycle & Solution Occam Delta**: $\Delta\text{files} = 0$ new files.
- **Chosen Mechanism**: `Rung 3` deterministic FSM transition (`autoStarted` consumed once) + `AbortSignal` propagation + TTY stream pause.
- **Codebase Consolidation**: Reuses `HARNESS_REGISTRY` from `src/config-store.mjs` (`L165`) and mirrors `promptHidden`'s `input.pause()` (`src/wizard.mjs#L696-L700`).
- **Verification Proof Contract (for QA)**:
  - Repro Command: `node --test ./test/readme-and-install.test.mjs ./test/wizard-unit.test.mjs ./test/memoria-mcp.test.mjs ./test/npx-auto-connect.e2e.test.mjs`
  - Invariant Assertion: Auto-pair followed by `connect_account({ action: "start" })` sends `1` `/v1/auth/device/start` request and opens `<= 1` browser tab; `>3000ms` `/v1/auth/device/start` aborts with `0` browser tabs and `state.status === 'not_started'`; non-EOF TTY stream pauses on `createLineReader.close()`; zero local `/Users/<owner>` paths remain in `prd/011..014`.
  - Regression Suite: `npm test`

## Questions & Answers

None (`openQuestions: 0`).

## Verification Criteria
1. Auto-pair (`ensurePendingConnect`) followed by `connect_account({ action: "start" })` reuses the active device code without opening a second browser tab or resetting `connected` state (`node --test ./test/wizard-unit.test.mjs ./test/npx-auto-connect.e2e.test.mjs`).
2. Timed-out `/v1/auth/device/start` requests in `ensurePendingConnect` abort cleanly via `AbortSignal` without late state mutation or zombie browser tabs (`node --test ./test/wizard-unit.test.mjs`).
3. `createLineReader.close()` pauses `input` so real interactive TTY terminals exit `0` immediately after `runCliSetupWizard` completes, zero `/Users/<owner>` paths remain in `prd/011..014`, and full `npm test` passes `100%`.

## Workstream Manifest

```json
{
  "prdId": "015-npx-auto-connect-critic-and-pty-remediation",
  "targetBranch": "fix/npx-critic-and-pty",
  "worktreePath": ".worktrees/fix-npx-critic-and-pty",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Sanitize absolute local username paths in prd/011..014 and add hygiene assertion",
      "description": "Replace absolute /Users/... worktree paths in prd/011..014 with relative .worktrees/... paths and enforce in test/readme-and-install.test.mjs.",
      "instructions": "1. Read `prd/014-npx-auto-connect-and-v111-release.md` (L120-L135), `prd/013-remove-legacy-memoria-commands.md` (L80-L92), `prd/012-opencode-connect-auto-poll.md` (L100-L112), `prd/011-local-loopback-and-connect-e2e.md` (L42-L55), and `test/readme-and-install.test.mjs` (L215-L245).\n2. Replace `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/` with `.worktrees/` in `prd/014-npx-auto-connect-and-v111-release.md` (L126), `prd/013-remove-legacy-memoria-commands.md` (L84), `prd/012-opencode-connect-auto-poll.md` (L105), and `prd/011-local-loopback-and-connect-e2e.md` (L47).\n3. In `test/readme-and-install.test.mjs` (L218-L242), add an assertion verifying `prd/011-local-loopback-and-connect-e2e.md`, `prd/012-opencode-connect-auto-poll.md`, `prd/013-remove-legacy-memoria-commands.md`, and `prd/014-npx-auto-connect-and-v111-release.md` do not contain `/Users/stasarshanski`. Run `node --test ./test/readme-and-install.test.mjs`.",
      "atomicChanges": [
        "prd/014-npx-auto-connect-and-v111-release.md (L126), prd/013-remove-legacy-memoria-commands.md (L84), prd/012-opencode-connect-auto-poll.md (L105), & prd/011-local-loopback-and-connect-e2e.md (L47): replace absolute `/Users/...` `worktreePath` with relative `.worktrees/...`.",
        "test/readme-and-install.test.mjs (L218-L242): add hygiene check asserting zero `/Users/stasarshanski` path leaks in `prd/011..014`."
      ],
      "ownedFiles": [
        "prd/014-npx-auto-connect-and-v111-release.md",
        "prd/013-remove-legacy-memoria-commands.md",
        "prd/012-opencode-connect-auto-poll.md",
        "prd/011-local-loopback-and-connect-e2e.md",
        "test/readme-and-install.test.mjs"
      ],
      "readOnlyContext": [
        "prd/015-npx-auto-connect-critic-and-pty-remediation.md"
      ],
      "verifyCmd": "node --test ./test/readme-and-install.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 0,
      "layer": "interfaces_first",
      "dependsOn": [],
      "title": "Fix wizard autoStarted single-tab reuse, AbortController timeout, HARNESS_REGISTRY labels, and TTY stdin.pause()",
      "description": "Prevent duplicate browser tabs/device codes after ensurePendingConnect, abort timed-out starts cleanly, use HARNESS_REGISTRY labels, and pause TTY stdin on reader close.",
      "instructions": "1. Read `src/wizard.mjs` (L1-L95, L255-L335, L460-L535, L670-L800) and `test/wizard-unit.test.mjs` (L790-L920).\n2. In `src/wizard.mjs`:\n   - Import `HARNESS_REGISTRY` from `./config-store.mjs` (`L16`). In `detectCliHostIde` (`L47-L63`), resolve `label: defaultLabelByTool[explicitSlug] || HARNESS_REGISTRY[explicitSlug]?.name || explicitSlug`.\n   - In `createConnectWizardController` (`L255-L330`), add `let autoStarted = false;` (and `toolSlug: ''`, `browserOpened: false` fields on `state`), resetting `autoStarted = false` inside `close()` (`L284-L298`).\n   - In `fetchWithTimeout(url, init = {})` (`L312-L326`), if `init.signal` is provided, throw immediately if `init.signal.aborted`, wire an abort listener on `init.signal` calling `controller.abort()` (cleaned up in `finally`), and pass `signal: controller.signal` to `fetchImpl` so BOTH `init.signal` and `requestTimeoutMs` abort the underlying `fetchImpl` cleanly.\n   - Change signature to `async function handleConnectAccount(args = {}, internalOpts = {})` (`L329`). In `3. Start flow` (`L464+`), BEFORE calling `close()`: compute `const explicitTool = normalizeClientToolSlug(args?.tool); const explicitClientSlug = normalizeClientToolSlug(args?.client_name); const requestedOverride = explicitTool || explicitClientSlug; const hasConflictingTool = Boolean(requestedOverride && state.toolSlug && requestedOverride !== state.toolSlug);`. If `autoStarted && !internalOpts.markAutoStarted && !hasConflictingTool`: (a) if `state.status === 'connected' && resolveApiKey()`, set `autoStarted = false` and return `{ status: 'connected', ...(state.workspace ? { workspace: state.workspace } : {}), message: 'Memoreal is connected and ready with zero IDE restart! Present Step 3 of the 3-Click Wizard via AskUserQuestion (Claude Code) or question (OpenCode & Cursor): \"Yes — Index repo now (Recommended)\" vs \"Later\".' }`; (b) if `state.status === 'waiting_for_browser' && Date.now() < state.expiresAtMs && (state.verification_uri_complete || state.verification_uri)`, set `autoStarted = false` and return `{ status: 'waiting_for_browser', user_code: state.user_code, verification_uri: state.verification_uri, verification_uri_complete: state.verification_uri_complete, expires_in: Math.max(1, Math.round((state.expiresAtMs - Date.now()) / 1000)), browser_opened: Boolean(state.browserOpened), message: 'Step 2: Share the clickable verification link in chat, then immediately call connect_account({ action: \"wait\", wait_timeout_sec: 120 }) to complete pairing automatically once the user clicks Authorize in their browser (1,000 free calls, zero copy-paste). If wait times out while still waiting_for_browser, show card \"I clicked Authorize — Verify\" via AskUserQuestion / question calling connect_account({ action: \"status\" }).' }`. Otherwise proceed with `close()`, pass `signal: internalOpts.signal` to `fetchWithTimeout`, check `if (internalOpts.signal?.aborted) throw new Error('Device authorization start aborted');` right after `await startRes.json()` BEFORE mutating `state` or calling `openUrlInBrowser`, and record `autoStarted = Boolean(internalOpts.markAutoStarted)`, `state.toolSlug = toolSlug || ''`, `state.browserOpened = Boolean(browserOpened)`.\n   - In `ensurePendingConnect({ openBrowser = true, startTimeoutMs = 3000 } = {})` (`L679-L748`), replace the un-aborted `Promise.race` with `const abortController = new AbortController(); const timer = setTimeout(() => abortController.abort(), startTimeoutMs); timer.unref?.();` and `await handleConnectAccount({ action: 'start', open_browser: openBrowser }, { signal: abortController.signal, markAutoStarted: true })` (clearing `timer` in `finally`).\n   - In `createLineReader.close()` (`L790-L793`), call `rl.close(); if (typeof input?.pause === 'function') { try { input.pause(); } catch {} }` so real non-EOF TTY streams release the event loop when `runCliSetupWizard` finishes.\n3. In `test/wizard-unit.test.mjs`, add unit tests verifying: (a) `detectCliHostIde({}, 'gemini')` returns `label: 'Gemini CLI'` via `HARNESS_REGISTRY`, (b) `ensurePendingConnect` followed by `handleConnectAccount({ action: 'start' })` reuses the single `/v1/auth/device/start` code and spawns browser once (while a 2nd explicit `action: 'start'` starts a fresh code, and if already approved before the 1st explicit `action: 'start'`, returns `connected`), (c) `ensurePendingConnect({ startTimeoutMs: 40 })` against a slow `200ms` `/v1/auth/device/start` aborts via `AbortSignal`, returns `null`, leaves `status: 'not_started'`, and spawns `0` browsers even after `250ms`, and (d) `runCliSetupWizard` on a custom `PassThrough` stream without `end()` calls `input.pause()`. Run `node --test ./test/wizard-unit.test.mjs`.",
      "atomicChanges": [
        "src/wizard.mjs (L16, L47-L63): import `HARNESS_REGISTRY` and use `HARNESS_REGISTRY[explicitSlug]?.name` fallback in `detectCliHostIde`.",
        "src/wizard.mjs (L266-L330, L464-L520, L679-L793): add `autoStarted` single-tab reuse in `handleConnectAccount`, `AbortSignal` propagation in `ensurePendingConnect` & `fetchWithTimeout`, and `input.pause()` in `createLineReader.close()`.",
        "test/wizard-unit.test.mjs: add unit tests covering `HARNESS_REGISTRY` labels, `autoStarted` reuse (waiting & already-connected), `AbortSignal` timeout cancellation, and TTY `input.pause()`."
      ],
      "ownedFiles": [
        "src/wizard.mjs",
        "test/wizard-unit.test.mjs"
      ],
      "readOnlyContext": [
        "prd/015-npx-auto-connect-critic-and-pty-remediation.md",
        "src/config-store.mjs"
      ],
      "verifyCmd": "node --test ./test/wizard-unit.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-1"],
      "title": "Clarify active auto-pair message in src/server.mjs callTool",
      "description": "Update callTool autoPair error prefix to state device pairing is already active (call action=wait directly, not action=start) with verification_uri fallback and unit test.",
      "instructions": "1. Read `src/server.mjs` (L285-L315) and `test/memoria-mcp.test.mjs` (L300-L330).\n2. In `src/server.mjs` (`L297-L307`), compute `const pairUrl = autoPair?.verification_uri_complete || autoPair?.verification_uri || '';` and format the prefix as: `pairUrl ? \\`1-Click Browser Authorization Already Started (Code: \\${autoPair.user_code}): \\${pairUrl} — device pairing is already active; share this clickable link in chat and call connect_account({ action: \"wait\", wait_timeout_sec: 120 }) directly (do not call action: \"start\" again) to complete pairing automatically with zero IDE restart!\\\\n\\\\n\\` : ''`.\n3. In `test/memoria-mcp.test.mjs`, add a unit test verifying an initialized `createMemorealMcpService({ clientName: 'Cursor', apiUrl: mockCloudUrl, env: { MEMOREAL_NO_BROWSER: '1', MEMOREAL_API_KEY: '' } })` calling `encode_memory` surfaces `1-Click Browser Authorization Already Started` and `(do not call action: \"start\" again)`. Run `node --test ./test/memoria-mcp.test.mjs`.",
      "atomicChanges": [
        "src/server.mjs#callTool (L297-L307): use `verification_uri_complete || verification_uri` and state that device pairing is already active (`call connect_account({ action: \"wait\" })` directly without calling `action: \"start\"` again).",
        "test/memoria-mcp.test.mjs: add unit test verifying initialized unauthenticated `callTool` surfaces the active auto-pair message."
      ],
      "ownedFiles": [
        "src/server.mjs",
        "test/memoria-mcp.test.mjs"
      ],
      "readOnlyContext": [
        "prd/015-npx-auto-connect-critic-and-pty-remediation.md",
        "src/wizard.mjs"
      ],
      "verifyCmd": "node --test ./test/memoria-mcp.test.mjs"
    },
    {
      "id": "WS-3",
      "wave": 2,
      "layer": "consumers_after",
      "dependsOn": ["WS-0", "WS-1", "WS-2"],
      "title": "Expand npx-auto-connect.e2e.test.mjs for auto-pair + start->wait single-tab reuse, timeout abort, and non-EOF TTY exit",
      "description": "Add E2E scenarios proving zero duplicate browser/device-start when LLM calls action=start after auto-pair, clean >3s start abort, and non-EOF TTY exit.",
      "instructions": "1. Read `test/npx-auto-connect.e2e.test.mjs` (L1-L558), `src/wizard.mjs` (L460-L535, L675-L795), and `src/server.mjs` (L285-L315).\n2. Expand `test/npx-auto-connect.e2e.test.mjs` to assert: (a) in Flow 3 (or Flow 3b), when an unauthenticated initialized `stdio` client triggers Turn-1 auto-pair (`build_context`) AND the LLM subsequently calls `connect_account({ action: 'start' })` followed by `connect_account({ action: 'wait', wait_timeout_sec: 5 })`, `mockCloud` receives **exactly `1`** `POST /v1/auth/device/start` call total (reusing the same `user_code` with zero duplicate tabs), and `encode_memory` succeeds with zero restart; (b) when the user approves Tab #1 BEFORE the LLM calls `connect_account({ action: 'start' })`, `action: 'start'` immediately returns `{ status: 'connected' }` without resetting `state`; (c) in Flow 2, use a non-EOF TTY `PassThrough` input stream (`input.isTTY = true`, writing `'1\\n'` without calling `input.end()`) and assert `runCliSetupWizard` resolves cleanly and pauses `input` (`input.isPaused() === true`). Run `node --test ./test/npx-auto-connect.e2e.test.mjs`.",
      "atomicChanges": [
        "test/npx-auto-connect.e2e.test.mjs: add end-to-end assertions for Turn-1 auto-pair -> `connect_account({ action: 'start' })` -> `action: 'wait'` single-code reuse, pre-approved `action: 'start'` returning `connected`, and non-EOF TTY `input.isPaused()` exit."
      ],
      "ownedFiles": [
        "test/npx-auto-connect.e2e.test.mjs"
      ],
      "readOnlyContext": [
        "prd/015-npx-auto-connect-critic-and-pty-remediation.md",
        "src/wizard.mjs",
        "src/server.mjs"
      ],
      "verifyCmd": "node --test ./test/npx-auto-connect.e2e.test.mjs"
    }
  ]
}
```

## Implementation Results

- **Status:** Complete
- **Branch:** `fix/npx-critic-and-pty`
- **Waves Executed:** Wave 0 (`WS-0` `44/44`, `WS-1` `71/71`), Wave 1 (`WS-2` `15/15`), Wave 2 (`WS-3` `4/4`)
- **Full Integration Verification (`npm test`):** `465/465` tests passing across `78` suites (`0` failures).
- **Deviations from Initial Design:** None.

