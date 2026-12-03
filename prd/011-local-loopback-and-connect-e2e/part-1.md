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
     - In each `config.env` candidate (`L263-L283`), parse `localOnly` case-insensitively: `const rawLo = String(parsed.MEMOREAL_LOCAL_ONLY ?? parsed.MEMORIA_LOCAL_ONLY ?? '').trim().toLowerCase(); const localOnly = rawLo === '1' || rawLo === 'true';`.
     - Include `localOnly` on `entry = { apiKey, apiUrl, localOnly, configPath: candidate }`.
     - If `apiKey || localOnly`, return `entry` immediately! Default fallback (`L290`) returns `{ apiKey: '', apiUrl: '', localOnly: false, configPath: null }`.
   - Export `isLocalOnlyMode(options = {})`:
     - Read `const env = options.env || process.env;`.
     - If `options.localOnly === true`, return `true`; if `options.localOnly === false`, return `false`.
     - Normalize `const rawEnvLo = String(env.MEMOREAL_LOCAL_ONLY ?? env.MEMORIA_LOCAL_ONLY ?? '').trim().toLowerCase();`.
     - If `rawEnvLo === '1' || rawEnvLo === 'true'`, return `true`; if `rawEnvLo === '0' || rawEnvLo === 'false'`, return `false`.
     - If `options.disableConfigFileFallback !== true`: check `const saved = readSavedMemorealConfig(options);` and return `Boolean(saved.localOnly)`.
     - Otherwise return `false`.
   - Update `resolveEffectiveApiUrl(overrideUrl, options = {})` (`L328-L359`):
     - Keep `url1..url4` and `saved.apiUrl` precedence identical.
     - Before returning `'https://memoreal.kolivri.com'` at `L358`, if `isLocalOnlyMode(options)` is `true`, return `DEFAULT_LOCAL_API_URL` (`'http://127.0.0.1:3000'`).
   - Guard `configureDetectedIdes` (`L437-L905`):
     - Compute `const localOnly = isLocalOnlyMode({ homeDir: resolvedHome, env });` and omit `Authorization` headers when `cleanKey` is empty.
     - **DELETE DEAD CODE (`src/config-store.mjs:547-558,621-642,911-922`)**: Remove the four tautological `existingMemoria` / `config.*.memoria = existingMemoria` self-assignment blocks (`configureDetectedIdes` never writes `.memoria`, so `.memoria` is already preserved automatically without no-op `x = x` assignments!).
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
- `hooks/hooks.json`
- `src/wizard.mjs`
- `opencode/memoreal-hooks.js`
- `bin/memoreal-hook.mjs`
- `test/hooks-onboarding.test.mjs`

#### Turnkey Implementation Instructions

1. **Read `hooks/hooks.json` (`L1-L119`), `src/wizard.mjs` (`L265-L355`, `L671-L815`), `opencode/memoreal-hooks.js` (`L50-L460`), `bin/memoreal-hook.mjs` (`L46-L288`), and `test/hooks-onboarding.test.mjs` (`L380-end`)**.
   - **CRITICAL LINE-COUNT INVARIANT (`test/unified-plugin-parity.e2e.test.mjs:66`)**: `opencode/memoreal-hooks.js` MUST strictly stay **under `500` lines** (`lines.length < 500` — keep `<= 492` lines)!
   - **CRITICAL ZERO-JQ INVARIANT (`test/hooks-onboarding.test.mjs:396`)**: `hooks/hooks.json` MUST contain zero occurrences of `jq`!
