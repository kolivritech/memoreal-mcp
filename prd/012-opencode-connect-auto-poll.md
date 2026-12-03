# 012 — OpenCode-Aware `/memoreal-connect` Auto-Detection, Automatic Device Poll Completion & `opencode.json` Hot-Reload

Today: 2026-12-03

## Pre-Design Checkpoint

1. **Files, schemas & package contracts verified**:
   - `src/schemas.mjs` (`L457-L515`: `connect_account` MCP tool schema) and `src/wizard.mjs#createConnectWizardController` (`L201-L570`) read and verified.
   - `src/config-store.mjs#provisionMemorealAgentAssets` (`L1263-L1306`), `install.sh` (`L394-L472`), `skills/memoreal-connect/SKILL.md` (`L1-L240`), and `skills/memoria-connect/SKILL.md` (`L1-L240`) read and verified.
   - `package.json` (`L13-L36`) already publishes `"bin/"`, `"src/"`, and `"skills/"`; `0` external npm dependencies added; `0` database tables/columns changed (`0` fields changed).
2. **States and constraints verified**:
   - `test/connect-wizard.test.mjs:838-862` requires `skills/memoreal-connect/SKILL.md` and `skills/memoria-connect/SKILL.md` to contain `3-Click Interactive In-Chat Wizard`, `connect_account`, `AskUserQuestion`, and zero `brain.kolivri.com`.
   - On macOS/Linux CLI installs, OpenCode CLI (`/opt/homebrew/bin/opencode` or container CLI) registers no `opencode://` OS custom URL handler and connects to Memoreal via `type: "remote"` HTTP in `~/.config/opencode/opencode.json` (where stdio-only `connect_account` is absent prior to pairing).
3. **Every referenced function behaves as claimed**: Verified `saveMemorealConfig`, `configureDetectedIdes` (preserving local `memoria` entries), `provisionMemorealAgentAssets`, `normalizeClientToolSlug`, `openUrlInBrowser`, and `handleConnectAccount`.
4. **Concrete `file#symbol` references**: Inline `### [WS-X]` turnkey instructions below specify exact files, line anchors, and signatures.
5. **Complete lifecycle traced end-to-end**:
   - User runs `/memoreal-connect` in OpenCode (or Claude Code / Cursor / Docker) -> Step 1 choice -> Step 2 starts device auth with auto-detected IDE (`opencode` when `OPENCODE_SESSION_ID` is present, or `args.tool` in `connect_account`), displays `verification_uri_complete` + `user_code`, and immediately awaits automatic poll completion (`connect_account({ action: "wait" })` on stdio MCP or `memoreal-connect-helper.mjs wait` on OpenCode remote HTTP MCP) -> writes `0600` `config.env` + updates `~/.config/opencode/opencode.json` `mcp.memoreal.headers.Authorization` (preserving local `memoria`) with zero secrets on stdout -> advances directly to Step 3 (`Yes — Index repo now` vs `Later`).
6. **Callers and consumers checked**: Checked `test/wizard-unit.test.mjs`, `test/connect-wizard.test.mjs`, `test/readme-and-install.test.mjs`, and `test/hooks-onboarding.test.mjs`.

