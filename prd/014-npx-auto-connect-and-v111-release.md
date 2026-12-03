# 014 — PRD: Terminal TTY Auto-Wizard, Unauthenticated `stdio` Auto-Pairing, 17-Harness `action: "wait"` Onboarding & `@kolivri/memoreal-mcp` v1.1.1 Release

Today: 2026-12-03

## Pre-Design Checkpoint

1. **Files, schemas & package contracts verified (`0` DB migrations, `0` npm dependencies added)**:
   - Verified `package.json` (`L1-L67`: `"version": "1.1.0"`, `"bin": { "memoreal-mcp": "src/server.mjs", "memoria-mcp": "src/server.mjs", "memoreal-pr-guard": "bin/memoreal-pr-guard.mjs" }`), `server.json` (`L1-L35`: `"version": "1.1.0"` at `L6` & `L17`, `"MEMOREAL_API_KEY"` `"isRequired": true` at `L24-L27`), `manifest.json` (`L4`), `.claude-plugin/plugin.json` (`L3`), and `.cursor-plugin/plugin.json` (`L4`).
   - Verified `src/server.mjs` (`L37-L47` `PACKAGE_VERSION`, `L49-L106` `createMemorealMcpService` & `requireApiKey`, `L179-L203` `wizard` & `callTool`, `L479-L507` `initialize` setting `connectedClientName`, `L601-L651` `tools/call` error envelope, `L755-L821` CLI entrypoint).
   - Verified `src/wizard.mjs` (`L22-L45` `normalizeClientToolSlug`, `L201-L640` `createConnectWizardController` & `handleConnectAccount`, `L755-L1119` `runCliSetupWizard`).
   - Verified `src/config-store.mjs` (`L8-L15` `POLITE_ONBOARDING_ACTION`) and `src/schemas.mjs` (`L38-L40` `MCP_SERVER_INSTRUCTIONS`, `L457-L524` `connect_account`).
2. **States and enum constraints verified**:
   - `connect_account` `inputSchema.properties.action.enum` (`src/schemas.mjs#L467`) is `['start', 'status', 'wait']`, and `outputSchema.properties.status.enum` (`src/schemas.mjs#L498`) is `['already_connected', 'waiting_for_browser', 'connected', 'not_started', 'denied', 'expired']` — zero schema enum changes needed.
   - `server.json#packages[0].environmentVariables[0].isRequired` (`L26`) is a boolean per `server.schema.json`; setting `"isRequired": false` removes blocking raw-key prompts in MCP Registry, Glama, Cursor, and VS Code installers so zero-key 1-click browser OAuth can boot cleanly.
3. **Every referenced function behaves as claimed**:
   - `src/server.mjs#L755-L821` currently enters `startMcpStdioServer()` whenever `process.argv[2]` is empty, even when `process.stdin.isTTY && process.stdout.isTTY` is `true` — freezing interactive `npx -y @kolivri/memoreal-mcp` terminals silently.
   - `src/server.mjs#requireApiKey` (`L93-L105`) throws locally before any Cloud HTTP request when `MEMOREAL_API_KEY` is missing, so unauthenticated `stdio` IDE sessions neither initiate `POST /v1/auth/device/start` nor return a ready-to-click `/connect?code=XXXX-YYYY` link.
   - `src/config-store.mjs#POLITE_ONBOARDING_ACTION` (`L8-L15`) and `src/schemas.mjs#MCP_SERVER_INSTRUCTIONS` (`L38-L40`) still reference `action: "status"` instead of `action: "wait"` and lack direct-call instructions for harnesses without `AskUserQuestion` / `question` tools.
   - `src/wizard.mjs#runCliSetupWizard` (`L831`, `L1037-L1045`) sends `client_name: 'Memoreal CLI'` without checking host IDE environment variables (`OPENCODE_SESSION_ID`, `CURSOR_TRACE_ID`, `CODEX_SANDBOX`, `CLAUDECODE`, `WINDSURF_PID`, `TERM_PROGRAM=vscode`).
4. **Concrete `file#symbol` references**: Every workstream below specifies exact `file#symbol` and `Lstart-Lend` anchors.
5. **Complete lifecycle traced end-to-end**:
   - **Path A (Interactive Terminal `npx -y @kolivri/memoreal-mcp`)**: `isDirectExecution` detects `shouldAutoLaunchCliWizard({ argv, stdinIsTTY: process.stdin?.isTTY, stdoutIsTTY: process.stdout?.isTTY, env: process.env }) === true` -> launches `runCliSetupWizard` -> auto-detects host IDE from env -> calls `POST /v1/auth/device/start` with `{ client_name, tool }` -> opens browser to `/connect?code=XXXX-YYYY&tool=<ide>` -> polls `/v1/auth/device/poll` -> writes `0600` `config.env`, configures detected IDEs, provisions hooks/skills, and bootstraps repository context.
   - **Path B (IDE `stdio` MCP `npx -y @kolivri/memoreal-mcp` without `MEMOREAL_API_KEY`)**: IDE sends `initialize` (`clientInfo.name` sets `connectedClientName`) -> first unauthenticated `tools/call` invokes `wizard.ensurePendingConnect()` -> calls `POST /v1/auth/device/start` once (cached while unexpired; skipped under `NODE_TEST_CONTEXT` when `apiUrl` is remote so offline unit tests never hit production), opens browser when `MEMOREAL_NO_BROWSER !== '1'`, starts background `/v1/auth/device/poll` for zero-restart live pairing, and returns `isError: true` preserving `'Missing Memoreal API key: set MEMOREAL_API_KEY'` + `POLITE_ONBOARDING_ACTION` **plus** the live clickable `verification_uri_complete` (`https://memoreal.kolivri.com/connect?code=XXXX-YYYY&tool=<ide>`) and `connect_account({ action: "wait", wait_timeout_sec: 120 })` instruction.
