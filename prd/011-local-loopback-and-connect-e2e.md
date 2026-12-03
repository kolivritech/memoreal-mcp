# 011 — Local-Only Loopback Engine Mode (`MEMOREAL_LOCAL_ONLY=1`), `mcp.memoreal.kolivri.com` Normalization, Supply-Chain Hardening & End-to-End Connect Suite

Today: 2026-12-02

## Pre-Design Checkpoint

1. **Files, schemas & package contracts verified**:
   - `src/config-store.mjs#normalizeApiUrl` (`L191-L214`), `readSavedMemorealConfig` (`L236-L291`), `resolveEffectiveApiUrl` (`L328-L359`), and `configureDetectedIdes` (`L437-L905`) verified by direct file read.
   - `src/server.mjs#requireApiKey` (`L90-L99`) and `forwardCloudRpc` (`L101-L171`), `src/wizard.mjs#createConnectWizardController` (`L196-L350`), `opencode/memoreal-hooks.js#resolveCloudConfig` (`L156-L263`, currently `494` lines — bounded by `test/unified-plugin-parity.e2e.test.mjs:66` `< 500` lines), and `bin/memoreal-hook.mjs#runHook` (`L196-L287`) verified.
   - Zero npm dependencies added (`package.json` remains 100% pure Node 20 built-ins); `0` database tables/columns changed (`0` fields changed).
2. **States and constraints verified**:
   - `test/connect-wizard.test.mjs:368-395` uses `MEMOREAL_API_URL=http://127.0.0.1:<port>` with `MEMOREAL_API_KEY=""` (without `MEMOREAL_LOCAL_ONLY=1`) to test unauthenticated Cloud wizard behavior; scoping keyless local-engine mode strictly to `MEMOREAL_LOCAL_ONLY=1` / `MEMORIA_LOCAL_ONLY=1` preserves 100% of mock Cloud tests.
   - `test/readme-and-install.test.mjs:92-93,109` requires zero personal email/phone strings and preserves the `MEMOREAL_URL` default line in `install.sh`.
3. **Every referenced function behaves as claimed**: Verified across `src/config-store.mjs`, `src/server.mjs`, `src/wizard.mjs`, `opencode/memoreal-hooks.js`, `bin/memoreal-hook.mjs`, and `install.sh`.
4. **Concrete `file#symbol` references**: Companion turnkey instructions are specified in `prd/011-local-loopback-and-connect-e2e/part-1.md`.
5. **Complete lifecycle traced end-to-end**:
   - Local founder mode (`install.sh --local` or `MEMOREAL_LOCAL_ONLY=1` in `config.env`) -> `resolveEffectiveApiUrl` (`http://127.0.0.1:3000`) -> `memoreal-hooks.js`, `memoreal-hook.mjs`, and `src/server.mjs` connect directly to local Rust `memoria-server` without `Authorization` header or `"sign in"` wizard, and subsequent `install.sh` / `configureDetectedIdes` runs preserve local `memoria` entries.
   - Cloud mode (`https://mcp.memoreal.kolivri.com` or `https://memoreal.kolivri.com`) -> `normalizeApiUrl` strips `/v1/mcp` and `/mcp` -> 3-click `connect_account` device pairing -> `0600` credential persistence + hot reload.
6. **Callers and consumers checked**: Verified `opencode/memoria-hooks.js` re-exports `opencode/memoreal-hooks.js`, `test/hooks-onboarding.test.mjs`, `test/config-store.test.mjs`, `test/connect-wizard.test.mjs`, and `test/unified-plugin-parity.e2e.test.mjs`.