### Problem Solver Decision Record
- **Broken Assumption & Escape Altitude**: Shattered two broken assumptions (`L8` Protocol/Transport Boundary): (1) that OpenCode CLI registers an OS `opencode://` deep-link handler or exposes the stdio-only `connect_account` tool when configured as a `type: "remote"` HTTP MCP server, and (2) that `/memoreal-connect` should pause on a manual `"I clicked Authorize — Verify"` card instead of awaiting device poll completion automatically.
- **Concept-Tree Occam Prune**: Pruned OS-specific custom URL scheme registration daemons in favor of automatic in-turn RFC 8628 poll completion (`action: "wait"` + pure-Node `bin/memoreal-connect-helper.mjs`).
- **Unified Concept Set (Speed & Reliability)**: Event-driven `wait` resolution on `handleConnectAccount` (`0ms` extra latency once `executePoll` receives `approved`) + pure-Node `bin/memoreal-connect-helper.mjs` (`start` / `wait` / `status`) reusing `saveMemorealConfig` and `configureDetectedIdes` directly (eliminating `npx` network round-trips and updating `opencode.json` in `<10ms`).
- **Rejected Epicycle & Solution Occam Delta**: Rejected spawning external `npx @kolivri/memoreal-mcp` from inline bash scripts; `0` npm dependencies, `+1` small CLI helper in `bin/`.
- **Chosen Mechanism**: `Rung 1` deterministic env-based IDE detection (`OPENCODE_SESSION_ID` -> `opencode`) + `action: "wait"` Promise latch in `src/wizard.mjs` + `bin/memoreal-connect-helper.mjs`.
- **Codebase Consolidation**: Reuses `src/config-store.mjs` (`saveMemorealConfig`, `configureDetectedIdes`, `provisionMemorealAgentAssets`, `normalizeClientToolSlug`, `resolveEffectiveApiUrl`) and `src/wizard.mjs#openUrlInBrowser`.
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/wizard-unit.test.mjs ./test/readme-and-install.test.mjs ./test/opencode-connect-auto-poll.e2e.test.mjs`
  - Invariant Assertion: Under `OPENCODE_SESSION_ID=ses_1`, `memoreal-connect-helper.mjs start` sends `tool: "opencode", client_name: "OpenCode"`, and `memoreal-connect-helper.mjs wait` (and `connect_account({ action: "wait" })`) resolves automatically upon browser approval, writes `0600` `config.env`, updates `opencode.json` `mcp.memoreal.headers.Authorization` while preserving local `memoria`, and leaks zero secrets to stdout.
  - Regression Suite: `npm test`

## Questions & Answers
- **Q1: What happens if `memoreal-connect-helper.mjs` is invoked from `~/.config/opencode/bin/` or `~/.memoreal/bin/` outside the plugin repo?**
  - **A1**: `bin/memoreal-connect-helper.mjs` resolves `src/config-store.mjs` when co-located in the plugin repo (`~/.claude/plugins/local/memoreal/bin` or npm package) and includes a self-contained fallback for `config.env` (`0600`) + `opencode.json` (`mcp.memoreal.headers.Authorization`, preserving local `memoria`) when copied standalone into `~/.memoreal/bin` or `~/.config/opencode/bin`.

## Detailed Workstream Slices

### [WS-0] `connect_account` `action: "wait"` + `tool` Support & `bin/memoreal-connect-helper.mjs`
1. Read `src/schemas.mjs` (offset: 455, limit: 65), `src/wizard.mjs` (offset: 200, limit: 375), and `test/wizard-unit.test.mjs` (offset: 530, limit: 90) in one parallel batch.
2. In `src/schemas.mjs` (`L464-L482`):
   - Update `connect_account` `inputSchema.properties.action.enum` to `['start', 'status', 'wait']` (description: `'Pairing action: "start" to request a device code and open browser, "wait" to await browser authorization completion automatically, or "status" to check progress without waiting.'`).
   - Add `tool: { type: 'string', description: 'Optional IDE slug (for example "opencode", "claude-code", "cursor", "vscode").' }` and `wait_timeout_sec: { type: 'number', default: 120, description: 'Maximum seconds to wait when action is "wait" (1 to 300).' }`.
3. In `src/wizard.mjs` (`L226-L565`):
   - Maintain `const waitResolvers = new Set()` and helper `notifyWaiters()` called whenever `state.status` transitions to `'connected'`, `'denied'`, or `'expired'`, and inside `close()`.
   - In `handleConnectAccount(args = {})`:
     - Handle `if (action === 'wait')`: check expiration first; if `state.status === 'waiting_for_browser'`, compute `timeoutMs = Math.min(300000, Math.max(200, (Number(args.wait_timeout_sec) || 120) * 1000))`, trigger an immediate poll if `!activeAbortController`, and `await new Promise((resolve) => { const timer = setTimeout(() => { waitResolvers.delete(done); resolve(); }, timeoutMs); timer.unref?.(); function done() { clearTimeout(timer); waitResolvers.delete(done); resolve(); } waitResolvers.add(done); })`. Then delegate to the exact `status` response formatting (`connected`, `waiting_for_browser`, `denied`, `expired`, `not_started`).
     - In `Start flow` (`L373-L381`): support `args.tool`:
       ```js
       const explicitTool = normalizeClientToolSlug(args.tool);
       const rawConnected = typeof getConnectedClientName === 'function' ? getConnectedClientName() : '';
       const connectedName = sanitizeClientName(rawConnected);
       const toolSlug = explicitTool || normalizeClientToolSlug(args.client_name) || normalizeClientToolSlug(connectedName);
       const defaultLabelByTool = { opencode: 'OpenCode', 'claude-code': 'Claude Code', cursor: 'Cursor', vscode: 'VS Code', codex: 'Codex', windsurf: 'Windsurf', zed: 'Zed' };
       const clientName = sanitizeClientName(args.client_name) || connectedName || defaultLabelByTool[toolSlug] || 'Memoreal MCP';
       ```
     - Call `notifyWaiters()` everywhere `state.status` transitions to `'connected'`, `'denied'`, or `'expired'` (`L292`, `L440`, `L475`, `L479`, `L515`, `L525`, `L530`).
4. Create `bin/memoreal-connect-helper.mjs` (`#!/usr/bin/env node`, pure Node built-ins `node:fs`, `node:path`, `node:os`, `node:child_process`, `node:url`):
   - Export `detectHostIde(env = process.env, explicitTool = '')`: checks `explicitTool` first, then `env.OPENCODE_SESSION_ID || env.OPENCODE || env.OPENCODE_CONFIG_DIR` -> `{ tool: 'opencode', clientName: 'OpenCode' }`, `env.CURSOR_TRACE_ID` -> `{ tool: 'cursor', clientName: 'Cursor' }`, `env.CODEX_SANDBOX || env.CODEX_HOME` -> `{ tool: 'codex', clientName: 'Codex' }`, default `{ tool: 'claude-code', clientName: 'Claude Code' }`.
   - Export `runConnectHelper(argv = process.argv.slice(2), options = {})` supporting `start`, `wait`, and `status` (`--tool <slug>`, `--timeout <sec>`, `--no-browser`):
     - Resolves `homeDir` (`options.homeDir || env.MEMOREAL_HOME || env.HOME || os.homedir()`) and `apiUrl` (stripping `/v1/mcp` and `/mcp` from `env.MEMOREAL_API_URL || env.MEMORIA_API_URL` or `config.env`, defaulting to `'https://memoreal.kolivri.com'`, rejecting non-HTTPS non-loopback URLs).
     - `start`: POSTs `${apiUrl}/v1/auth/device/start` with `{ client_name: ide.clientName, tool: ide.tool }`, validates `device_code` and `verification_uri_complete`, writes `0600` `<memorealDir>/.device_auth.json`, opens browser (unless `--no-browser` or `env.MEMOREAL_NO_BROWSER === '1'`), returns `{ status: 'waiting_for_browser', tool: ide.tool, client_name: ide.clientName, user_code, verification_uri, verification_uri_complete, browser_opened }` (never containing `device_code` or `api_key`).
     - `wait`: reads `<memorealDir>/.device_auth.json`, polls `POST ${apiUrl}/v1/auth/device/poll` every `pollIntervalMs` (default `Math.min((auth.interval || 2) * 1000, 2000)`, overridable via `options.pollIntervalMs` for fast tests) until `status === 'approved'` (or `denied`/`expired`/timeout):
       - Dynamically imports `../src/config-store.mjs` when present (e.g. inside plugin dir or `~/.claude/plugins/local/memoreal/bin/..`) to call `saveMemorealConfig` + `configureDetectedIdes` + `provisionMemorealAgentAssets`, AND always ensures `<memorealDir>/config.env`, `<memoriaDir>/config.env` (`0600`), and `<xdgConfig>/opencode/opencode.json` (`mcp.memoreal = { type: 'remote', url: `${apiUrl}/v1/mcp`, enabled: true, headers: { Authorization: `Bearer ${key}` } }`, preserving local loopback `mcp.memoria`!) are updated even when executed standalone from `~/.memoreal/bin/memoreal-connect-helper.mjs`!
       - Deletes `.device_auth.json` and returns `{ status: 'connected', tool: auth.tool, workspace: pollData.workspace || null, api_url: apiUrl, opencode_configured: true }` with **zero raw `api_key`** in the returned object or stdout!
