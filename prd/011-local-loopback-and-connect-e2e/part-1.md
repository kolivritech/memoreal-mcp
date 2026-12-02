# PRD 011 Part 1 — Turnkey Workstream Specifications (`WS-0`..`WS-3`)

### [WS-0]

Work strictly inside `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-local-loopback-and-connect-e2e`.

#### Owned Files
- `src/config-store.mjs`
- `test/config-store.test.mjs`

#### Turnkey Implementation Instructions

1. **Read `src/config-store.mjs` (`L190-L590`, `L780-L905`) and `test/config-store.test.mjs` (`L150-L360`)**.
2. **Add Local-Only Mode & `mcp.memoreal.kolivri.com` URL Normalization in `src/config-store.mjs`**:
   - Export `DEFAULT_LOCAL_API_URL = 'http://127.0.0.1:3000'`.
   - Update `normalizeApiUrl(raw)` (`L191-L214`):
     - Strip both `/v1/mcp` AND `/mcp` suffixes (`url = url.replace(/\/(?:v1\/)?mcp\/?$/i, '');`) before stripping trailing slashes, so `https://mcp.memoreal.kolivri.com/v1/mcp`, `https://mcp.memoreal.kolivri.com/mcp`, and `https://mcp.memoreal.kolivri.com` all normalize cleanly to `'https://mcp.memoreal.kolivri.com'` (while `https://memoreal.kolivri.com/v1/mcp` still normalizes to `'https://memoreal.kolivri.com'`).
   - Export `isLocalLoopbackUrl(raw)`:
     - Normalize `const norm = normalizeApiUrl(raw);` and return `/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(norm)`.
   - Update `readSavedMemorealConfig(options = {})` (`L236-L291`):
     - In each `config.env` candidate (`L263-L283`), also parse `const localOnly = parsed.MEMOREAL_LOCAL_ONLY === '1' || parsed.MEMORIA_LOCAL_ONLY === '1' || parsed.MEMOREAL_LOCAL_ONLY === 'true' || parsed.MEMORIA_LOCAL_ONLY === 'true';`.
     - Include `localOnly` on `entry = { apiKey, apiUrl, localOnly, configPath: candidate }`.
     - If `apiKey || localOnly`, return `entry` immediately! Default fallback (`L290`) returns `{ apiKey: '', apiUrl: '', localOnly: false, configPath: null }`.
   - Export `isLocalOnlyMode(options = {})`:
     - Read `const env = options.env || process.env;`.
     - If `options.localOnly === true` or `env.MEMOREAL_LOCAL_ONLY === '1' || env.MEMORIA_LOCAL_ONLY === '1' || env.MEMOREAL_LOCAL_ONLY === 'true' || env.MEMORIA_LOCAL_ONLY === 'true'`, return `true`.
     - If `options.localOnly === false || env.MEMOREAL_LOCAL_ONLY === '0' || env.MEMORIA_LOCAL_ONLY === '0'`, return `false`.
     - If `options.disableConfigFileFallback !== true`: check `const saved = readSavedMemorealConfig(options);` and return `Boolean(saved.localOnly)`.
     - Otherwise return `false`.
   - Update `resolveEffectiveApiUrl(overrideUrl, options = {})` (`L328-L359`):
     - Keep `url1..url4` and `saved.apiUrl` precedence identical.
     - Before returning `'https://memoreal.kolivri.com'` at `L358`, if `isLocalOnlyMode(options)` is `true`, return `DEFAULT_LOCAL_API_URL` (`'http://127.0.0.1:3000'`).
   - Guard `configureDetectedIdes` (`L437-L905`) against clobbering `memoria` local-only configs:
     - Compute `const localOnly = isLocalOnlyMode({ homeDir: resolvedHome, env });`.
     - If `localOnly && !apiUrl` (i.e. machine is pinned to `MEMOREAL_LOCAL_ONLY=1` and caller did NOT pass an explicit `apiUrl` override), `cleanUrl` already resolves to `http://127.0.0.1:3000` (or saved local `apiUrl`), and omit `Authorization` headers when `cleanKey` is empty.
     - Furthermore, in `handleMcpServersIde` (`L487-L518`) and OpenCode `opencode.json` (`L816-L843`), NEVER overwrite an existing `config.mcpServers.memoria` or `config.mcp.memoria` entry whose `url` matches `isLocalLoopbackUrl(entry.url)` or whose `command` references `.memoria/bin/memoria` when configuring Cloud `memoreal`!