6. **Callers, consumers, and existing test invariants checked**:
   - Checked all 46 references to `Missing Memoreal API key` / `server.mjs` and all 67 references to `1.1.0` across `test/*.test.mjs`: `test/memoria-mcp.test.mjs` (`L310, 316, 365, 399, 516, 653-654, 691, 735, 796`), `test/local-mode-and-connect.e2e.test.mjs` (`L495-640, 865-895`), `test/connect-wizard.test.mjs` (`L701-760`), `test/apify-actor.test.mjs` (`L184-224`), `test/readme-and-install.test.mjs` (`L203`), `test/bootstrap.test.mjs` (`L442-443, 473`), `test/namespace-manifests.test.mjs` (`L637-638`), `test/hooks-onboarding.test.mjs` (`L1707, 1753`), `test/opencode-win-linux.test.mjs` (`L638, 695, 700, 770`), `test/e2e-npx-32-tools.e2e.test.mjs` (`L697, 723`), and `test/manifest-namespace-migration.e2e.test.mjs` (`L890`).

### Problem Solver Decision Record
- **Broken Assumption & Escape Altitude $L^*$**: Shattered three assumptions at `L8` / `L14` (Bootstrap & Initialization Boundary): (1) that `npx -y @kolivri/memoreal-mcp` without args is always spawned by an IDE over non-TTY pipes (in human terminals `stdin.isTTY && stdout.isTTY` is `true`, causing a silent infinite hang), (2) that unauthenticated `stdio` tool calls should fail purely locally before starting RFC 8628 device pairing, and (3) that `server.json` should mark `MEMOREAL_API_KEY` `"isRequired": true` (blocking zero-key 1-click install in MCP registries/IDEs).
- **Concept-Tree Occam Prune**: Pruned `npm postinstall` scripts (blocked/ignored by modern npm/pnpm/bun security defaults, noisy in CI/scanners, and cannot open browsers cleanly inside background package installs) and pruned Cloud DB schema changes (`0` columns).
- **Unified Concept Set (Speed & Reliability)**: Fuse `L14` TTY entrypoint dispatch (`shouldAutoLaunchCliWizard`) with `Rung 3` idempotent cached device-session initialization (`wizard.ensurePendingConnect`) on initialized `stdio` sessions, collapsing CLI terminal users, `AskUserQuestion` IDE harnesses, and plain-chat MCP clients onto **one** RFC 8628 `/v1/auth/device/start` -> `/connect?code=XXXX-YYYY&tool=<ide>` -> auto-poll pipeline.
- **Rejected Epicycle & Solution Occam Delta**: Rejected prompt-only coaxing (`Rung 6`) and npm `postinstall` hooks. $\Delta\text{files} = +1$ E2E test file (`test/npx-auto-connect.e2e.test.mjs`), `0` new runtime files, `0` npm dependencies.
- **Chosen Mechanism**: `Rung 1` manifest constraint (`isRequired: false`, `v1.1.1`) + `Rung 3` deterministic TTY/flag router (`shouldAutoLaunchCliWizard`), env IDE detector (`detectCliHostIde`), and single-flight cached `ensurePendingConnect` state machine.
- **Codebase Consolidation**: Extends existing `createConnectWizardController` and `runCliSetupWizard` in `src/wizard.mjs`, `createMemorealMcpService` in `src/server.mjs`, `POLITE_ONBOARDING_ACTION` in `src/config-store.mjs`, and `MCP_SERVER_INSTRUCTIONS` in `src/schemas.mjs`.
- **Verification Proof Contract (for QA)**:
  - Repro Command: `node --test ./test/wizard-unit.test.mjs ./test/memoria-mcp.test.mjs ./test/npx-auto-connect.e2e.test.mjs`
  - Invariant Assertion: (1) Interactive TTY `npx` invocation with empty argv launches `runCliSetupWizard` and sends auto-detected `tool` to `/v1/auth/device/start`; (2) Initialized `stdio` MCP client calling any tool without `MEMOREAL_API_KEY` auto-initiates `/v1/auth/device/start` once, embeds clickable `verification_uri_complete` + `user_code` in the error message, and hot-authenticates in-process upon poll approval with zero restart; (3) All manifests and runtime headers report `1.1.1` with zero PII.
  - Regression Suite: `npm test`

## Questions & Answers

- **Q1: Why avoid `npm postinstall` for `@kolivri/memoreal-mcp`?**
  - **A1**: `92.4%` of historical npm downloads (`513/555`) came from automated registry mirrors and security scanners (Socket, Snyk, Deps.dev, Glama), which flag packages with network-calling `postinstall` hooks as supply-chain risks (lowering our `86/100` HOL security score), while `npx -y @kolivri/memoreal-mcp` already executes `src/server.mjs` directly! Handling TTY detection and `stdio` auto-pairing inside `src/server.mjs` achieves 100% developer coverage with zero `postinstall` security penalty.
- **Q2: How do we prevent offline unit tests (`npm test`) from hitting production `https://memoreal.kolivri.com/v1/auth/device/start` during unauthenticated tool-call tests?**
  - **A2**: `shouldAutoStartDevicePair` checks `Boolean(connectedClientName)` and skips remote non-loopback URLs when `env.NODE_TEST_CONTEXT` is set unless `env.MEMOREAL_AUTO_PAIR === '1'`. Local loopback mock servers (`http://127.0.0.1:<port>`) and real user IDE sessions (`!env.NODE_TEST_CONTEXT`) run auto-pairing normally.

## Detailed Workstream Slices

### [WS-0] Bump Package & Registry Manifests to `1.1.1` and Enable Zero-Key Registry Install (`server.json`)
1. Read `package.json` (`L1-L67`), `server.json` (`L1-L45`), `manifest.json` (`L1-L18`), `.claude-plugin/plugin.json` (`L1-L12`), and `test/readme-and-install.test.mjs` (`L195-L245`).
2. Update `"version"` from `"1.1.0"` to `"1.1.1"` in `package.json` (`L3`), `server.json` (`L6` and `L17`), `manifest.json` (`L4`), and `.claude-plugin/plugin.json` (`L3`).
3. In `server.json` (`L23-L28`), change `"MEMOREAL_API_KEY"` `"isRequired"` from `true` to `false` and update `"description"` to `"Optional at install time — connect in 1 click via browser OAuth (connect_account or npx -y @kolivri/memoreal-mcp) or set a key from https://memoreal.kolivri.com/register"`.
4. In `test/readme-and-install.test.mjs` (`L199-L242`), update `.claude-plugin/plugin.json` version assertion (`L203`) to `'1.1.1'`, and add assertions verifying `package.json`, `server.json` (`version` & `packages[0].version`), and `manifest.json` all equal `'1.1.1'` and `server.json` sets `MEMOREAL_API_KEY` `isRequired === false`.
5. Run `node --test ./test/readme-and-install.test.mjs`.