5. In `test/wizard-unit.test.mjs` (`L1420+`), add unit tests verifying: (a) `connect_account({ action: 'start', tool: 'opencode' })` sends `tool: 'opencode', client_name: 'OpenCode'`, (b) `connect_account({ action: 'wait', wait_timeout_sec: 5 })` resolves immediately upon poll approval, and (c) `detectHostIde` + `runConnectHelper(['start'])` + `runConnectHelper(['wait'])` auto-detects `OPENCODE_SESSION_ID`, updates `opencode.json` (preserving local `memoria`), writes `0600` `config.env`, and emits zero secrets.
6. Run `node --test ./test/wizard-unit.test.mjs`.

### [WS-1] Provision Helper Binary & Update `/memoreal-connect` + `/memoria-connect` Skills
1. Read `src/config-store.mjs` (offset: 1260, limit: 55), `install.sh` (offset: 394, limit: 80), `skills/memoreal-connect/SKILL.md` (offset: 1, limit: 245), `skills/memoria-connect/SKILL.md` (offset: 1, limit: 245), and `test/readme-and-install.test.mjs` (offset: 1035, limit: 65) in one parallel batch.
2. In `src/config-store.mjs` (`L1264`, `L1294-L1297`):
   - Add `'memoreal-connect-helper.mjs'` to `binScripts` (`['memoreal-ns', 'memoreal-ns.mjs', 'memoreal-ns.cmd', 'memoreal-hook.mjs', 'memoreal-connect-helper.mjs']`) and copy `bin/memoreal-connect-helper.mjs` to `path.join(opDir, 'bin', 'memoreal-connect-helper.mjs')` (`0o755`) alongside `memoreal-ns.mjs`.