3. **Expand `test/config-store.test.mjs`**:
   - Add unit tests verifying:
     - `normalizeApiUrl` handles `https://mcp.memoreal.kolivri.com/v1/mcp`, `https://mcp.memoreal.kolivri.com/mcp`, and `https://mcp.memoreal.kolivri.com`.
     - `isLocalLoopbackUrl` returns `true` for `http://127.0.0.1:3000`, `http://localhost:3000/v1/mcp`, and `false` for `https://memoreal.kolivri.com` and `https://mcp.memoreal.kolivri.com`.
     - `isLocalOnlyMode` & `resolveEffectiveApiUrl` resolve `'http://127.0.0.1:3000'` when `MEMOREAL_LOCAL_ONLY=1` is in `env` or `~/.memoria/config.env`, while defaulting to `'https://memoreal.kolivri.com'` otherwise.
     - `configureDetectedIdes` preserves an existing local `memoria` entry (`http://localhost:3000/v1/mcp` in `opencode.json` and `.cursor/mcp.json`) without overwriting it.
   - Run `node --test ./test/config-store.test.mjs`.

---

### [WS-1]

Work strictly inside `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-local-loopback-and-connect-e2e`.

#### Owned Files
- `src/server.mjs`
- `src/wizard.mjs`
- `opencode/memoreal-hooks.js`
- `bin/memoreal-hook.mjs`
- `test/hooks-onboarding.test.mjs`

#### Turnkey Implementation Instructions

1. **Read `src/server.mjs` (`L48-L230`), `src/wizard.mjs` (`L265-L355`), `opencode/memoreal-hooks.js` (`L50-L265`), `bin/memoreal-hook.mjs` (`L46-L288`), and `test/hooks-onboarding.test.mjs` (`L1-L240`)**.
   - **CRITICAL LINE-COUNT INVARIANT (`test/unified-plugin-parity.e2e.test.mjs:66`)**: `opencode/memoreal-hooks.js` MUST strictly stay **under `500` lines** (`lines.length < 500` — currently `494` lines)! Consolidate compactly so total line count in `opencode/memoreal-hooks.js` stays `<= 492` lines!
   - **CRITICAL MOCK-SERVER INVARIANT (`test/connect-wizard.test.mjs:368-395`)**: Existing Cloud wizard tests use `MEMOREAL_API_URL=http://127.0.0.1:<port>` with `MEMOREAL_API_KEY=""` (WITHOUT `MEMOREAL_LOCAL_ONLY=1`) and expect `Missing Memoreal API key` + `ONBOARDING_WIZARD_PROMPT`! Therefore, keyless local-engine bypass MUST trigger ONLY when **`isLocalOnlyMode(...)` is `true`** (`MEMOREAL_LOCAL_ONLY=1` / `MEMORIA_LOCAL_ONLY=1` in env or `config.env`)!
2. **In `src/server.mjs`**:
   - Import `isLocalOnlyMode` from `./config-store.mjs`.
   - Add `const isLocalMode = () => isLocalOnlyMode(getConfigOpts());`.
   - In `requireApiKey(overrideKey)` (`L90-L99`): if `isLocalMode()`, return `resolveEffectiveApiKey(overrideKey, getConfigOpts()) || ''` without throwing!
   - In `forwardCloudRpc` (`L101-L125`): allow empty `apiKey` when `isLocalMode()` is `true` — omit `authorization` from `reqHeaders` when `!apiKey` (`...(apiKey ? { authorization: `Bearer ${apiKey}` } : {})`).
   - In `handleJsonRpcMessage` (`L528-L537`, right after `method === 'resources/list'`): handle `if (method === 'resources/templates/list') { return { jsonrpc: '2.0', id, result: { resourceTemplates: [] } }; }` so `@modelcontextprotocol/sdk` clients advertising/inspecting `capabilities.resources` never fail `listResourceTemplates()`.
   - Pass `isLocalOnly: isLocalMode` into `createConnectWizardController` (`L173-L186`).
