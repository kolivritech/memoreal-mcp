# 007 — PRD: Zero-Loss Single Source of Truth Unification (`@kolivri/memoreal-mcp` v1.1.0)

Today: 2026-11-30
**Status**: Approved Architecture & Workstream Manifest
**Repository**: `memoria-mcp` (`@kolivri/memoreal-mcp` — Canonical Single Source of Truth)
**Worktree**: `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-unify-single-source-of-truth`
**Branch**: `feat/unify-single-source-of-truth`

---

## Pre-Design Checkpoint

1. **Full File-by-File Comparison Completed (`ai-long-term-memory-memoria:main/plugins/` vs `memoria-mcp:main`)**:
   - **8 Capabilities in `ai-long-term-memory-memoria/plugins/` missing in `memoria-mcp`**:
     1. `.claude-plugin/plugin.json` (`name: "memoreal"`, `author.url: "https://memoreal.kolivri.com"`).
     2. `install.sh` Interactive 3-Option TTY Setup Wizard (`[1]` RFC 8628 `/v1/auth/device/start` + `/v1/auth/device/poll`, `[2]` hidden key paste with placeholder/metachar rejection, `[3]` skip to in-chat wizard) + dual `memoreal`/`memoria` MCP registration & stale plugin cleanup.
     3. `skills/memoreal-connect/SKILL.md` & `skills/memoria-connect/SKILL.md` zero-stdout-secret Bash device-pairing fallback (`lines 61-195`) when `connect_account` MCP tool is not yet loaded.
     4. `opencode/memoreal-hooks.js` & `opencode/memoria-hooks.js` exports (`PLACEHOLDER_KEY_REGEX`, `isUnregisteredApiKey`, `isSecondaryHookSilenced`, `buildSetupWizardPrompt`, `MemoriaHooksPlugin`), `MEMOREAL_FORCE_UNREGISTERED=1` / `MEMORIA_FORCE_UNREGISTERED=1`, and HTTP `401 Unauthorized` auto-recovery to `[memoreal-setup-wizard]`.
     5. `bin/memoreal-hook.mjs` & `hooks/hooks.json` HTTP `401 Unauthorized` auto-recovery on `/v1/health` and `/v1/memories/context` + `MEMOREAL_FORCE_UNREGISTERED=1` + `X-Memoreal-Client-Version: 1.1.0` & `X-Memoreal-Legacy-Namespace` in `hooks/hooks.json`.
     6. `bin/memoreal-ns.mjs`, `bin/memoreal-ns` & `bin/memoria-ns` ancestor lookup for `.memoreal-namespace` and `.memoria-namespace` when invoked inside `.worktrees/*` or nested subdirectories, plus zero-trailing-newline CLI output.
     7. `agents/memoreal.md` & `agents/memoria.md` `[memoreal-setup-wizard]` handler + `401 Unauthorized -> /memoreal-connect` recovery + v1.1.0 automatic manifest namespacing.
     8. Duplicated ~950 lines of 32-ecosystem manifest-parsing code inside `opencode/memoreal-hooks.js` instead of delegating directly to `bin/memoreal-ns.mjs`.
2. **States & constraints verified**:
   - `package.json#files` (`lines 12-32`) controls npm tarball contents; adding `".claude-plugin/"` keeps `test/`, `prd/`, `.github/`, `.actor/`, and `Dockerfile` excluded (`test/e2e-npx-32-tools.e2e.test.mjs:1250-1295`).
   - Node `>= 18.0.0` (`package.json:38`, `"type": "module"`) supports top-level `await import(...)` in `opencode/memoreal-hooks.js`, enabling synchronous `deriveNamespace(cwd)` and `resolveOpenCodeNamespaceInfo(cwd)` to call `bin/memoreal-ns.mjs` directly (`../bin/memoreal-ns.mjs` in-repo / `<opencodeDir>/bin/memoreal-ns.mjs` or `~/.memoreal/bin/memoreal-ns.mjs` when installed).
3. **Referenced functions verified**:
   - Verified `resolveCanonicalProjectRoot` & `resolveProjectNamespaceInfo` (`bin/memoreal-ns.mjs:644-895`), `provisionMemorealAgentAssets` (`src/config-store.mjs:1195-1255`), `bin/memoreal-hook.mjs` (`lines 200-280`), `hooks/hooks.json` (`lines 1-119`), `opencode/memoreal-hooks.js`, `opencode/memoria-hooks.js` (`lines 1-38`), and `install.sh` (`lines 1-358`).