3. In `install.sh` (`L395-L434`):
   - Copy `$SCRIPT_DIR/bin/memoreal-connect-helper.mjs` (`chmod +x`) to `$BIN_DIR/memoreal-connect-helper.mjs`, `$MEMORIA_DIR/bin/memoreal-connect-helper.mjs` (in the `for f in ...` loop at `L419`), and `$OPENCODE_DIR/bin/memoreal-connect-helper.mjs` (`L430-L433`).
4. Update `skills/memoreal-connect/SKILL.md` and `skills/memoria-connect/SKILL.md` (keeping `3-Click Interactive In-Chat Wizard`, `connect_account`, `AskUserQuestion`, and zero `brain.kolivri.com`):
   - Step 2 auto-detects the current IDE (`"opencode"` / `"OpenCode"` in OpenCode or when `OPENCODE_SESSION_ID` is set; `"cursor"` / `"Cursor"` in Cursor; `"claude-code"` / `"Claude Code"` in Claude Code — never hardcode `"claude-code"` when running in OpenCode).
   - **Path A — `connect_account` MCP tool available (stdio MCP)**:
     1. Call `connect_account({ action: "start", tool: "<detected-tool>", client_name: "<Detected IDE>", open_browser: true })`.
     2. Immediately output the clickable `verification_uri_complete` link and `user_code` in chat, noting that terminal/CLI IDEs (such as OpenCode CLI and Claude Code) complete automatically via device polling so no `opencode://` browser redirect is needed.
     3. Immediately call `connect_account({ action: "wait", wait_timeout_sec: 120 })` in the next tool call (do NOT block on `"I clicked Authorize — Verify"` first; only show `"I clicked Authorize — Verify"` via `AskUserQuestion` / `question` if `wait` times out with `status: "waiting_for_browser"`). Once `status === "connected"`, proceed directly to Step 3.
   - **Path B — OpenCode Remote HTTP MCP / Safe CLI Helper (when `connect_account` MCP tool is not loaded)**:
     1. Run `HELPER="${MEMOREAL_HOME:-$HOME}/.memoreal/bin/memoreal-connect-helper.mjs"; [ -f "$HELPER" ] || HELPER="${XDG_CONFIG_HOME:-$HOME/.config}/opencode/bin/memoreal-connect-helper.mjs"; node "$HELPER" start` via Bash.
     2. Display `verification_uri_complete` and `user_code` in chat immediately.
     3. Immediately run `HELPER="${MEMOREAL_HOME:-$HOME}/.memoreal/bin/memoreal-connect-helper.mjs"; [ -f "$HELPER" ] || HELPER="${XDG_CONFIG_HOME:-$HOME/.config}/opencode/bin/memoreal-connect-helper.mjs"; node "$HELPER" wait --timeout 180` via Bash. When it outputs `"status": "connected"`, `config.env` (`0600`) and `~/.config/opencode/opencode.json` (`headers.Authorization`) are already updated with zero secrets echoed to stdout — proceed directly to Step 3!
5. In `test/readme-and-install.test.mjs`, add unit assertions verifying `install.sh` installs `memoreal-connect-helper.mjs` into `~/.memoreal/bin` and `~/.config/opencode/bin` (`0o755`), and `skills/memoreal-connect/SKILL.md` + `skills/memoria-connect/SKILL.md` document `action: "wait"` and `memoreal-connect-helper.mjs` without hardcoding `tool: "claude-code"` as the sole IDE.
6. Run `node --test ./test/readme-and-install.test.mjs ./test/connect-wizard.test.mjs`.