3. **In `src/wizard.mjs` (`handleConnectAccount`, `L265-L350`)**:
   - Accept `isLocalOnly` option in `createConnectWizardController`.
   - At the top of `handleConnectAccount(args = {})`, if `typeof isLocalOnly === 'function' && isLocalOnly()` (and `args?.force_cloud !== true`), return `{ status: 'already_connected', local_only: true, api_url: resolveApiUrl(), message: 'Memoreal is connected to your local engine (MEMOREAL_LOCAL_ONLY=1 — no Cloud sign-in required).' }`.
4. **In `opencode/memoreal-hooks.js` (KEEP TOTAL LINES `< 500`, e.g. `<= 492` lines!)**:
   - In `resolveCloudConfig` (`L156-L201`): parse `localOnly` from `process.env.MEMOREAL_LOCAL_ONLY === "1" || process.env.MEMORIA_LOCAL_ONLY === "1" || (!isExplicitEmptyAmbientKey && (fileVars.MEMOREAL_LOCAL_ONLY === "1" || fileVars.MEMORIA_LOCAL_ONLY === "1"))` (false when `MEMOREAL_FORCE_UNREGISTERED === "1"`). When `localOnly` and no explicit URL env/file var is set, default `rawUrl` fallback to `"http://127.0.0.1:3000"`. Return `{ apiUrl, apiKey, localOnly }`.
   - In `isSecondaryHookSilenced(homeDir)` (`L53-L57`): if `cfg.localOnly` return `false`!
   - In `fetchSessionStartContext(cwd, homeDir)` (`L203-L263`): extract `{ apiUrl, apiKey, localOnly } = resolveCloudConfig(homeDir)`. Change `if (!apiKey) return ONBOARDING_WIZARD_PROMPT` to `if (!apiKey && !localOnly) return ONBOARDING_WIZARD_PROMPT`. Build `authHeaders` omitting `Authorization` when `!apiKey` (`...(apiKey ? { Authorization: \`Bearer \${apiKey}\` } : {})`), and if `localOnly`, never return `buildSetupWizardPrompt`! Trim superfluous blank lines elsewhere in `opencode/memoreal-hooks.js` so `wc -l` is `<= 492` lines!
5. **In `bin/memoreal-hook.mjs` (`L46-L288`)**:
   - In `resolveCloudConfig(customHome)` (`L46-L137`): compute `localOnly = process.env.MEMOREAL_LOCAL_ONLY === "1" || process.env.MEMORIA_LOCAL_ONLY === "1" || (!isExplicitEmptyAmbientKey && (fileVars.MEMOREAL_LOCAL_ONLY === "1" || fileVars.MEMORIA_LOCAL_ONLY === "1"))` (false if `MEMOREAL_FORCE_UNREGISTERED === "1"`). Default `rawUrl` fallback to `"http://127.0.0.1:3000"` when `localOnly`. Return `{ apiUrl, apiKey, localOnly, baseHome }`.
   - In `runHook()` (`L208-L234`): change `if (!apiKey)` (`L210`) to `if (!apiKey && !localOnly)`, and omit `Authorization` header from `authHeaders` (`L229-L233`) when `!apiKey`!
6. **Expand `test/hooks-onboarding.test.mjs`**:
   - Add unit tests verifying `MEMOREAL_LOCAL_ONLY="1"` in `config.env` / `process.env` causes `resolveCloudConfig` to return `{ apiUrl: 'http://127.0.0.1:3000', apiKey: '', localOnly: true }`, `isSecondaryHookSilenced` to return `false`, `fetchSessionStartContext` and `bin/memoreal-hook.mjs` `SessionStart` to query local `/v1/health` + `/v1/memories/context` WITHOUT `Authorization` header and NEVER emit `ONBOARDING_WIZARD_PROMPT`, and verify `opencode/memoreal-hooks.js` line count `< 500`.
   - Run `node --test ./test/hooks-onboarding.test.mjs ./test/unified-plugin-parity.e2e.test.mjs`.

---