2. **In `hooks/hooks.json` (`L9` `SessionStart` and `L22,34,46,58,68,78,88,100,112` 9 secondary hooks)**:
   - In `SessionStart` (`L9`):
     - When reading `$BASE_HOME/.memoreal/config.env` and `$BASE_HOME/.memoria/config.env`, also read `CFG_LO` (`grep -E '^(MEMOREAL_LOCAL_ONLY|MEMORIA_LOCAL_ONLY)=' "$f" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d ' \t\r\n"' | tr -d "'"`).
     - Compute `LOCAL_ONLY=0` with explicit env override precedence (suppressed if `MEMOREAL_FORCE_UNREGISTERED=1` / `MEMORIA_FORCE_UNREGISTERED=1`):
       `_ENV_LO="${MEMOREAL_LOCAL_ONLY:-${MEMORIA_LOCAL_ONLY:-}}"`; normalize lowercase `_elo=$(printf '%s' "$_ENV_LO" | tr '[:upper:]' '[:lower:]')`; if `_elo` is `1` or `true`, `LOCAL_ONLY=1`; elif `_elo` is `0` or `false`, `LOCAL_ONLY=0`; else check `_clo=$(printf '%s' "$CFG_LO" | tr '[:upper:]' '[:lower:]')` (`1` or `true` -> `LOCAL_ONLY=1`).
     - When `LOCAL_ONLY=1`, default fallback URL to `http://127.0.0.1:3000` (`_DEF_URL="https://memoria.kolivri.com"; [ "$LOCAL_ONLY" = "1" ] && _DEF_URL="http://127.0.0.1:3000"; API_URL="${MEMOREAL_API_URL:-${MEMORIA_API_URL:-${CFG_URL:-$_DEF_URL}}}"`), and strip trailing `/v1/mcp`, `/mcp`, and `/` from `API_URL` (`API_URL="${API_URL%/}"; API_URL="${API_URL%/v1/mcp}"; API_URL="${API_URL%/mcp}"; API_URL="${API_URL%/}"`).
     - Change `if [ -z "$API_KEY" ]; then echo "$WIZARD_MSG"; exit 0; fi` to `if [ -z "$API_KEY" ] && [ "$LOCAL_ONLY" != "1" ]; then echo "$WIZARD_MSG"; exit 0; fi`.
     - On `HEALTH_STATUS = 401` and `CTX_STATUS = 401`, only `echo "$WIZARD_MSG"; exit 0` when `[ "$LOCAL_ONLY" != "1" ]`!
   - In all 9 secondary hooks (`PreCompact`, `PostCompact`, `UserPromptSubmit`, `PostToolUse` `TaskCreate`/`Write`/`Edit`/`Read`, `TaskCompleted`, `Stop` at `L22,34,46,58,68,78,88,100,112`):
     - Also read `CFG_LO` from `config.env` files and compute `LOCAL_ONLY` with identical `0|false` env override precedence, and change `if [ -z "$API_KEY" ]; then exit 0; fi` to `if [ -z "$API_KEY" ] && [ "$LOCAL_ONLY" != "1" ]; then exit 0; fi`!
3. **In `src/wizard.mjs` (`handleConnectAccount` `L265-L350` & `runCliSetupWizard` `L671-L805`)**:
   - Accept `isLocalOnly` option in `createConnectWizardController` (`already_connected` when `isLocalOnly()` and `args?.force_cloud !== true`).
   - In `runCliSetupWizard`: parse `--local` (`cliLocal = true`) and `--cloud` (`cliLocal = false`), mention `--local` in `--help`, and when `cliLocal === true` (or `isLocalOnlyMode({ homeDir, env })` when `cliLocal !== false && !cliKey && cliBrowser !== true`), write `0600` `MEMOREAL_LOCAL_ONLY="1"` + `MEMORIA_LOCAL_ONLY="1"` + `http://127.0.0.1:3000` (or `normalizeApiUrl(cliApiUrl)`) to `.memoreal/config.env` and `.memoria/config.env`, run `configureDetectedIdes` + `provisionMemorealAgentAssets`, and return `{ ok: true, localOnly: true, apiUrl: localUrl, configPath, updatedIdes: ides.updated }` without Cloud sign-in prompt.