### Problem Solver Decision Record
- **Broken Assumption & Escape Altitude**: Shattered the assumption that every empty-API-key configuration is an unregistered Cloud user (`L8` Trust/Mode Boundary). Local Rust `memoria-server` (`127.0.0.1:3000`) requires zero auth, while mock Cloud tests also bind `127.0.0.1:<ephemeral>`.
- **Concept-Tree Occam Prune**: Pruned runtime HTTP probing to guess whether a loopback server is local Rust vs Cloud mock (extra RTTs, race conditions).
- **Unified Concept Set (Speed & Reliability)**: Explicit `MEMOREAL_LOCAL_ONLY=1` (`isLocalOnlyMode`) mode invariant + canonical `/mcp` & `/v1/mcp` URL normalization (`normalizeApiUrl`) + non-clobbering `memoria` local-entry preservation in `configureDetectedIdes` and `install.sh`.
- **Rejected Epicycle & Solution Occam Delta**: Rejected multi-step daemon discovery; `0` new runtime modules, `0` npm packages (`+2` standard GitHub security metadata files `SECURITY.md` & `.github/dependabot.yml` + `+1` E2E test file).
- **Chosen Mechanism**: Rung 1/3 deterministic `isLocalOnlyMode` boolean gate + SHA-pinned GitHub Actions (`actions/checkout@11d5960a326750d5838078e36cf38b85af677262`, `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020`).
- **Codebase Consolidation**: Centralizes `DEFAULT_LOCAL_API_URL`, `isLocalLoopbackUrl`, and `isLocalOnlyMode` in `src/config-store.mjs` while keeping `opencode/memoreal-hooks.js` self-contained under `500` lines.
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/config-store.test.mjs ./test/hooks-onboarding.test.mjs ./test/readme-and-install.test.mjs ./test/local-mode-and-connect.e2e.test.mjs`
  - Invariant Assertion: With `MEMOREAL_LOCAL_ONLY=1`, stdio MCP tools and OpenCode/Claude hooks execute against local `127.0.0.1` with zero API key and zero sign-in prompts, re-running `install.sh` preserves local mode, `mcp.memoreal.kolivri.com` normalizes cleanly, and `npm test` passes `100%`.
  - Regression Suite: `npm test`

## Questions & Answers
- **Q1: Why gate keyless loopback execution on `MEMOREAL_LOCAL_ONLY=1` instead of any `127.0.0.1` URL?**
  - **A1**: Cloud E2E tests (`test/connect-wizard.test.mjs`) run local mock Cloud servers on `http://127.0.0.1:<port>` to test 401/unregistered onboarding flows; an explicit `MEMOREAL_LOCAL_ONLY=1` flag (`install.sh --local`) guarantees zero ambiguity between local Rust engine mode and Cloud auth testing.

## Verification Criteria
1. `MEMOREAL_LOCAL_ONLY=1` (`install.sh --local`) runs `src/server.mjs`, `opencode/memoreal-hooks.js` (`< 500` lines), and `bin/memoreal-hook.mjs` against `http://127.0.0.1:3000` with zero API key and zero sign-in wizard prompts, and survives subsequent `install.sh` / `configureDetectedIdes` runs without clobbering.
2. `normalizeApiUrl` normalizes `https://mcp.memoreal.kolivri.com`, `https://mcp.memoreal.kolivri.com/mcp`, and `https://mcp.memoreal.kolivri.com/v1/mcp` cleanly.
3. `SECURITY.md`, `.github/dependabot.yml`, and SHA-pinned `.github/workflows/ci.yml` pass validation, and `npm test` passes with `0` failures.

## Workstream Manifest