### [WS-2]

Work strictly inside `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-local-loopback-and-connect-e2e`.

#### Owned Files
- `install.sh`
- `SECURITY.md`
- `.github/dependabot.yml`
- `.github/workflows/ci.yml`
- `test/readme-and-install.test.mjs`

#### Turnkey Implementation Instructions

1. **Read `install.sh` (`L33-L95`, `L253-L296`, `L479-L590`), `.github/workflows/ci.yml` (`L1-L75`), and `test/readme-and-install.test.mjs` (`L97-L126`)**.
2. **Guard `install.sh` to Honor Existing `MEMOREAL_LOCAL_ONLY=1` / `--local` Without Breaking Existing Assertions**:
   - Keep line `MEMOREAL_URL="${MEMOREAL_URL:-${MEMORIA_URL:-https://memoreal.kolivri.com/v1/mcp}}"` (`L51`) intact so `test/readme-and-install.test.mjs:109` continues matching 100%!
   - Support `--local` CLI flag or `MEMOREAL_LOCAL_ONLY=1` / `MEMORIA_LOCAL_ONLY=1` (either passed in env OR already saved as `MEMOREAL_LOCAL_ONLY="1"` / `MEMORIA_LOCAL_ONLY="1"` in `$CONFIG_ENV` or `$LEGACY_CONFIG_ENV`, unless `--cloud` or `MEMOREAL_LOCAL_ONLY=0` is explicitly passed):
     - When `LOCAL_ONLY_MODE="1"`:
       - Skip the interactive Cloud TTY prompt (`L87`).
       - Default `MEMOREAL_URL` to `http://127.0.0.1:3000/v1/mcp` and `MEMOREAL_API_URL` to `http://127.0.0.1:3000` (unless an explicit local URL was already set in `$EXISTING_API_URL` or env).
       - Persist `MEMOREAL_LOCAL_ONLY="1"` and `MEMORIA_LOCAL_ONLY="1"` into `$CONFIG_ENV` and `$LEGACY_CONFIG_ENV`.
3. **Add Repository Security & Supply-Chain Hardening (Raises `hashgraph-online/awesome-ai-plugins` HOL Score `71 -> 82/100`)**:
   - Create `SECURITY.md`: supported versions (`1.1.x`), zero-PII & `0600` credential file guarantees, and vulnerability reporting via GitHub Private Vulnerability Reporting (`https://github.com/kolivritech/memoreal-mcp/security/advisories/new`) — **CRITICAL (`test/readme-and-install.test.mjs:92-93`)**: include ZERO personal emails or phone numbers!
   - Create `.github/dependabot.yml`: version `2` configuring weekly updates for `github-actions` (`directory: "/"`) and `npm` (`directory: "/"`).
   - Update `.github/workflows/ci.yml`: pin `actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4` and `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4` with full 40-char commit SHAs while keeping `permissions: contents: read` and all CI steps intact.
4. **Expand `test/readme-and-install.test.mjs`**:
   - Add tests verifying `SECURITY.md` exists (with zero personal email/phone), `.github/dependabot.yml` exists, `.github/workflows/ci.yml` pins 40-char Action commit SHAs, and `install.sh --local` (in a temp `HOME`) writes `MEMOREAL_LOCAL_ONLY="1"` and `http://127.0.0.1:3000/v1/mcp` without prompting for Cloud sign-in, and subsequent `install.sh` re-runs preserve `MEMOREAL_LOCAL_ONLY="1"`.
   - Run `node --test ./test/readme-and-install.test.mjs`.

---

### [WS-3]

Work strictly inside `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-local-loopback-and-connect-e2e`.

#### Owned Files
- `test/local-mode-and-connect.e2e.test.mjs`

#### Turnkey Implementation Instructions