4. **In `opencode/memoreal-hooks.js` (KEEP TOTAL LINES `< 500`, e.g. `<= 492` lines!) and `bin/memoreal-hook.mjs`**:
   - **CRITICAL ENV OVERRIDE FIX**: Check `rawEnvLo = process.env.MEMOREAL_LOCAL_ONLY ?? process.env.MEMORIA_LOCAL_ONLY` FIRST: if `/^(0|false)$/i.test(String(rawEnvLo || "").trim())`, `localOnly` MUST be `false` (do NOT fall through `||` to `fileVars`!)! If `/^(1|true)$/i.test(...)`, `localOnly = true`; only when `rawEnvLo === undefined || String(rawEnvLo).trim() === ""` fall back to `fileVars.MEMOREAL_LOCAL_ONLY ?? fileVars.MEMORIA_LOCAL_ONLY`!
   - **CRITICAL `/mcp` NORMALIZATION FIX**: Strip `/\/(?:v1\/)?mcp(?:\/+)?$/i` (not just `/\/v1\/mcp\/?$/`) on `rawUrl` in BOTH `opencode/memoreal-hooks.js` and `bin/memoreal-hook.mjs` so `https://mcp.memoreal.kolivri.com/mcp` normalizes cleanly to `https://mcp.memoreal.kolivri.com`!
   - **CRITICAL CACHE-KEY FIX (`opencode/memoreal-hooks.js`)**: Include `localOnly` in `cacheKey` (`const cfg = resolveCloudConfig(); const currentKey = cfg.apiKey || ""; const cacheKey = \`\${sessionID}:\${currentKey}:\${cfg.localOnly ? 1 : 0}\``) in BOTH `MemorealHooksPlugin` (`L357`) and `setup` (`L428`) so mid-session `MEMOREAL_LOCAL_ONLY=1` switches hot-reload immediately! Keep total line count `< 500`!