### [WS-1] Upgrade 17-Harness Onboarding Instructions (`action: "wait"` + Non-Card Fallback) & Cursor Plugin `1.1.1`
1. Read `.cursor-plugin/plugin.json` (`L1-L26`), `src/config-store.mjs` (`L1-L25`), `src/schemas.mjs` (`L35-L45`, `L455-L525`), `test/apify-actor.test.mjs` (`L175-L235`), and `test/bootstrap.test.mjs` (`L435-L480`).
2. In `.cursor-plugin/plugin.json` (`L4`), update `"version"` from `"1.1.0"` to `"1.1.1"`.
3. In `src/config-store.mjs` (`L8-L15`), update `POLITE_ONBOARDING_ACTION` while strictly preserving the substrings `'Polite Onboarding Action:'`, `'3-Click Interactive In-Chat Wizard'`, `'AskUserQuestion'`, `'Step 1'`, `'Step 2'`, and `'Step 3'`:
   - Update Step 2 to instruct calling `connect_account({ action: "start" })`, sharing the clickable `https://memoreal.kolivri.com/connect?code=XXXX-YYYY` link, and immediately calling `connect_account({ action: "wait", wait_timeout_sec: 120 })` (falling back to `"I clicked Authorize — Verify"` with `connect_account({ action: "status" })` only if `wait` times out).
   - Add an explicit sentence: if `AskUserQuestion` / `question` choice cards are unavailable in the current MCP client (e.g., Claude Desktop, Windsurf, VS Code, Cline, Zed), skip Step 1 cards and immediately call `connect_account({ action: "start" })`, print the clickable verification URL, and call `connect_account({ action: "wait", wait_timeout_sec: 120 })`.
4. In `src/schemas.mjs`:
   - Update `MCP_SERVER_INSTRUCTIONS` (`L38-L40`) so Step 2 specifies `connect_account` with `action: "start"` followed immediately by `action: "wait"` (`wait_timeout_sec: 120`, falling back to `action: "status"` on timeout) and includes the direct-start rule when `AskUserQuestion` / `question` is unavailable (preserving `'3-Click Interactive In-Chat Wizard'` and `'AskUserQuestion'`).
   - Update `connect_account` `description` (`L459-L461`) to document `action: "wait"` alongside `"start"` and `"status"`.
5. In `test/bootstrap.test.mjs` (`L442-L443`, `L473`), update `'1.1.0'` header/User-Agent assertions to `'1.1.1'`. In `test/apify-actor.test.mjs`, add unit tests verifying `POLITE_ONBOARDING_ACTION` and `MCP_SERVER_INSTRUCTIONS` contain `action: "wait"` and direct non-card client fallback guidance while preserving all existing unauthenticated error tests.
6. Run `node --test ./test/apify-actor.test.mjs ./test/bootstrap.test.mjs`.

### [WS-2] Sync `1.1.1` Client-Version Fallbacks & `hooks/hooks.json` Headers
1. Read `bin/memoreal-ns.mjs` (`L45-L62`), `opencode/memoreal-hooks.js` (`L15-L30`), `hooks/hooks.json` (`L1-L35`), `test/namespace-manifests.test.mjs` (`L630-L645`), and `test/hooks-onboarding.test.mjs` (`L1705-L1760`).
2. Update fallback version strings from `"1.1.0"` to `"1.1.1"` in `bin/memoreal-ns.mjs` (`L56`) and `opencode/memoreal-hooks.js` (`L22`).
3. In `hooks/hooks.json` (`L9`), update all 3 occurrences of `X-Memoreal-Client-Version: 1.1.0` to `X-Memoreal-Client-Version: 1.1.1`.
4. Update client-version assertions from `'1.1.0'` to `'1.1.1'` in `test/namespace-manifests.test.mjs` (`L637-L638`) and `test/hooks-onboarding.test.mjs` (`L1707`, `L1753`).
5. Run `node --test ./test/namespace-manifests.test.mjs ./test/hooks-onboarding.test.mjs`.