4. **Concrete `file#symbol` references**: Every workstream cites exact files, functions, and line ranges.
5. **Complete lifecycle traced end-to-end**:
   - `memoria-mcp` (`@kolivri/memoreal-mcp`) becomes the 100% Single Source of Truth for the MCP server, `bin/memoreal-ns.mjs` (sole 32-ecosystem + `nearestCodeRoot` namespace resolver), `opencode/*`, `hooks/*`, `skills/*`, `agents/*`, `rules/*`, `.claude-plugin/*`, `.cursor-plugin/*`, `CLAUDE.md`, and `install.sh` — powering npm (`npx @kolivri/memoreal-mcp`), `memoria-cloud-access/downloads/memoria-claude-code-plugin.{tar.gz,zip}`, and thin forwarders in `ai-long-term-memory-memoria/plugins/`.
6. **Callers & consumers checked**:
   - All existing `321` unit/E2E tests in `memoria-mcp` plus all plugin/wizard invariants from `ai-long-term-memory-memoria/plugins/claude-code/test-plugin.mjs` are preserved.

---

### Problem Solver Decision Record

- **Broken Assumption & Escape Altitude**: Eliminates two levels of duplication at once ($K \to 1$): (a) `opencode/memoreal-hooks.js` no longer duplicates `bin/memoreal-ns.mjs`'s 32-ecosystem manifest parser, and (b) `ai-long-term-memory-memoria/plugins/` and `memoria-cloud-access/downloads/` no longer maintain separate copies of the MCP/IDE plugin outside `memoria-mcp`.
- **Concept-Tree Occam Prune**: Pruned ~950 lines of duplicated manifest-extraction code in `opencode/memoreal-hooks.js` via top-level ESM `await import(...)` of `bin/memoreal-ns.mjs` + provisioning `<opencodeDir>/bin/memoreal-ns.mjs` in `src/config-store.mjs` and `install.sh`.
- **Unified Concept Set (Speed & Reliability)**: Single `bin/memoreal-ns.mjs` namespace authority + zero-loss union of `plugins/claude-code` wizard/401/TTY capabilities inside `memoria-mcp`.
- **Rejected Epicycle & Solution Occam Delta**: $\Delta\text{npm dependencies} = 0$, $\Delta\text{net duplicated LOC} \approx -900$.
- **Chosen Mechanism**: Top-level ESM dynamic `import(pathToFileURL(...).href)` with `<opencodeDir>/bin/memoreal-ns.mjs` co-provisioning + 12-line path fallback.
- **Codebase Consolidation**: Consolidates all plugin assets into `memoria-mcp`.
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/unified-plugin-parity.e2e.test.mjs`
  - Invariant Assertion: `opencode/memoreal-hooks.js` contains zero duplicated manifest-parser blocks (`< 500` lines) while resolving all 32 ecosystems via `bin/memoreal-ns.mjs`; HTTP `401` emits `[memoreal-setup-wizard]` across all hook surfaces; `.memoreal-namespace`/`.memoria-namespace` resolve from `.worktrees/*`; `.claude-plugin/plugin.json` ships in `npm pack`.
  - Regression Suite: `npm test`

---

## Questions & Answers

- **Q1: What if `opencode/memoreal-hooks.js` is imported in a synthetic test directory where neither `../bin/memoreal-ns.mjs` nor `~/.memoreal/bin/memoreal-ns.mjs` exists?**
  - **A1**: Top-level `await` checks `../bin/memoreal-ns.mjs` first (always present in-repo, in `node_modules/@kolivri/memoreal-mcp`, and in `<opencodeDir>/plugins/../bin/memoreal-ns.mjs` when installed by `config-store.mjs` or `install.sh`), then `~/.memoreal/bin/memoreal-ns.mjs` and `~/.memoria/bin/memoreal-ns.mjs`, and falls back to `derivePathNamespace` if none exist — never throwing.

---

## Verification Criteria

1. `bin/memoreal-ns.mjs` is the sole 32-ecosystem manifest & `nearestCodeRoot` implementation in `memoria-mcp`; `opencode/memoreal-hooks.js` delegates to it (`< 500` lines, zero duplicated manifest regexes) and exports all 21 canonical + legacy symbols.
2. HTTP `401` on `/v1/health` or `/v1/memories/context` triggers `[memoreal-setup-wizard]` across `opencode/memoreal-hooks.js`, `bin/memoreal-hook.mjs`, and `hooks/hooks.json`, and `MEMOREAL_FORCE_UNREGISTERED=1` is honored across all hooks.
3. `.claude-plugin/plugin.json`, TTY 3-option wizard `install.sh`, zero-stdout-secret bash device-pairing fallback in `skills/{memoreal,memoria}-connect/SKILL.md`, `[memoreal-setup-wizard]` in `agents/{memoreal,memoria}.md`, and `.memoreal-namespace`/`.memoria-namespace` ancestor lookup are all verified by `npm test` (`0` failures).

---

## Workstream Manifest

```json
{
  "prdId": "007-unify-single-source-of-truth",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-unify-single-source-of-truth",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Fix .memoreal-namespace/.memoria-namespace Ancestor Lookup & Zero-Newline CLI in bin/memoreal-ns*",
      "description": "Ensure bin/memoreal-ns.mjs, bin/memoreal-ns, and bin/memoria-ns discover .memoreal-namespace and .memoria-namespace from worktrees/subdirs and co-provision <opencodeDir>/bin/memoreal-ns.mjs.",
      "instructions": "1. Read `bin/memoreal-ns.mjs` (`L640-L905`), `bin/memoreal-ns` (`L1-L25`), `bin/memoria-ns` (`L1-L28`), `src/config-store.mjs` (`L1195-L1250`), and `test/namespace-manifests.test.mjs` (`L680-L817`).\n2. In `bin/memoreal-ns.mjs`: (a) inside `resolveCanonicalProjectRoot`'s ancestor loop, check `fs.existsSync(path.join(curr, '.memoreal-namespace')) || fs.existsSync(path.join(curr, '.memoria-namespace'))` alongside `extractManifestProjectName(curr)` when setting `manifestAncestorRoot` so calling from `<repo>/.worktrees/task1` or `<repo>/src/sub` climbs up to `<repo>` even when `<repo>` has no `.git` and only `.memoreal-namespace`/`.memoria-namespace`! (b) In `resolveProjectNamespaceInfo`: pass `env` through to `resolveCanonicalProjectRoot(rawPath, env)` (using `env?.MEMOREAL_HOME || env?.HOME || env?.USERPROFILE || os.homedir()` in `stopDirs`!), and when reading `.memoreal-namespace` or `.memoria-namespace`, strip any leading `org:` prefix and trim whitespace while preserving valid `[A-Za-z0-9._-]+` namespace strings (`isCodeProject: true` if `isCodeProject` else `false`). (c) In CLI direct execution (`isDirectRun` at bottom of `bin/memoreal-ns.mjs`), use `process.stdout.write(isJson ? JSON.stringify(info) : info.namespace)` (zero trailing newline, matching `printf '%s'`).\n3. In `bin/memoreal-ns` & `bin/memoria-ns`: strip worktree suffixes (`/.worktrees/*`, `/.claude/worktrees/*`, `/.opencode/worktrees/*`, `/.codex/worktrees/*`, `/.cursor/worktrees/*`) into `CHECK_P` before checking `[ -d \"$CHECK_P\" ]` so `<existingRepo>/.worktrees/nonexistent-wt` STILL delegates to `node memoreal-ns.mjs`! And in the POSIX `sh` fallback at the bottom, check `[ -f \"$P/.memoreal-namespace\" ]` and `[ -f \"$P/.memoria-namespace\" ]` before `printf '%s' \"$P\"`.\n4. In `src/config-store.mjs` (`L1215-L1235` inside OpenCode provisioning in `provisionMemorealAgentAssets`): also copy `bin/memoreal-ns.mjs` into `path.join(opencodeDir, 'bin', 'memoreal-ns.mjs')` (`0o755` via `copyFileWithBak`) so `<opencodeDir>/plugins/memoreal-hooks.js` always has `../bin/memoreal-ns.mjs` co-located!\n5. Add unit tests in `test/namespace-manifests.test.mjs` verifying `.memoreal-namespace` and `.memoria-namespace` discovery from `<tmpDir>/.worktrees/task1` (even when `task1` subdir doesn't exist on disk yet!) via both `resolveProjectNamespaceInfo` and `execFileSync('bin/memoreal-ns', ...)` with zero trailing newline. Run `node --test ./test/namespace-manifests.test.mjs ./test/config-store.test.mjs ./test/readme-and-install.test.mjs`.",
      "atomicChanges": [
        "bin/memoreal-ns.mjs: detect `.memoreal-namespace` and `.memoria-namespace` during ancestor walk in `resolveCanonicalProjectRoot`, honor `env` home in `stopDirs`, and emit zero trailing newline on CLI stdout.",
        "bin/memoreal-ns & bin/memoria-ns: check stripped base directory `[ -d \"$CHECK_P\" ]` for Node delegation so `<repo>/.worktrees/task1` resolves `.memoreal-namespace`/`.memoria-namespace`, and add custom-file check in POSIX `sh` fallback.",
        "src/config-store.mjs: co-provision `<opencodeDir>/bin/memoreal-ns.mjs` alongside `<opencodeDir>/plugins/memoreal-hooks.js`.",
        "test/namespace-manifests.test.mjs: add unit tests for `.memoreal-namespace` & `.memoria-namespace` from non-existent `.worktrees/task1` subpaths and zero-newline CLI output."
      ],
      "ownedFiles": [
        "bin/memoreal-ns.mjs",
        "bin/memoreal-ns",
        "bin/memoria-ns",
        "src/config-store.mjs",
        "test/namespace-manifests.test.mjs"
      ],
      "readOnlyContext": [
        "prd/007-unify-single-source-of-truth.md"
      ],
      "verifyCmd": "node --test ./test/namespace-manifests.test.mjs ./test/config-store.test.mjs ./test/readme-and-install.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0"],
      "title": "Unify opencode/memoreal-hooks.js onto bin/memoreal-ns.mjs & Add Missing Exports / 401 Recovery",
      "description": "Replace ~950 lines of duplicated manifest-parsing code in opencode/memoreal-hooks.js with top-level ESM delegation to bin/memoreal-ns.mjs and add all missing exports, MEMOREAL_FORCE_UNREGISTERED, and HTTP 401 wizard recovery.",
      "instructions": "1. Read `bin/memoreal-ns.mjs` (read-only context), `opencode/memoreal-hooks.js` (`L1-L220`, `L1040-L1723`), `opencode/memoria-hooks.js` (`L1-L38`), and `test/opencode-win-linux.test.mjs` (`L1-L520`).\n2. In `opencode/memoreal-hooks.js`: remove ALL duplicated manifest-extractor functions (`extractManifestProjectName`, `findNearestCodeRoot`, `resolveCanonicalProjectRoot`, `GENERIC_MANIFEST_NAMES`, etc. — shrinking `opencode/memoreal-hooks.js` to `< 480` lines!) and load `bin/memoreal-ns.mjs` via top-level `await` checking: (a) `fileURLToPath(new URL('../bin/memoreal-ns.mjs', import.meta.url))`, (b) `join(process.env.MEMOREAL_HOME || process.env.HOME || process.env.USERPROFILE || homedir(), '.memoreal', 'bin', 'memoreal-ns.mjs')`, (c) `join(process.env.MEMORIA_HOME || process.env.HOME || process.env.USERPROFILE || homedir(), '.memoria', 'bin', 'memoreal-ns.mjs')` via `await import(pathToFileURL(candidate).href)`. Keep lightweight 15-line `derivePathNamespace` fallback ONLY if `nsModule` is `null`! Delegate `MEMOREAL_CLIENT_VERSION`, `sanitizeLogicalNamespace`, `resolveOpenCodeNamespaceInfo(cwd, env = process.env)` (calling `nsModule.resolveProjectNamespaceInfo(cwd, undefined, env)`), and `deriveNamespace(cwd)` directly to `nsModule`!\n3. Also add all zero-loss capabilities from `ai-long-term-memory-memoria/plugins/claude-code` to `opencode/memoreal-hooks.js` and re-export them in `opencode/memoria-hooks.js`: (a) export `PLACEHOLDER_KEY_REGEX`, `isUnregisteredApiKey = isPlaceholderApiKey`, `MemoriaHooksPlugin = MemorealHooksPlugin`, `buildSetupWizardPrompt(ns, { tool = 'opencode', clientName = 'OpenCode' } = {})` (including `[memoreal-setup-wizard] namespace=${ns}` and `ONBOARDING_WIZARD_PROMPT` steps with `tool` & `clientName` interpolated!), and `isSecondaryHookSilenced(homeDir)`; (b) honor `process.env.MEMOREAL_FORCE_UNREGISTERED === '1' || process.env.MEMORIA_FORCE_UNREGISTERED === '1'` in `resolveCloudConfig` / `isSecondaryHookSilenced` (treating the session as unregistered so `SessionStart` / `context` emits the setup wizard once and secondary hooks stay 100% silent!); (c) in `fetchSessionStartContext(cwd)`: if `healthRes.status === 401` OR `ctxRes.status === 401`, return `buildSetupWizardPrompt(ns, { tool: 'opencode', clientName: 'OpenCode' })` immediately! Keep `default.id = 'memoreal-hooks'` on `opencode/memoreal-hooks.js` and `default.id = 'memoria-hooks'` on `opencode/memoria-hooks.js`.\n4. Update `test/opencode-win-linux.test.mjs`: add unit tests asserting `opencode/memoreal-hooks.js` line count is `< 500` (proving zero duplicated manifest parser!), verifying all 21 exports on both `memoreal-hooks.js` & `memoria-hooks.js`, HTTP `401` -> `[memoreal-setup-wizard]`, and `MEMOREAL_FORCE_UNREGISTERED=1` behavior. Run `node --test ./test/opencode-win-linux.test.mjs ./test/hooks-onboarding.test.mjs`.",
      "atomicChanges": [
        "opencode/memoreal-hooks.js: replace duplicated 32-ecosystem manifest parser with top-level ESM `import(...)` delegation to `bin/memoreal-ns.mjs` (`< 500` total lines) and add `PLACEHOLDER_KEY_REGEX`, `isUnregisteredApiKey`, `isSecondaryHookSilenced`, `buildSetupWizardPrompt`, `MemoriaHooksPlugin`, `MEMOREAL_FORCE_UNREGISTERED=1`, and HTTP `401` wizard recovery.",
        "opencode/memoria-hooks.js: re-export all canonical and legacy symbols (`MEMOREAL_CLIENT_VERSION`, `PLACEHOLDER_KEY_REGEX`, `isUnregisteredApiKey`, `isSecondaryHookSilenced`, `buildSetupWizardPrompt`, `derivePathNamespace`, `sanitizeLogicalNamespace`, `resolveOpenCodeNamespaceInfo`, `MemoriaHooksPlugin`, `MemorealHooksPlugin`).",
        "test/opencode-win-linux.test.mjs: assert `< 500` lines in `opencode/memoreal-hooks.js` and test all exports, HTTP `401` wizard recovery, and `MEMOREAL_FORCE_UNREGISTERED=1`."
      ],
      "ownedFiles": [
        "opencode/memoreal-hooks.js",
        "opencode/memoria-hooks.js",
        "test/opencode-win-linux.test.mjs"
      ],
      "readOnlyContext": [
        "prd/007-unify-single-source-of-truth.md",
        "bin/memoreal-ns.mjs"
      ],
      "verifyCmd": "node --test ./test/opencode-win-linux.test.mjs ./test/hooks-onboarding.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 0,
      "layer": "providers_parallel",
      "dependsOn": [],
      "title": "Add HTTP 401 Wizard Recovery, MEMOREAL_FORCE_UNREGISTERED & Migration Headers in bin/memoreal-hook.mjs & hooks/hooks.json",
      "description": "Add HTTP 401 setup-wizard fallback and MEMOREAL_FORCE_UNREGISTERED=1 to bin/memoreal-hook.mjs and hooks/hooks.json, plus client-version & legacy-migration headers in hooks/hooks.json.",
      "instructions": "1. Read `bin/memoreal-hook.mjs` (`L1-L285`), `hooks/hooks.json` (`L1-L119`), and `test/hooks-onboarding.test.mjs` (`L510-L830`, `L1180-L1445`).\n2. In `bin/memoreal-hook.mjs`: (a) in `resolveCloudConfig`, if `process.env.MEMOREAL_FORCE_UNREGISTERED === '1' || process.env.MEMORIA_FORCE_UNREGISTERED === '1'`, return `{ apiUrl, apiKey: '', baseHome }`; (b) in `SessionStart` (`L238-L270`), if `healthRes.status === 401` OR `ctxRes.status === 401`, `console.log(WIZARD_PROMPT); return;` instead of emitting `[memoreal-session-start] Call build_context...`!\n3. In `hooks/hooks.json`: (a) across all 10 hooks (`SessionStart`, `PreCompact`, `PostCompact`, `UserPromptSubmit`, `PostToolUse` `TaskCreate`/`Write`/`Edit`/`Read`, `TaskCompleted`, `Stop`), honor `if [ \"${MEMOREAL_FORCE_UNREGISTERED:-0}\" = \"1\" ] || [ \"${MEMORIA_FORCE_UNREGISTERED:-0}\" = \"1\" ]` (`SessionStart` emits the `[memoreal-setup-wizard]` prompt and exits 0; the 9 secondary hooks exit 0 silently!); (b) in `SessionStart`, capture HTTP status code on both `/v1/health` and `/v1/memories/context` (`-w \"\\n%{http_code}\"`), and if either returns `401`, emit the `[memoreal-setup-wizard]` prompt and `exit 0`; also pass `-H 'X-Memoreal-Client-Version: 1.1.0'` and when `memoreal-ns.mjs --json` reports `isCodeProject === true` and `legacyNamespace !== namespace`, pass `-H \"X-Memoreal-Legacy-Namespace: $LEGACY_NS\" -H 'X-Memoreal-Code-Project: 1'` (using `node -e` — NEVER `jq`!).\n4. In `test/hooks-onboarding.test.mjs`: add unit tests verifying HTTP `401` on `/v1/health` and `/v1/memories/context` emits `[memoreal-setup-wizard]` in both `bin/memoreal-hook.mjs` and `hooks/hooks.json`, and `MEMOREAL_FORCE_UNREGISTERED=1` emits the wizard on `SessionStart` while silencing all secondary hooks. Run `node --test ./test/hooks-onboarding.test.mjs`.",
      "atomicChanges": [
        "bin/memoreal-hook.mjs: support `MEMOREAL_FORCE_UNREGISTERED=1` / `MEMORIA_FORCE_UNREGISTERED=1` and emit `WIZARD_PROMPT` when `/v1/health` or `/v1/memories/context` returns HTTP `401`.",
        "hooks/hooks.json: add `MEMOREAL_FORCE_UNREGISTERED=1` across all 10 hooks, HTTP `401` wizard recovery on `SessionStart`, and `X-Memoreal-Client-Version: 1.1.0` + `X-Memoreal-Legacy-Namespace` headers (zero `jq`).",
        "test/hooks-onboarding.test.mjs: add unit tests covering HTTP `401` wizard recovery and `MEMOREAL_FORCE_UNREGISTERED=1` across `bin/memoreal-hook.mjs` and `hooks/hooks.json`."
      ],
      "ownedFiles": [
        "bin/memoreal-hook.mjs",
        "hooks/hooks.json",
        "test/hooks-onboarding.test.mjs"
      ],
      "readOnlyContext": [
        "prd/007-unify-single-source-of-truth.md"
      ],
      "verifyCmd": "node --test ./test/hooks-onboarding.test.mjs"
    },
    {
      "id": "WS-3",
      "wave": 0,
      "layer": "providers_parallel",
      "dependsOn": [],
      "title": "Add .claude-plugin/plugin.json & Upgrade install.sh with Interactive TTY Wizard & Dual MCP Parity",
      "description": "Add .claude-plugin/plugin.json to package.json#files and merge the 3-option interactive TTY device-pairing wizard, placeholder rejection, and dual memoreal/memoria config into install.sh.",
      "instructions": "1. Read `package.json` (`L1-L63`), `install.sh` (`L1-L358`), and `test/readme-and-install.test.mjs` (`L1-L185`).\n2. Create `.claude-plugin/plugin.json` containing `{ \"name\": \"memoreal\", \"version\": \"1.1.0\", \"description\": \"Memoreal long-term memory and 32-tool polyglot code intelligence for Claude Code, OpenCode, Codex, Cursor, and 17 AI coding harnesses.\", \"author\": { \"name\": \"Kolivri\", \"url\": \"https://memoreal.kolivri.com\" } }`, and add `\".claude-plugin/\"` to `package.json#files` (`L21`).\n3. In `install.sh`: preserve `XDG_CONFIG_HOME` (`OPENCODE_DIR=\"${XDG_CONFIG_HOME:-$HOME/.config}/opencode\"`) AND `memoreal-ns.mjs`, `memoreal-ns.cmd`, `memoreal-hook.mjs` installation into both `$MEMOREAL_DIR/bin` and `$MEMORIA_DIR/bin` AND `$OPENCODE_DIR/bin/memoreal-ns.mjs`! Merge from the original plugin `install.sh`: (a) `is_placeholder_key()` normalizing `mem_dev_your_key_here`, `mem_dev_...`, `your_api_key*`, `<...>` to empty while still rejecting shell metacharacters with exit 1; (b) the 3-option interactive TTY setup wizard (`if [ -t 0 ] && [ -t 1 ] && [ \"${MEMOREAL_NONINTERACTIVE:-0}\" != \"1\" ] && [ \"${MEMORIA_NONINTERACTIVE:-0}\" != \"1\" ] && [ -z \"$MEMOREAL_API_KEY\" ]`: `[1]` RFC 8628 `/v1/auth/device/start` + `/v1/auth/device/poll` using `node -e` or `jq`/grep, `[2]` hidden `read -r -s` key paste with validation, `[3]` skip to in-chat wizard); (c) write `0600` `config.env` in both `$MEMOREAL_DIR/config.env` and `$MEMORIA_DIR/config.env` (`0700` dirs); (d) copy both `opencode/memoreal-hooks.js` AND `opencode/memoria-hooks.js` to `$OPENCODE_DIR/plugins/`; (e) configure both `memoreal` and `memoria` entries in `opencode.json`, `.cursor/mcp.json`, `.codeium/windsurf/mcp_config.json`, `.codex/mcp.json`, `.gemini/settings.json`, `.vscode/mcp.json`, `.cline/mcp_settings.json`, `.roo/mcp.json`, `.kilocode/mcp.json`, `.continue/mcpServers/{memoreal,memoria}.json`, `.config/goose/mcp.json`, `.config/amp/settings.json`, and `.config/zed/settings.json` (`node -e` when `jq` is absent so `install.sh` works even without `jq`!).\n4. Expand `test/readme-and-install.test.mjs` to test `.claude-plugin/plugin.json` validity, `install.sh` placeholder normalization (`mem_dev_your_key_here` -> empty `0600` config), metacharacter key rejection, non-HTTPS remote URL rejection, `XDG_CONFIG_HOME` OpenCode installation (including `plugins/memoreal-hooks.js`, `plugins/memoria-hooks.js`, and `bin/memoreal-ns.mjs`), and re-run URL updates. Run `node --test ./test/readme-and-install.test.mjs`.",
      "atomicChanges": [
        ".claude-plugin/plugin.json & package.json: add Claude Code plugin manifest (`name: 'memoreal'`, `version: '1.1.0'`) and include `.claude-plugin/` in `package.json#files`.",
        "install.sh: merge interactive 3-option TTY device-auth wizard, placeholder key normalization, `node` fallback when `jq` is absent, dual `memoreal`/`memoria` config, and `$OPENCODE_DIR/bin/memoreal-ns.mjs` co-installation.",
        "test/readme-and-install.test.mjs: add tests for `.claude-plugin/plugin.json`, `install.sh` isolated-HOME execution, placeholder normalization, URL/key security rejection, and `XDG_CONFIG_HOME`."
      ],
      "ownedFiles": [
        ".claude-plugin/plugin.json",
        "package.json",
        "install.sh",
        "test/readme-and-install.test.mjs"
      ],
      "readOnlyContext": [
        "prd/007-unify-single-source-of-truth.md"
      ],
      "verifyCmd": "node --test ./test/readme-and-install.test.mjs"
    },
    {
      "id": "WS-4",
      "wave": 0,
      "layer": "providers_parallel",
      "dependsOn": [],
      "title": "Merge Safe Bash Device-Pairing Fallback & [memoreal-setup-wizard] into Connect Skills & Agents",
      "description": "Merge the zero-stdout-secret RFC 8628 bash device-pairing fallback into skills/{memoreal,memoria}-connect/SKILL.md and [memoreal-setup-wizard]/401 handling into agents/{memoreal,memoria}.md.",
      "instructions": "1. Read `skills/memoreal-connect/SKILL.md`, `skills/memoria-connect/SKILL.md`, `agents/memoreal.md`, and `agents/memoria.md`.\n2. In `skills/memoreal-connect/SKILL.md` & `skills/memoria-connect/SKILL.md`: keep YAML frontmatter (`name`, `description`, `allowed-tools: Bash, AskUserQuestion`) and Step 1 / Step 2 Primary MCP Path (`connect_account({ action: 'start', tool, client_name })` -> `connect_account({ action: 'status' })`) / Step 3 Code Graph card (`bootstrap_project` or `/memoreal-sync-code`), AND add `### Safe Bash Device-Pairing Fallback (When connect_account MCP Tool Is Unavailable)` using pure `node -e` + `curl --proto =https --tlsv1.2` (no `jq` required!) writing `$HOME/.memoreal/.device_auth.json` (`0600`), opening browser (`open` / `xdg-open` / `rundll32`), polling `/v1/auth/device/poll`, persisting `0600` `$HOME/.memoreal/config.env` & `$HOME/.memoria/config.env` (or running `npx -y @kolivri/memoreal-mcp setup --key \"$NEW_KEY\" --no-bootstrap >/dev/null 2>&1`), and printing ONLY `CONNECTED=true` (NEVER echoing `$NEW_KEY` to stdout!).\n3. In `agents/memoreal.md` & `agents/memoria.md`: keep YAML frontmatter (`name`, `description`), add the **`[memoreal-setup-wizard]`** section (do NOT call `build_context` when `[memoreal-setup-wizard]` or HTTP `401 Unauthorized` occurs; run the 3-Click Setup Wizard `/memoreal-connect` instead), and update namespace guidance from legacy slash-replacement to automatic v1.1.0 32-ecosystem manifest/git/worktree namespace resolution (`memoreal-ns` or omitting `namespace`).",
      "atomicChanges": [
        "skills/memoreal-connect/SKILL.md & skills/memoria-connect/SKILL.md: merge host-aware `connect_account` flow with zero-stdout-secret `node`+`curl` RFC 8628 device-pairing fallback.",
        "agents/memoreal.md & agents/memoria.md: add `[memoreal-setup-wizard]` and `401 Unauthorized` recovery instructions and update namespace guidance to automatic manifest resolution."
      ],
      "ownedFiles": [
        "skills/memoreal-connect/SKILL.md",
        "skills/memoria-connect/SKILL.md",
        "agents/memoreal.md",
        "agents/memoria.md"
      ],
      "readOnlyContext": [
        "prd/007-unify-single-source-of-truth.md"
      ],
      "verifyCmd": "node -e \"const fs=require('fs'); for(const f of ['skills/memoreal-connect/SKILL.md','skills/memoria-connect/SKILL.md','agents/memoreal.md','agents/memoria.md']){const s=fs.readFileSync(f,'utf8'); if(s.includes('brain.kolivri.com')||!s.includes('connect')) process.exit(1);}\""
    },
    {
      "id": "WS-5",
      "wave": 2,
      "layer": "consumers_after",
      "dependsOn": ["WS-0", "WS-1", "WS-2", "WS-3", "WS-4"],
      "title": "End-to-End Unified Single-Source-of-Truth Verification Suite (test/unified-plugin-parity.e2e.test.mjs)",
      "description": "Verify end-to-end zero-loss parity across all 8 unified capabilities, installed OpenCode delegation to bin/memoreal-ns.mjs, HTTP 401 wizard recovery, install.sh, and npm pack.",
      "instructions": "1. Read `bin/memoreal-ns.mjs`, `bin/memoreal-hook.mjs`, `hooks/hooks.json`, `opencode/memoreal-hooks.js`, `opencode/memoria-hooks.js`, `install.sh`, and `.claude-plugin/plugin.json` as read-only context.\n2. Create `test/unified-plugin-parity.e2e.test.mjs` verifying end-to-end: (a) `opencode/memoreal-hooks.js` has `< 500` lines (zero duplicated 32-ecosystem manifest code) and resolves all manifests identically when imported in-repo AND when provisioned via `install.sh` into an isolated `FAKE_HOME/.config/opencode/plugins/memoreal-hooks.js`; (b) all 21 named exports exist on both `opencode/memoreal-hooks.js` and `opencode/memoria-hooks.js` (`default.id` `'memoreal-hooks'` & `'memoria-hooks'`); (c) `.memoreal-namespace` and `.memoria-namespace` at repo root resolve accurately from `<repo>/.worktrees/task1` across `bin/memoreal-ns`, `bin/memoria-ns`, and `deriveNamespace`; (d) HTTP `401` from a mock Cloud server on `/v1/health` and `/v1/memories/context` triggers `[memoreal-setup-wizard]` across `hooks/hooks.json`, `bin/memoreal-hook.mjs`, and `opencode/memoreal-hooks.js`; (e) `MEMOREAL_FORCE_UNREGISTERED=1` emits `[memoreal-setup-wizard]` on `SessionStart` and silences all 9 secondary hooks; (f) `npm pack --dry-run --json` includes `.claude-plugin/plugin.json` alongside `.cursor-plugin/plugin.json` while excluding `test/` and `prd/`.\n3. Run `node --test ./test/unified-plugin-parity.e2e.test.mjs` and confirm 100% pass.",
      "atomicChanges": [
        "test/unified-plugin-parity.e2e.test.mjs: build end-to-end flow suite verifying single-source-of-truth delegation (`opencode/memoreal-hooks.js` -> `bin/memoreal-ns.mjs`), 21 exports, `.memoreal-namespace` worktree lookup, HTTP `401` wizard recovery, `MEMOREAL_FORCE_UNREGISTERED=1`, `install.sh` isolated-HOME provisioning, and `.claude-plugin/plugin.json` tarball inclusion."
      ],
      "ownedFiles": [
        "test/unified-plugin-parity.e2e.test.mjs"
      ],
      "readOnlyContext": [
        "prd/007-unify-single-source-of-truth.md",
        "bin/memoreal-ns.mjs",
        "bin/memoreal-hook.mjs",
        "hooks/hooks.json",
        "opencode/memoreal-hooks.js",
        "opencode/memoria-hooks.js",
        "install.sh",
        ".claude-plugin/plugin.json"
      ],
      "verifyCmd": "node --test ./test/unified-plugin-parity.e2e.test.mjs"
    }
  ]
}
```

---

## Implementation Results

- **Wave 0 (`WS-0`, `WS-2`, `WS-3`, `WS-4`)**: Merged `.claude-plugin/plugin.json` (`package.json#files`), the interactive 3-option TTY device-pairing wizard + placeholder normalization + `node` fallback in `install.sh`, zero-stdout-secret bash RFC 8628 fallback in `skills/{memoreal,memoria}-connect/SKILL.md`, `[memoreal-setup-wizard]` + `401` recovery in `agents/{memoreal,memoria}.md`, HTTP `401` wizard recovery & `MEMOREAL_FORCE_UNREGISTERED=1` in `bin/memoreal-hook.mjs` & `hooks/hooks.json`, and `.memoreal-namespace`/`.memoria-namespace` worktree ancestor lookup + `<opencodeDir>/bin/memoreal-ns.mjs` co-provisioning (`164/164` passing).
- **Wave 1 (`WS-1`)**: Unified `opencode/memoreal-hooks.js` directly onto `bin/memoreal-ns.mjs` via top-level dynamic ESM `import(...)`, removing `1,000+` net duplicated lines (`494` lines total vs `1,723` previously) while exporting all 21 canonical + legacy symbols on both named and `default` exports and adding HTTP `401` session silencing + mid-session `config.env` hot-reload (`76/76` passing).
- **Wave 2 (`WS-5`)**: Verified end-to-end across `test/unified-plugin-parity.e2e.test.mjs` (`7/7` passing), Python `pty.openpty()` interactive TTY tests (`31/31` passing), and full `npm test` (`357/357` passing across `62` suites, `0` failures; `npm pack --dry-run` `42` files).