1. **Read `src/config-store.mjs`, `src/server.mjs`, `src/wizard.mjs`, `opencode/memoreal-hooks.js`, `bin/memoreal-hook.mjs`, and `test/connect-wizard.test.mjs` (`L30-L140`)**.
2. **Create `test/local-mode-and-connect.e2e.test.mjs` (`node:test` + `node:assert/strict`)** exercising 4 real end-to-end HTTP + stdio process flows:
   - **E2E 1 — Local-Only Rust Engine Mode (`MEMOREAL_LOCAL_ONLY=1`, Zero API Key, Zero Sign-In Prompt)**:
     - Spin up a real local `http.createServer` on `127.0.0.1:0` mimicking local Rust `memoria-server` (`/v1/health`, `/v1/memories/context`, and `/v1/mcp` returning `health`, `encode_memory`, `recall_memories`, `build_context` results, asserting `req.headers.authorization === undefined`).
     - Run `bash install.sh --local` against a temp `HOME` with `MEMOREAL_API_URL=http://127.0.0.1:<port>` and `MEMOREAL_NONINTERACTIVE=1` (`MEMOREAL_SKIP_CLAUDE_CLI=1`).
     - Verify `.memoreal/config.env` and `.memoria/config.env` contain `MEMOREAL_LOCAL_ONLY="1"` and `.config/opencode/opencode.json` + `.cursor/mcp.json` point to `http://127.0.0.1:<port>/v1/mcp` with zero `Authorization` header.
     - Re-run `bash install.sh` (without `--local` and without `--cloud`) on the same `HOME` -> verify `MEMOREAL_LOCAL_ONLY="1"` and `http://127.0.0.1:<port>/v1/mcp` are **preserved** and NOT overwritten with `https://memoreal.kolivri.com/v1/mcp`!
     - Spawn `node src/server.mjs` over stdio with `MEMOREAL_HOME=<tempHome>` (and empty `MEMOREAL_API_KEY`):
       - `initialize` -> `200`, `tools/list` -> `32` tools.
       - `tools/call` `connect_account` (`{ action: 'status' }`) -> `status: 'already_connected'`, `local_only: true`.
       - `tools/call` `encode_memory`, `recall_memories`, and `build_context` -> succeed (`isError: false`) against local `127.0.0.1:<port>` with zero `Authorization` header!
     - Execute `fetchSessionStartContext` (`opencode/memoreal-hooks.js`) and `node bin/memoreal-hook.mjs SessionStart` -> verify real local health + context is returned and `Memoreal Cloud is not yet connected` / `ONBOARDING_WIZARD_PROMPT` NEVER appears!
   - **E2E 2 — Cloud Unauthenticated -> 3-Click `/connect` Device Pairing -> Zero-Restart Hot Reload (`https://mcp.memoreal.kolivri.com` / mock Cloud server)**:
     - Against a mock Cloud server (WITHOUT `MEMOREAL_LOCAL_ONLY`), verify unauthenticated `encode_memory` returns `isError: true` with `Polite Onboarding Action`, `connect_account({ action: 'start' })` + background poll transitions `connect_account({ action: 'status' })` to `status: 'connected'`, saves `0600` `config.env`, and immediately executes `encode_memory` with `Authorization: Bearer <pairedKey>` with zero process restart.
   - **E2E 3 — Non-Clobbering Local `memoria` Preservation During Cloud `memoreal` Setup**:
     - Seed `.config/opencode/opencode.json` (`mcp.memoria.url = "http://localhost:3000/v1/mcp"`) and `.cursor/mcp.json` (`mcpServers.memoria.url = "http://localhost:3000/v1/mcp"`).
     - Run `configureDetectedIdes({ apiKey: 'mem_dev_cloud_123', apiUrl: 'https://mcp.memoreal.kolivri.com', homeDir: tempHome })`.
     - Verify `memoreal` points to `https://mcp.memoreal.kolivri.com/v1/mcp` with `Bearer mem_dev_cloud_123`, while `memoria` STILL points untouched to `http://localhost:3000/v1/mcp`!
   - **E2E 4 — `mcp.memoreal.kolivri.com` URL Normalization Across `/v1/mcp`, `/mcp`, and Root**:
     - Verify `normalizeApiUrl` and `configureDetectedIdes` produce clean `https://mcp.memoreal.kolivri.com/v1/mcp` endpoints with zero double `/v1/mcp/v1/mcp` suffixes.
3. **Run `node --test ./test/local-mode-and-connect.e2e.test.mjs ./test/connect-wizard.test.mjs`**.