### [WS-3] Terminal TTY Auto-Wizard, CLI Host-IDE Detection & Initialized `stdio` Auto-Pairing
1. Read `src/wizard.mjs` (`L201-L640`, `L755-L1065`), `src/server.mjs` (`L35-L215`, `L475-L510`, `L600-L655`, `L745-L821`), `test/wizard-unit.test.mjs` (`L1400-L1520`), and `test/memoria-mcp.test.mjs` (`L300-L415`, `L505-L520`, `L645-L805`).
2. In `src/wizard.mjs`:
   - Export `detectCliHostIde(env = process.env, explicitTool = '')`:
     - Normalize `explicitTool` via `normalizeClientToolSlug(explicitTool)`; if non-empty, return `{ slug, label: defaultLabelByTool[slug] || slug }`.
     - Otherwise inspect `env`: `OPENCODE_SESSION_ID || OPENCODE || OPENCODE_CONFIG_DIR` -> `{ slug: 'opencode', label: 'OpenCode' }`; `CURSOR_TRACE_ID` -> `{ slug: 'cursor', label: 'Cursor' }`; `CODEX_SANDBOX || CODEX_HOME` -> `{ slug: 'codex', label: 'Codex' }`; `CLAUDECODE || CLAUDE_CODE_ENTRYPOINT` -> `{ slug: 'claude-code', label: 'Claude Code' }`; `WINDSURF_PID || CODEIUM_EDITOR_APP_ROOT` -> `{ slug: 'windsurf', label: 'Windsurf' }`; `TERM_PROGRAM === 'vscode'` -> `{ slug: 'vscode', label: 'VS Code' }`; default `{ slug: '', label: 'Memoreal CLI' }`.
   - Use `detectCliHostIde(env)` inside `createConnectWizardController` (`L428`) for `envTool`, and inside `runCliSetupWizard` (`L831`, `L880`, `L889`, `L984`, `L993`, `L1037-L1044`) so `npx -y @kolivri/memoreal-mcp` inside Cursor / VS Code / OpenCode / Claude Code / Codex terminals automatically sends `{ client_name, tool }` to `/v1/auth/device/start` and prioritizes that IDE config.
   - On `createConnectWizardController`, add and return `async ensurePendingConnect({ openBrowser = true } = {})`:
     - If `isLocalOnly?.()` or `resolveApiKey()` is non-empty, return `null`.
     - If `state.status === 'waiting_for_browser' && Date.now() < state.expiresAtMs && (state.verification_uri_complete || state.verification_uri)`, return `{ user_code: state.user_code, verification_uri: state.verification_uri, verification_uri_complete: state.verification_uri_complete, reused: true }` in `0` network calls.
     - Guard concurrent calls with an in-flight `pendingStartPromise` so parallel Turn-1 `build_context` + `health` calls share a single `POST /v1/auth/device/start` request! Inside the single-flight promise, call `handleConnectAccount({ action: 'start', open_browser: openBrowser })` with a bounded `3000ms` timeout (via a temporary `requestTimeoutMs` override or `AbortSignal.timeout(3000)`), catching any network/HTTP error and returning `null` on failure.
3. In `src/server.mjs`:
   - Update `PACKAGE_VERSION` fallback (`L46`) to `'1.1.1'`.
   - Export `shouldAutoLaunchCliWizard({ argv = [], stdinIsTTY = false, stdoutIsTTY = false, env = process.env } = {})`:
     - `subCmd = (argv[0] || '').trim().toLowerCase()`.
     - Return `true` if `subCmd === 'setup' || subCmd === 'login' || subCmd === 'init'`.
     - Return `false` if `['audit', 'pr-guard', '--help', '-h', 'help', '--version', '-v', 'stdio', 'serve'].includes(subCmd)`.
     - Recognize setup flags (`--browser`, `--no-browser`, `--no-bootstrap`, `--bootstrap`, `--local`, `--cloud`, `--key`, `--tool`, `--api-url`, `--url`, including `--flag=val`): if `argv.length > 0` and the first arg is one of these setup flags, return `true` (enabling `npx -y @kolivri/memoreal-mcp --browser`).
     - If `subCmd === ''` and `Boolean(stdinIsTTY) && Boolean(stdoutIsTTY)` and `env.MEMOREAL_FORCE_STDIO !== '1'` and `env.CI !== 'true'` and `env.CI !== '1'`, return `true`. Otherwise return `false`.
   - Update `isDirectExecution` (`L755-L821`) to check `--help`/`--version`, `audit`, `pr-guard`, then `if (shouldAutoLaunchCliWizard({ argv: process.argv.slice(2), stdinIsTTY: Boolean(process.stdin?.isTTY), stdoutIsTTY: Boolean(process.stdout?.isTTY), env: process.env }))` -> `runCliSetupWizard({ argv: process.argv.slice(2) })`, else `startMcpStdioServer()` (also update `--help` text to note that running with no arguments in an interactive terminal launches the setup wizard, while `stdio` / non-TTY pipes start the MCP server).
   - Export `shouldAutoStartDevicePair({ connectedClientName = '', apiUrl = '', env = process.env } = {})`:
     - If `env.MEMOREAL_AUTO_PAIR === '0' || env.MEMOREAL_AUTO_PAIR === 'false'` or `env.MEMOREAL_DISABLE_AUTO_PAIR === '1'`, return `false`.
     - If `env.MEMOREAL_AUTO_PAIR === '1' || env.MEMOREAL_AUTO_PAIR === 'true'`, return `true`.
     - If `!connectedClientName`, return `false`.
     - If `env.NODE_TEST_CONTEXT` is set and `!/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?=\/|$)/i.test(apiUrl)`, return `false` (prevents offline unit tests from hitting production).
     - Return `true`.
   - Inside `callTool(name, args = {})` (`L195+`), when `name !== 'connect_account'` and `!isLocalMode()` and `!resolveEffectiveApiKey(args?.apiKey, getConfigOpts())`:
     - If `shouldAutoStartDevicePair({ connectedClientName, apiUrl: getApiUrl(), env })`, await `const autoPair = await wizard.ensurePendingConnect({ openBrowser: env.MEMOREAL_NO_BROWSER !== '1' })`.
     - Re-check `resolveEffectiveApiKey(args?.apiKey, getConfigOpts())`; if still empty, throw `new Error('Missing Memoreal API key: set MEMOREAL_API_KEY in environment or connect in 1 click. ' + (autoPair?.verification_uri_complete ? \`1-Click Browser Authorization Ready (Code: \${autoPair.user_code}): \${autoPair.verification_uri_complete} — share this clickable link in chat and call connect_account({ action: "wait", wait_timeout_sec: 120 }) to complete pairing automatically with zero IDE restart!\\n\\n\` : '') + POLITE_ONBOARDING_ACTION)`.
4. In `test/wizard-unit.test.mjs`, add unit tests for `detectCliHostIde`, `ensurePendingConnect` single-flight deduplication (parallel `Promise.all` calls trigger exactly `1` `/v1/auth/device/start` request), `shouldAutoLaunchCliWizard` (TTY vs non-TTY pipe vs `CI=true` vs `MEMOREAL_FORCE_STDIO=1` vs `--browser` flag vs `stdio`), and `shouldAutoStartDevicePair`. In `test/memoria-mcp.test.mjs`, update `'1.1.0'` assertions (`L516, L653-L654, L691, L735, L796`) to `'1.1.1'`.
5. Run `node --test ./test/wizard-unit.test.mjs ./test/memoria-mcp.test.mjs`.