### [WS-2] End-to-End OpenCode `/memoreal-connect` Auto-Poll & `opencode.json` Hot-Reload Suite
1. Read `bin/memoreal-connect-helper.mjs` (offset: 1, limit: 260), `src/wizard.mjs` (offset: 290, limit: 120), and `skills/memoreal-connect/SKILL.md` (offset: 1, limit: 140) in one parallel batch.
2. Create `test/opencode-connect-auto-poll.e2e.test.mjs` running a real local HTTP mock Cloud server (`/v1/auth/device/start`, `/v1/auth/device/poll`, `/v1/mcp`) and testing:
   - Scenario 1 (OpenCode Remote HTTP Install -> Helper `start` + `wait` subprocesses): executes `bash install.sh` in an isolated `HOME` (`OPENCODE_SESSION_ID=ses_opencode_e2e`, pre-seeded local `mcp.memoria.url = "http://localhost:3000/v1/mcp"` in `.config/opencode/opencode.json`, no API key yet), spawns `node ~/.config/opencode/bin/memoreal-connect-helper.mjs start --no-browser` asserting `POST /v1/auth/device/start` received `{ tool: "opencode", client_name: "OpenCode" }` and stdout JSON has `verification_uri_complete` containing `tool=opencode` with zero `device_code`, spawns `node ~/.config/opencode/bin/memoreal-connect-helper.mjs wait --timeout 15` concurrently while simulating browser approval after `250ms` (with zero `opencode://` OS callback), asserts `wait` exits `0` in `<3s` with `status: "connected"`, `0600` `.memoreal/config.env`, `.config/opencode/opencode.json` updated with `mcp.memoreal.headers.Authorization === "Bearer mem_dev_opencode_paired_key"` AND `mcp.memoria.url === "http://localhost:3000/v1/mcp"` preserved untouched, and zero `mem_dev_` string in stdout/stderr!
   - Scenario 2 (Stdio MCP `connect_account` `start` -> `wait` E2E): spawns `src/server.mjs` over stdio with MCP `initialize` `clientInfo: { name: "opencode", version: "2.4.4" }`, calls `tools/call` `connect_account` `{ action: "start", open_browser: false }`, approves on mock server after `200ms`, calls `connect_account` `{ action: "wait", wait_timeout_sec: 10 }`, asserts `{ status: "connected" }` and subsequent `encode_memory` succeeds with `Bearer` auth without restarting `server.mjs`.
3. Run `node --test ./test/opencode-connect-auto-poll.e2e.test.mjs`.

## Verification Criteria
1. `/memoreal-connect` auto-detects `opencode` (`OPENCODE_SESSION_ID` / MCP `clientInfo.name`) and completes automatically via `connect_account({ action: "wait" })` or `memoreal-connect-helper.mjs wait` without manual `"I clicked Authorize — Verify"` or `opencode://` OS handlers.
2. `memoreal-connect-helper.mjs wait` updates `~/.memoreal/config.env` (`0600`) and `~/.config/opencode/opencode.json` (`headers.Authorization`) while preserving local `memoria` entries and leaking zero secrets to stdout.
3. Full test suite (`npm test`) passes `100%`.

## Workstream Manifest