5. **Expand `test/hooks-onboarding.test.mjs`**:
   - Add tests verifying: (a) `hooks/hooks.json` `SessionStart` and all 9 secondary hooks work keylessly when `MEMOREAL_LOCAL_ONLY=1` / `config.env` `MEMOREAL_LOCAL_ONLY="1"` without emitting `WIZARD_MSG`; (b) `MEMOREAL_LOCAL_ONLY=0` in env overrides `MEMOREAL_LOCAL_ONLY="1"` in `config.env` across `opencode/memoreal-hooks.js`, `bin/memoreal-hook.mjs`, and `hooks/hooks.json`; (c) `https://mcp.memoreal.kolivri.com/mcp` strips `/mcp` in all 3 hook runners; (d) mid-session switch from unregistered to `MEMOREAL_LOCAL_ONLY="1"` hot-reloads context in `MemorealHooksPlugin` & `setup`; (e) `opencode/memoreal-hooks.js` `< 500` lines.
   - Run `node --test ./test/hooks-onboarding.test.mjs ./test/unified-plugin-parity.e2e.test.mjs ./test/wizard-unit.test.mjs`.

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
   - Support `--local` CLI flag or case-insensitive `MEMOREAL_LOCAL_ONLY=1|true` / `MEMORIA_LOCAL_ONLY=1|true` (either passed in env OR already saved in `$CONFIG_ENV` or `$LEGACY_CONFIG_ENV`, unless `--cloud` or `MEMOREAL_LOCAL_ONLY=0|false` is explicitly passed):
     - When `LOCAL_ONLY_MODE="1"`:
       - Skip the interactive Cloud TTY prompt (`L87`).
       - Strip trailing `/`, `/v1/mcp`, and `/mcp` from `ENV_MEMOREAL_API_URL` (`L100`) and `DEFAULT_API_URL` (`L86`: `DEFAULT_API_URL="${MEMOREAL_URL%/}"; DEFAULT_API_URL="${DEFAULT_API_URL%/v1/mcp}"; DEFAULT_API_URL="${DEFAULT_API_URL%/mcp}"; DEFAULT_API_URL="${DEFAULT_API_URL%/}"`) so `MEMOREAL_API_URL="http://127.0.0.1:3000/v1/mcp" bash install.sh --local` NEVER produces double `/v1/mcp/v1/mcp`!
       - Default `MEMOREAL_URL` to `http://127.0.0.1:3000/v1/mcp` and `MEMOREAL_API_URL` to `http://127.0.0.1:3000` (unless an explicit local URL was already set in `$EXISTING_API_URL` or env).
       - Persist `MEMOREAL_LOCAL_ONLY="1"` and `MEMORIA_LOCAL_ONLY="1"` into `$CONFIG_ENV` and `$LEGACY_CONFIG_ENV`.
   - **CRITICAL NON-CLOBBERING GUARD IN `install.sh` (`L384-L396`, `L517-L611`, `L665-L735`)**:
     - When `LOCAL_ONLY_MODE != "1"` (i.e. Cloud install):
       - In `upsert_opencode_json` (both `jq` and `node` branches), `upsert_mcp_servers_json` (both `jq` and `node` branches), and `upsert_zed_json` (both `jq` and `node` branches): NEVER overwrite an existing `.mcp.memoria`, `.mcpServers.memoria`, or `.context_servers.memoria` entry if its `.url` starts with `http://localhost` or `http://127.0.0.1` OR its `.command`/`.args` contain `.memoria/bin/memoria`! Keep that local `memoria` entry untouched while updating `memoreal` to `$MEMOREAL_URL`!
       - Similarly, skip `upsert_continue_json "$HOME/.continue/mcpServers/memoria.json" "memoria"` if `$HOME/.continue/mcpServers/memoria.json` already exists and contains `http://localhost` or `http://127.0.0.1`.
       - Add a test in `test/readme-and-install.test.mjs` proving `MEMOREAL_API_KEY=mem_dev_cloud_123 bash install.sh` sets `memoreal` to Cloud while preserving an existing `http://localhost:3000/v1/mcp` `memoria` entry in `opencode.json` and `.cursor/mcp.json`!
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
- `test/connect-wizard.test.mjs`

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
     - Execute `fetchSessionStartContext` (`opencode/memoreal-hooks.js`), `node bin/memoreal-hook.mjs SessionStart`, AND the installed `~/.claude/settings.json` `SessionStart` + `PostToolUse` (`Write`) shell hook commands (`hooks/hooks.json`) -> verify real local health + context (and `[memoreal-encode-code]`) are returned and `Memoreal Cloud is not yet connected` / `ONBOARDING_WIZARD_PROMPT` NEVER appears! Also verify `MEMOREAL_API_URL=http://127.0.0.1:<port>/v1/mcp bash install.sh --local` produces clean single `/v1/mcp` URLs, and `MEMOREAL_API_KEY=mem_dev_cloud_123 bash install.sh` preserves local `memoria` entries!
   - **E2E 2 — Cloud Unauthenticated -> 3-Click `/connect` Device Pairing -> Zero-Restart Hot Reload (`https://mcp.memoreal.kolivri.com` / mock Cloud server)**:
     - Against a mock Cloud server (WITHOUT `MEMOREAL_LOCAL_ONLY`), verify unauthenticated `encode_memory` returns `isError: true` with `Polite Onboarding Action`, `connect_account({ action: 'start' })` + background poll transitions `connect_account({ action: 'status' })` to `status: 'connected'`, saves `0600` `config.env`, and immediately executes `encode_memory` with `Authorization: Bearer <pairedKey>` with zero process restart.
   - **E2E 3 — Non-Clobbering Local `memoria` Preservation During Cloud `memoreal` Setup**:
     - Seed `.config/opencode/opencode.json` (`mcp.memoria.url = "http://localhost:3000/v1/mcp"`) and `.cursor/mcp.json` (`mcpServers.memoria.url = "http://localhost:3000/v1/mcp"`).
     - Run `configureDetectedIdes({ apiKey: 'mem_dev_cloud_123', apiUrl: 'https://mcp.memoreal.kolivri.com', homeDir: tempHome })`.
     - Verify `memoreal` points to `https://mcp.memoreal.kolivri.com/v1/mcp` with `Bearer mem_dev_cloud_123`, while `memoria` STILL points untouched to `http://localhost:3000/v1/mcp`!
   - **E2E 4 — `mcp.memoreal.kolivri.com` URL Normalization Across `/v1/mcp`, `/mcp`, and Root**:
     - Verify `normalizeApiUrl` and `configureDetectedIdes` produce clean `https://mcp.memoreal.kolivri.com/v1/mcp` endpoints with zero double `/v1/mcp/v1/mcp` suffixes.
3. **Run `node --test ./test/local-mode-and-connect.e2e.test.mjs ./test/connect-wizard.test.mjs`**.