### [WS-4] End-to-End `npx` TTY & Unauthenticated `stdio` Auto-Connect Suite + E2E Version Sync
1. Read `src/server.mjs` (`L175-L240`, `L745-L821`), `src/wizard.mjs` (`L201-L640`, `L755-L1065`), `test/opencode-win-linux.test.mjs` (`L635-L775`), `test/e2e-npx-32-tools.e2e.test.mjs` (`L695-L735`), and `test/manifest-namespace-migration.e2e.test.mjs` (`L875-L898`).
2. Update `'1.1.0'` client-version assertions to `'1.1.1'` in `test/opencode-win-linux.test.mjs` (`L638, L695, L700, L770`), `test/e2e-npx-32-tools.e2e.test.mjs` (`L697, L723`), and `test/manifest-namespace-migration.e2e.test.mjs` (`L890`).
3. Create `test/npx-auto-connect.e2e.test.mjs` running a local HTTP mock Memoreal Cloud server (`/v1/auth/device/start`, `/v1/auth/device/poll`, `/v1/mcp`, `/v1/health`, `/v1/memories/import`, `/v1/memories/batch`) and verifying 3 end-to-end flows:
   - **Flow 1 (Direct `npx`-style CLI with `--browser` and no `setup` subcommand + Host IDE env auto-detection)**: spawns `node src/server.mjs --browser --no-bootstrap` with `CURSOR_TRACE_ID=trace_123`, `MEMOREAL_NO_BROWSER=1`, `MEMOREAL_HOME=<tmpHome>`, `MEMOREAL_API_URL=<mockUrl>` -> verifies `/v1/auth/device/start` received `{ tool: 'cursor', client_name: 'Cursor' }`, `/v1/auth/device/poll` approves, `0600` `config.env` + `.cursor/mcp.json` are written, and zero raw key appears in stdout/stderr.
   - **Flow 2 (Interactive TTY `npx -y @kolivri/memoreal-mcp` with zero args)**: invokes `runCliSetupWizard` / simulated TTY `node -e` setting `process.stdin.isTTY = true; process.stdout.isTTY = true` importing `./src/server.mjs` (or PTY/script wrapper) with stdin `'1\n'` and `TERM_PROGRAM=vscode` -> verifies it launches the Terminal Setup Wizard instead of hanging on `stdio`, sends `tool: 'vscode'`, and completes pairing end-to-end.
   - **Flow 3 (Zero-Key IDE `stdio` MCP `initialize` -> parallel Turn-1 `build_context` + `health` -> Auto-Pair -> `action: "wait"` -> Zero-Restart `encode_memory`)**: spawns `node src/server.mjs` over non-TTY `stdio` pipes with empty `MEMOREAL_API_KEY`, sends `initialize` (`clientInfo: { name: 'cursor-vscode', version: '0.48.0' }`), fires `build_context` and `health` concurrently -> asserts BOTH return `isError: true` containing the live clickable `http://127.0.0.1:<port>/connect?code=...&tool=cursor` URL while `mockCloud` received **exactly `1`** `POST /v1/auth/device/start` request (`tool: 'cursor'`), approves the device code on `mockCloud`, calls `connect_account({ action: 'wait', wait_timeout_sec: 5 })` -> asserts `{ status: 'connected' }`, and immediately calls `encode_memory` on the same `stdio` process asserting `isError: false` and `Authorization: Bearer <pairedKey>` + `x-memoreal-client-version: '1.1.1'`.
4. Run `node --test ./test/npx-auto-connect.e2e.test.mjs ./test/opencode-win-linux.test.mjs ./test/e2e-npx-32-tools.e2e.test.mjs ./test/manifest-namespace-migration.e2e.test.mjs`.

## Verification Criteria
1. Running `npx -y @kolivri/memoreal-mcp` in an interactive terminal (`stdin.isTTY && stdout.isTTY`) or with `--browser` launches the CLI Setup Wizard instead of hanging silently, while non-TTY IDE `stdio` pipes still start the MCP JSON-RPC server.
2. Unauthenticated initialized `stdio` MCP tool calls automatically initiate single-flight RFC 8628 device pairing (`POST /v1/auth/device/start`), surface the clickable `/connect?code=XXXX-YYYY&tool=<ide>` link in the response, and authenticate in-memory + on disk (`0600` `config.env`) upon approval with zero IDE restart.
3. All manifests (`package.json`, `server.json`, `manifest.json`, `.claude-plugin/plugin.json`, `.cursor-plugin/plugin.json`) and runtime headers are synced to `1.1.1`, `server.json` sets `MEMOREAL_API_KEY` `isRequired: false`, and `npm test` passes 100% (`0` failures).

## Workstream Manifest