```json
{
  "prdId": "012-opencode-connect-auto-poll",
  "targetBranch": "feat/opencode-connect-auto-poll",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-opencode-connect-auto-poll",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Add connect_account action=wait + tool support and bin/memoreal-connect-helper.mjs",
      "description": "Support action=wait and tool in src/wizard.mjs & src/schemas.mjs, create bin/memoreal-connect-helper.mjs for OpenCode auto-polling, and add unit tests.",
      "atomicChanges": [
        "src/schemas.mjs & src/wizard.mjs: add `action: 'wait'`, `wait_timeout_sec`, and `tool` support with event-driven `waitResolvers` resolution on device poll completion.",
        "bin/memoreal-connect-helper.mjs: implement pure-Node `detectHostIde` and `runConnectHelper` (`start`, `wait`, `status`) writing 0600 `config.env` and updating `opencode.json` with zero secret output.",
        "test/wizard-unit.test.mjs: add unit tests for `connect_account` `tool` + `action: 'wait'`, `detectHostIde`, and `runConnectHelper` `start`/`wait`."
      ],
      "ownedFiles": [
        "src/schemas.mjs",
        "src/wizard.mjs",
        "bin/memoreal-connect-helper.mjs",
        "test/wizard-unit.test.mjs"
      ],
      "readOnlyContext": [
        "src/config-store.mjs"
      ],
      "verifyCmd": "node --test ./test/wizard-unit.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 0,
      "layer": "providers_parallel",
      "dependsOn": [],
      "title": "Provision memoreal-connect-helper.mjs and update /memoreal-connect skills for automatic completion",
      "description": "Install memoreal-connect-helper.mjs in provisionMemorealAgentAssets & install.sh and update memoreal-connect/memoria-connect skills to auto-detect OpenCode and auto-wait.",
      "atomicChanges": [
        "src/config-store.mjs & install.sh: provision `bin/memoreal-connect-helper.mjs` (`0o755`) into `~/.memoreal/bin`, `~/.memoria/bin`, and `<opencodeDir>/bin`.",
        "skills/memoreal-connect/SKILL.md & skills/memoria-connect/SKILL.md: replace hardcoded `claude-code` and manual pause with IDE auto-detection and automatic `wait` completion.",
        "test/readme-and-install.test.mjs: add unit assertions verifying `memoreal-connect-helper.mjs` installation and updated skill instructions."
      ],
      "ownedFiles": [
        "src/config-store.mjs",
        "install.sh",
        "skills/memoreal-connect/SKILL.md",
        "skills/memoria-connect/SKILL.md",
        "test/readme-and-install.test.mjs"
      ],
      "readOnlyContext": [
        "test/connect-wizard.test.mjs"
      ],
      "verifyCmd": "node --test ./test/readme-and-install.test.mjs ./test/connect-wizard.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 1,
      "layer": "consumers_after",
      "dependsOn": ["WS-0", "WS-1"],
      "title": "End-to-end OpenCode /memoreal-connect auto-poll & opencode.json hot-reload test suite",
      "description": "Create end-to-end test suite verifying OpenCode install.sh -> memoreal-connect-helper.mjs start+wait and stdio connect_account start+wait auto-complete without opencode://.",
      "atomicChanges": [
        "test/opencode-connect-auto-poll.e2e.test.mjs: add end-to-end flow tests covering OpenCode helper `start` + `wait` (`opencode.json` update + local `memoria` preservation) and stdio `connect_account` `wait`."
      ],
      "ownedFiles": [
        "test/opencode-connect-auto-poll.e2e.test.mjs"
      ],
      "readOnlyContext": [
        "bin/memoreal-connect-helper.mjs",
        "src/wizard.mjs",
        "src/server.mjs",
        "install.sh",
        "skills/memoreal-connect/SKILL.md"
      ],
      "verifyCmd": "node --test ./test/opencode-connect-auto-poll.e2e.test.mjs"
    }
  ]
}
```

## Implementation Results

- **Status:** Complete
- **Branch:** `feat/opencode-connect-auto-poll`
- **Waves Executed:** Wave 0 (`WS-0`, `WS-1`), Wave 1 (`WS-2`)
- **Tests:** `438/438` passing across `73` suites (`node --test --test-concurrency=4 ./test/*.test.mjs`), including `53/53` in `test/wizard-unit.test.mjs`, `47/47` in `test/readme-and-install.test.mjs` + `test/connect-wizard.test.mjs`, and `2/2` in `test/opencode-connect-auto-poll.e2e.test.mjs`.
- **Summary of Deviations from Initial Design:** Critic security & backup hardening (`ses_dc37eaea3ffeFAmnvVo1nKajtM`): replaced `cmd /c start` with `rundll32` on Windows/WSL and attached `proc.on('error')` on browser spawn for headless Docker containers, added `isSafeVerificationUrl` / `sanitizeApiKey` / `sanitizeWorkspaceMetadata` / `deviceCode` validation, added `0600` `.bak` backups and malformed `opencode.json` preservation + `type: 'local'` `mcp.memoreal` preservation in standalone `memoreal-connect-helper.mjs`, added `pathToFileURL(c).href` dynamic import with early return on `tryCallConfigStore`, bounded `fetchJsonWithTimeout` + `slow_down` backoff + DRY `pollOnce`, and added dynamic `OPENCODE_SESSION_ID` detection to `SKILL.md` Bash fallback.