```json
{
  "prdId": "011-local-loopback-and-connect-e2e",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-local-loopback-and-connect-e2e",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "interfaces_first",
      "dependsOn": [],
      "title": "Local-only mode helpers, mcp.memoreal.kolivri.com normalization & non-clobbering IDE configurer",
      "description": "Export DEFAULT_LOCAL_API_URL, isLocalLoopbackUrl, and isLocalOnlyMode in src/config-store.mjs, normalize /mcp + /v1/mcp URLs, and preserve local memoria IDE entries.",
      "atomicChanges": [
        "src/config-store.mjs: export `DEFAULT_LOCAL_API_URL`, `isLocalLoopbackUrl(raw)`, and `isLocalOnlyMode(options)` and strip `/mcp` + `/v1/mcp` in `normalizeApiUrl` (`L191-L359`).",
        "src/config-store.mjs: preserve local loopback `memoria` entries in `configureDetectedIdes` (`L487-L845`) when configuring Cloud `memoreal`.",
        "test/config-store.test.mjs: add unit tests for `mcp.memoreal.kolivri.com` normalization, `isLocalOnlyMode`, `isLocalLoopbackUrl`, and local `memoria` preservation."
      ],
      "ownedFiles": [
        "src/config-store.mjs",
        "test/config-store.test.mjs"
      ],
      "readOnlyContext": [
        "prd/011-local-loopback-and-connect-e2e.md",
        "prd/011-local-loopback-and-connect-e2e/part-1.md"
      ],
      "verifyCmd": "node --test ./test/config-store.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0"],
      "title": "Keyless local-only execution across hooks/hooks.json, wizard.mjs, memoreal-hooks.js & memoreal-hook.mjs",
      "description": "Enable zero-key local-engine execution, MEMOREAL_LOCAL_ONLY=0 override, and /mcp normalization across Claude/OpenCode hooks and CLI setup --local.",
      "atomicChanges": [
        "hooks/hooks.json: honor `MEMOREAL_LOCAL_ONLY` (`1|true` vs `0|false` env override) across `SessionStart` and all 9 secondary hooks (`L9-L113`) and strip `/mcp` + `/v1/mcp`.",
        "src/wizard.mjs: support `setup --local` in `runCliSetupWizard` (`L671-L815`) and `already_connected` in `handleConnectAccount` (`L265-L280`).",
        "opencode/memoreal-hooks.js: honor `MEMOREAL_LOCAL_ONLY=0` env override, strip `/mcp`, and include `localOnly` in `sessionStartContextCache` key (`< 500` lines).",
        "bin/memoreal-hook.mjs: honor `MEMOREAL_LOCAL_ONLY=0` env override and strip `/mcp` + `/v1/mcp` in `resolveCloudConfig` (`L46-L235`).",
        "test/hooks-onboarding.test.mjs: add unit tests verifying `hooks/hooks.json` local mode, `MEMOREAL_LOCAL_ONLY=0` override, `/mcp` stripping, and hot-reload."
      ],
      "ownedFiles": [
        "hooks/hooks.json",
        "src/wizard.mjs",
        "opencode/memoreal-hooks.js",
        "bin/memoreal-hook.mjs",
        "test/hooks-onboarding.test.mjs"
      ],
      "readOnlyContext": [
        "prd/011-local-loopback-and-connect-e2e.md",
        "prd/011-local-loopback-and-connect-e2e/part-1.md",
        "src/config-store.mjs",
        "src/server.mjs",
        "test/unified-plugin-parity.e2e.test.mjs"
      ],
      "verifyCmd": "node --test ./test/hooks-onboarding.test.mjs ./test/unified-plugin-parity.e2e.test.mjs ./test/wizard-unit.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0"],
      "title": "install.sh --local preservation & HOL supply-chain hardening (SECURITY.md, dependabot.yml, SHA-pinned CI)",
      "description": "Support --local and MEMOREAL_LOCAL_ONLY=1 preservation in install.sh and add SECURITY.md, dependabot.yml, and SHA-pinned CI Actions.",
      "atomicChanges": [
        "install.sh: support `--local` and preserve existing `MEMOREAL_LOCAL_ONLY=1` (`http://127.0.0.1:3000/v1/mcp`) while keeping default Cloud `MEMOREAL_URL` line intact.",
        "SECURITY.md: add repository security policy with GitHub Private Vulnerability Reporting link and zero personal PII.",
        ".github/dependabot.yml: add Dependabot v2 weekly schedule for `github-actions` and `npm`.",
        ".github/workflows/ci.yml: pin `actions/checkout` and `actions/setup-node` to verified 40-character commit SHAs.",
        "test/readme-and-install.test.mjs: add unit tests verifying `install.sh --local`, re-run preservation, `SECURITY.md`, `dependabot.yml`, and SHA-pinned `ci.yml`."
      ],
      "ownedFiles": [
        "install.sh",
        "SECURITY.md",
        ".github/dependabot.yml",
        ".github/workflows/ci.yml",
        "test/readme-and-install.test.mjs"
      ],
      "readOnlyContext": [
        "prd/011-local-loopback-and-connect-e2e.md",
        "prd/011-local-loopback-and-connect-e2e/part-1.md"
      ],
      "verifyCmd": "node --test ./test/readme-and-install.test.mjs"
    },
    {
      "id": "WS-3",
      "wave": 2,
      "layer": "consumers_after",
      "dependsOn": ["WS-1", "WS-2"],
      "title": "End-to-end local-only engine mode, non-clobbering setup, mcp.memoreal.kolivri.com & 3-click connect suite",
      "description": "Add test/local-mode-and-connect.e2e.test.mjs exercising install.sh --local, stdio keyless local RPC, hooks, Cloud 3-click pairing, and mcp.memoreal.kolivri.com normalization.",
      "atomicChanges": [
        "test/local-mode-and-connect.e2e.test.mjs: add end-to-end flow test covering `install.sh --local` + re-run preservation, stdio MCP keyless local calls, OpenCode/Claude hooks, Cloud 3-click device pairing hot-reload, and `mcp.memoreal.kolivri.com` normalization.",
        "test/connect-wizard.test.mjs: set and restore `process.env.MEMOREAL_HOME = tempHooksHome` in subtest 5 (`L877-L925`) so real host `~/.memoreal/config.env` never leaks into unregistered hook assertions."
      ],
      "ownedFiles": [
        "test/local-mode-and-connect.e2e.test.mjs",
        "test/connect-wizard.test.mjs"
      ],
      "readOnlyContext": [
        "prd/011-local-loopback-and-connect-e2e.md",
        "prd/011-local-loopback-and-connect-e2e/part-1.md",
        "src/config-store.mjs",
        "src/server.mjs",
        "src/wizard.mjs",
        "opencode/memoreal-hooks.js",
        "bin/memoreal-hook.mjs"
      ],
      "verifyCmd": "node --test ./test/local-mode-and-connect.e2e.test.mjs ./test/connect-wizard.test.mjs"
    }
  ]
}
```

## Implementation Results

- **Status**: Completed (`WS-0`..`WS-3`).
- **Deviations**:
  - Added `resources/templates/list` JSON-RPC handler (`{ resourceTemplates: [] }`) in `src/server.mjs` after auditing `@modelcontextprotocol/sdk` v1.32.2 `listResourceTemplates()` behavior.
  - Updated `hooks/hooks.json` across `SessionStart` and all 9 secondary hooks alongside `opencode/memoreal-hooks.js` (`492` lines `< 500`) and `bin/memoreal-hook.mjs` (`fs.realpathSync` macOS symlink guard), added `setup --local` to `src/wizard.mjs`, and guarded `install.sh` Cloud mode against clobbering existing local `memoria` entries.
- **Test Results**:
  - `WS-0` (`test/config-store.test.mjs`): `63/63` passing.
  - `WS-1` (`test/hooks-onboarding.test.mjs`, `test/unified-plugin-parity.e2e.test.mjs`, `test/wizard-unit.test.mjs`): `100/100` passing.
  - `WS-2` (`test/readme-and-install.test.mjs`): `39/39` passing.
  - `WS-3` (`test/local-mode-and-connect.e2e.test.mjs`, `test/connect-wizard.test.mjs`): `12/12` passing.
  - Full repository suite (`npm test`): `421/421` passing (`0` failures, `0` skips).