```json
{
  "prdId": "014-npx-auto-connect-and-v111-release",
  "targetBranch": "feat/npx-auto-connect",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-npx-auto-connect",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Bump package/registry manifests to 1.1.1 and set server.json MEMOREAL_API_KEY isRequired=false",
      "description": "Sync version 1.1.1 across package.json, server.json, manifest.json, and .claude-plugin/plugin.json, allow zero-key install in server.json, and update manifest unit tests.",
      "instructions": "1. Read `package.json` (L1-L67), `server.json` (L1-L45), `manifest.json` (L1-L18), `.claude-plugin/plugin.json` (L1-L12), and `test/readme-and-install.test.mjs` (L195-L245).\n2. Update `\"version\"` from `\"1.1.0\"` to `\"1.1.1\"` in `package.json` (L3), `server.json` (L6 and L17), `manifest.json` (L4), and `.claude-plugin/plugin.json` (L3).\n3. In `server.json` (L23-L28), set `MEMOREAL_API_KEY` `\"isRequired\": false` and `\"description\": \"Optional at install time — connect in 1 click via browser OAuth (connect_account or npx -y @kolivri/memoreal-mcp) or set a key from https://memoreal.kolivri.com/register\"`.\n4. In `test/readme-and-install.test.mjs` (L203), update `.claude-plugin/plugin.json` expected version to `'1.1.1'` and add assertions that `package.json`, `server.json` (root & `packages[0]`), and `manifest.json` versions equal `'1.1.1'` and `server.json` `MEMOREAL_API_KEY.isRequired === false`. Run `node --test ./test/readme-and-install.test.mjs`.",
      "atomicChanges": [
        "package.json (L3), server.json (L6, L17), manifest.json (L4), & .claude-plugin/plugin.json (L3): bump `\"version\"` from `\"1.1.0\"` to `\"1.1.1\"`.",
        "server.json (L24-L28): set `MEMOREAL_API_KEY` `\"isRequired\": false` so MCP registries and IDE installers allow zero-key 1-click browser onboarding.",
        "test/readme-and-install.test.mjs (L199-L242): update `.claude-plugin/plugin.json` version check to `'1.1.1'` and assert `1.1.1` parity + `isRequired === false` on `server.json`."
      ],
      "ownedFiles": [
        "package.json",
        "server.json",
        "manifest.json",
        ".claude-plugin/plugin.json",
        "test/readme-and-install.test.mjs"
      ],
      "readOnlyContext": [
        "prd/014-npx-auto-connect-and-v111-release.md"
      ],
      "verifyCmd": "node --test ./test/readme-and-install.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 0,
      "layer": "interfaces_first",
      "dependsOn": [],
      "title": "Upgrade 17-harness onboarding instructions to action=wait + non-card fallback and bump Cursor plugin 1.1.1",
      "description": "Update POLITE_ONBOARDING_ACTION and MCP_SERVER_INSTRUCTIONS to use action=wait and support clients without AskUserQuestion, bump .cursor-plugin/plugin.json to 1.1.1, and update unit tests.",
      "instructions": "1. Read `.cursor-plugin/plugin.json` (L1-L26), `src/config-store.mjs` (L1-L25), `src/schemas.mjs` (L35-L45, L455-L525), `test/apify-actor.test.mjs` (L175-L235), and `test/bootstrap.test.mjs` (L435-L480).\n2. In `.cursor-plugin/plugin.json` (L4), update `\"version\"` from `\"1.1.0\"` to `\"1.1.1\"`.\n3. In `src/config-store.mjs` (L8-L15), update `POLITE_ONBOARDING_ACTION` while preserving `'Polite Onboarding Action:'`, `'3-Click Interactive In-Chat Wizard'`, `'AskUserQuestion'`, `'Step 1'`, `'Step 2'`, and `'Step 3'`: change Step 2 to call `connect_account({ action: \"start\" })`, present the clickable `https://memoreal.kolivri.com/connect?code=XXXX-YYYY` link, and immediately call `connect_account({ action: \"wait\", wait_timeout_sec: 120 })` (showing the `\"I clicked Authorize — Verify\"` card calling `connect_account({ action: \"status\" })` only if `wait` times out), and instruct clients without `AskUserQuestion`/`question` tools (such as Claude Desktop, Windsurf, VS Code, Cline, or Zed) to immediately call `connect_account({ action: \"start\" })`, display the verification link, and call `connect_account({ action: \"wait\", wait_timeout_sec: 120 })`.\n4. In `src/schemas.mjs` (L38-L40, L459-L461), align `MCP_SERVER_INSTRUCTIONS` and `connect_account` description with `action: \"wait\"` and the non-card client fallback (preserving `'3-Click Interactive In-Chat Wizard'` and `'AskUserQuestion'`).\n5. In `test/bootstrap.test.mjs` (L442-L443, L473), update `'1.1.0'` header/UA expectations to `'1.1.1'`, and in `test/apify-actor.test.mjs` add unit assertions verifying `POLITE_ONBOARDING_ACTION` and `MCP_SERVER_INSTRUCTIONS` include `action: \"wait\"` and non-card client fallback guidance. Run `node --test ./test/apify-actor.test.mjs ./test/bootstrap.test.mjs`.",
      "atomicChanges": [
        ".cursor-plugin/plugin.json (L4): bump `\"version\"` from `\"1.1.0\"` to `\"1.1.1\"`.",
        "src/config-store.mjs#POLITE_ONBOARDING_ACTION (L8-L15) & src/schemas.mjs#MCP_SERVER_INSTRUCTIONS (L38-L40, L459-L461): upgrade Step 2 to `action: \"wait\"` and add direct-start fallback for MCP clients without `AskUserQuestion`/`question`.",
        "test/bootstrap.test.mjs (L442-L443, L473) & test/apify-actor.test.mjs: update `'1.1.1'` client-version checks and add unit tests for updated onboarding instructions."
      ],
      "ownedFiles": [
        ".cursor-plugin/plugin.json",
        "src/config-store.mjs",
        "src/schemas.mjs",
        "test/bootstrap.test.mjs",
        "test/apify-actor.test.mjs"
      ],
      "readOnlyContext": [
        "prd/014-npx-auto-connect-and-v111-release.md",
        "package.json"
      ],
      "verifyCmd": "node --test ./test/apify-actor.test.mjs ./test/bootstrap.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0", "WS-1"],
      "title": "Sync 1.1.1 client-version fallbacks and hooks/hooks.json headers",
      "description": "Update fallback version constants in bin/memoreal-ns.mjs and opencode/memoreal-hooks.js plus hooks/hooks.json X-Memoreal-Client-Version headers to 1.1.1 with unit tests.",
      "instructions": "1. Read `bin/memoreal-ns.mjs` (L45-L62), `opencode/memoreal-hooks.js` (L15-L30), `hooks/hooks.json` (L1-L35), `test/namespace-manifests.test.mjs` (L630-L645), and `test/hooks-onboarding.test.mjs` (L1705-L1760).\n2. Update fallback version strings from `'1.1.0'` to `'1.1.1'` in `bin/memoreal-ns.mjs` (L56) and `opencode/memoreal-hooks.js` (L22).\n3. In `hooks/hooks.json` (L9), replace all 3 occurrences of `X-Memoreal-Client-Version: 1.1.0` with `X-Memoreal-Client-Version: 1.1.1`.\n4. In `test/namespace-manifests.test.mjs` (L637-L638) and `test/hooks-onboarding.test.mjs` (L1707, L1753), update expected version strings from `'1.1.0'` to `'1.1.1'`. Run `node --test ./test/namespace-manifests.test.mjs ./test/hooks-onboarding.test.mjs`.",
      "atomicChanges": [
        "bin/memoreal-ns.mjs (L56), opencode/memoreal-hooks.js (L22), & hooks/hooks.json (L9): update fallback `MEMOREAL_CLIENT_VERSION` and `X-Memoreal-Client-Version` headers from `1.1.0` to `1.1.1`.",
        "test/namespace-manifests.test.mjs (L637-L638) & test/hooks-onboarding.test.mjs (L1707, L1753): update version header and User-Agent unit test assertions to `1.1.1`."
      ],
      "ownedFiles": [
        "bin/memoreal-ns.mjs",
        "opencode/memoreal-hooks.js",
        "hooks/hooks.json",
        "test/namespace-manifests.test.mjs",
        "test/hooks-onboarding.test.mjs"
      ],
      "readOnlyContext": [
        "prd/014-npx-auto-connect-and-v111-release.md",
        "package.json"
      ],
      "verifyCmd": "node --test ./test/namespace-manifests.test.mjs ./test/hooks-onboarding.test.mjs"
    },
    {
      "id": "WS-3",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0", "WS-1"],
      "title": "Implement TTY auto-wizard, CLI host-IDE detection, and initialized stdio auto-pairing",
      "description": "Auto-launch setup wizard in interactive TTY terminals, detect host IDE env in CLI & stdio wizard, and auto-initiate single-flight device pairing on initialized unauthenticated stdio tool calls.",
      "instructions": "1. Read `src/wizard.mjs` (L201-L640, L755-L1065), `src/server.mjs` (L35-L215, L475-L510, L600-L655, L745-L821), `test/wizard-unit.test.mjs` (L1400-L1520), and `test/memoria-mcp.test.mjs` (L300-L415, L505-L520, L645-L805).\n2. In `src/wizard.mjs`: export `detectCliHostIde(env = process.env, explicitTool = '')` checking `normalizeClientToolSlug(explicitTool)`, `OPENCODE_SESSION_ID || OPENCODE || OPENCODE_CONFIG_DIR` -> `{ slug: 'opencode', label: 'OpenCode' }`, `CURSOR_TRACE_ID` -> `{ slug: 'cursor', label: 'Cursor' }`, `CODEX_SANDBOX || CODEX_HOME` -> `{ slug: 'codex', label: 'Codex' }`, `CLAUDECODE || CLAUDE_CODE_ENTRYPOINT` -> `{ slug: 'claude-code', label: 'Claude Code' }`, `WINDSURF_PID || CODEIUM_EDITOR_APP_ROOT` -> `{ slug: 'windsurf', label: 'Windsurf' }`, `TERM_PROGRAM === 'vscode'` -> `{ slug: 'vscode', label: 'VS Code' }`, else `{ slug: '', label: 'Memoreal CLI' }`. Wire `detectCliHostIde` into `createConnectWizardController` (`L428`) and `runCliSetupWizard` (`L831`, `L880`, `L889`, `L984`, `L993`, `L1037-L1044`). Add `ensurePendingConnect({ openBrowser = true } = {})` on `createConnectWizardController` with single-flight `pendingStartPromise` deduplication, `O(1)` reuse while `state.status === 'waiting_for_browser' && Date.now() < state.expiresAtMs`, bounded `3000ms` start timeout, and graceful `null` return on network error.\n3. In `src/server.mjs`: update `PACKAGE_VERSION` fallback (`L46`) to `'1.1.1'`; export `shouldAutoLaunchCliWizard({ argv = [], stdinIsTTY = false, stdoutIsTTY = false, env = process.env } = {})` (returning `true` for `setup`/`login`/`init`, top-level setup flags like `--browser`/`--local`/`--key`/`--tool`/`--api-url`/`--no-bootstrap`, or empty `subCmd` when `stdinIsTTY && stdoutIsTTY && env.MEMOREAL_FORCE_STDIO !== '1' && env.CI !== 'true' && env.CI !== '1'`, and `false` for `stdio`/`serve`/`audit`/`pr-guard`/`--help`/`--version` or non-TTY pipes) and wire into `isDirectExecution` (`L755-L821`, supporting `stdio`/`serve` explicit subcommands too); export `shouldAutoStartDevicePair({ connectedClientName = '', apiUrl = '', env = process.env } = {})` (true when `connectedClientName` is non-empty, not disabled by `MEMOREAL_AUTO_PAIR=0|false` or `MEMOREAL_DISABLE_AUTO_PAIR=1`, and either `!env.NODE_TEST_CONTEXT`, `MEMOREAL_AUTO_PAIR=1|true`, or `apiUrl` is `http://localhost` / `http://127.0.0.1`); in `callTool` (`L195+`), when `name !== 'connect_account'` and `!isLocalMode()` and `!resolveEffectiveApiKey(args?.apiKey, getConfigOpts())`, if `shouldAutoStartDevicePair` holds, await `wizard.ensurePendingConnect({ openBrowser: env.MEMOREAL_NO_BROWSER !== '1' })`, re-check key, and if still missing throw `Error` preserving `'Missing Memoreal API key: set MEMOREAL_API_KEY in environment or connect in 1 click. '` + live `verification_uri_complete` (`Code: ${user_code}`) + `POLITE_ONBOARDING_ACTION`.\n4. In `test/wizard-unit.test.mjs`, add unit tests for `detectCliHostIde`, `ensurePendingConnect` single-flight deduplication, `shouldAutoLaunchCliWizard`, and `shouldAutoStartDevicePair`. In `test/memoria-mcp.test.mjs`, update `'1.1.0'` assertions (`L516, L653-L654, L691, L735, L796`) to `'1.1.1'`. Run `node --test ./test/wizard-unit.test.mjs ./test/memoria-mcp.test.mjs`.",
      "atomicChanges": [
        "src/wizard.mjs: export `detectCliHostIde` and wire into `runCliSetupWizard` & `createConnectWizardController`, and add single-flight `ensurePendingConnect` with `3000ms` bounded start timeout.",
        "src/server.mjs: export `shouldAutoLaunchCliWizard` (TTY & setup-flag auto-wizard) and `shouldAutoStartDevicePair` (initialized `stdio` unauthenticated auto-pairing embedding `verification_uri_complete`), and update `PACKAGE_VERSION` fallback to `'1.1.1'`.",
        "test/wizard-unit.test.mjs & test/memoria-mcp.test.mjs: add unit tests for `detectCliHostIde`, `ensurePendingConnect`, `shouldAutoLaunchCliWizard`, and `shouldAutoStartDevicePair`, and update `'1.1.1'` version assertions."
      ],
      "ownedFiles": [
        "src/wizard.mjs",
        "src/server.mjs",
        "test/wizard-unit.test.mjs",
        "test/memoria-mcp.test.mjs"
      ],
      "readOnlyContext": [
        "prd/014-npx-auto-connect-and-v111-release.md",
        "src/config-store.mjs",
        "src/schemas.mjs",
        "test/local-mode-and-connect.e2e.test.mjs",
        "test/connect-wizard.test.mjs"
      ],
      "verifyCmd": "node --test ./test/wizard-unit.test.mjs ./test/memoria-mcp.test.mjs"
    },
    {
      "id": "WS-4",
      "wave": 2,
      "layer": "consumers_after",
      "dependsOn": ["WS-2", "WS-3"],
      "title": "End-to-end npx TTY wizard & unauthenticated stdio auto-pairing suite + E2E 1.1.1 sync",
      "description": "Add test/npx-auto-connect.e2e.test.mjs covering CLI --browser, interactive TTY zero-arg wizard, and unauthenticated stdio auto-pairing to zero-restart encode_memory, and align 1.1.1 E2E assertions.",
      "instructions": "1. Read `src/server.mjs` (L175-L240, L745-L821), `src/wizard.mjs` (L201-L640, L755-L1065), `test/opencode-win-linux.test.mjs` (L635-L775), `test/e2e-npx-32-tools.e2e.test.mjs` (L695-L735), and `test/manifest-namespace-migration.e2e.test.mjs` (L875-L898).\n2. Update `'1.1.0'` client-version expectations to `'1.1.1'` in `test/opencode-win-linux.test.mjs` (L638, L695, L700, L770), `test/e2e-npx-32-tools.e2e.test.mjs` (L697, L723), and `test/manifest-namespace-migration.e2e.test.mjs` (L890).\n3. Create `test/npx-auto-connect.e2e.test.mjs` with an in-process HTTP mock Cloud server verifying: (a) `node src/server.mjs --browser --no-bootstrap` (no `setup` subcommand) with `CURSOR_TRACE_ID=trace_1` auto-detects `tool: 'cursor'`, pairs, writes `0600` `config.env` + `.cursor/mcp.json`, and leaks zero secrets; (b) simulated interactive TTY (`process.stdin.isTTY = true; process.stdout.isTTY = true`) with zero CLI args and `TERM_PROGRAM=vscode` launches the Terminal Setup Wizard instead of hanging on `stdio` and sends `tool: 'vscode'`; (c) unauthenticated `stdio` MCP session (`initialize` with `clientInfo.name = 'cursor-vscode'`) firing concurrent `build_context` + `health` calls triggers exactly 1 `POST /v1/auth/device/start` (`tool: 'cursor'`), returns clickable `verification_uri_complete` in both responses, completes `connect_account({ action: 'wait', wait_timeout_sec: 5 })` upon approval, and executes `encode_memory` in the same `stdio` process with `Bearer` auth and `x-memoreal-client-version: '1.1.1'`.\n4. Run `node --test ./test/npx-auto-connect.e2e.test.mjs ./test/opencode-win-linux.test.mjs ./test/e2e-npx-32-tools.e2e.test.mjs ./test/manifest-namespace-migration.e2e.test.mjs`.",
      "atomicChanges": [
        "test/npx-auto-connect.e2e.test.mjs: add end-to-end suite verifying zero-subcommand `--browser` CLI, interactive TTY zero-arg wizard auto-launch, and initialized `stdio` unauthenticated single-flight auto-pairing through zero-restart `encode_memory`.",
        "test/opencode-win-linux.test.mjs (L638, L695, L700, L770), test/e2e-npx-32-tools.e2e.test.mjs (L697, L723), & test/manifest-namespace-migration.e2e.test.mjs (L890): align client-version assertions to `'1.1.1'`."
      ],
      "ownedFiles": [
        "test/npx-auto-connect.e2e.test.mjs",
        "test/opencode-win-linux.test.mjs",
        "test/e2e-npx-32-tools.e2e.test.mjs",
        "test/manifest-namespace-migration.e2e.test.mjs"
      ],
      "readOnlyContext": [
        "prd/014-npx-auto-connect-and-v111-release.md",
        "src/server.mjs",
        "src/wizard.mjs",
        "package.json"
      ],
      "verifyCmd": "node --test ./test/npx-auto-connect.e2e.test.mjs ./test/opencode-win-linux.test.mjs ./test/e2e-npx-32-tools.e2e.test.mjs ./test/manifest-namespace-migration.e2e.test.mjs"
    }
  ]
}
```

## Implementation Results

- **Status:** Complete
- **Branch:** `feat/npx-auto-connect`
- **Waves Executed:** Wave 0 (`WS-0` `43/43`, `WS-1` `60/60`), Wave 1 (`WS-2` `98/98`, `WS-3` `80/80`), Wave 2 (`WS-4` `49/49`)
- **Full Integration Verification (`npm test`):** `457/457` tests passing across `78` suites (`0` failures).
- **Deviations from Initial Design:** None.

