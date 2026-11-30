# 010 — Agent Amnesia Audit CLI (`memoreal-mcp audit`), GitHub PR Guard Action (`action.yml`) & IDE Marketplace Assets (`llms-install.md`, `assets/logo-400.png`)

Today: 2026-11-30
**Status**: Approved Architecture & Workstream Manifest
**Repository**: `memoria-mcp` (`@kolivri/memoreal-mcp`)
**Worktree**: `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-audit-and-pr-guard`
**Branch**: `feat/audit-and-pr-guard`

---

## Pre-Design Checkpoint

1. **Files, schemas & package contracts verified**:
   - `package.json` (`lines 1-34`): `"type": "module"`, `"bin": { "memoreal-mcp": "src/server.mjs", "memoria-mcp": "src/server.mjs" }`, zero runtime dependencies (`dependencies` omitted — 100% Node built-ins).
   - `src/server.mjs` (`lines 736-778`): dispatches CLI subcommands (`--help`, `--version`, `setup`/`login`/`init`, default stdio server).
   - `cline/mcp-marketplace` upstream spec verified: requires `llms-install.md` (agent-guided setup) and a `400x400` PNG icon (`assets/logo-400.png`).
2. **Security & privacy constraints verified**:
   - Zero new npm dependencies; zero personal email or WhatsApp contact strings in `README.md` or manifests (`test/readme-and-install.test.mjs` invariant preserved).
   - `src/audit.mjs` uses `execFileSync('git', ...)` (array args, zero shell interpolation) and works offline with zero API key.
   - `src/pr-guard.mjs` uses `AbortSignal.timeout`, never logs `MEMOREAL_API_KEY` or `GITHUB_TOKEN`, degrades cleanly to local symbol/diff risk analysis on forked PRs without secrets, and updates a single `<!-- memoreal-pr-guard -->` comment idempotently.
3. **Referenced functions verified**: Verified `resolveProjectNamespaceInfo` (`bin/memoreal-ns.mjs`), `runCliSetupWizard` (`src/wizard.mjs`), and CLI dispatch in `src/server.mjs:736-778`.
4. **Concrete `file#symbol` references**: Every workstream specifies exact module paths, exported functions, and CLI flags.
5. **Complete lifecycle traced end-to-end**:
   - Wave 0 builds `src/audit.mjs`, `src/pr-guard.mjs` + `bin/memoreal-pr-guard.mjs` + `action.yml`, and `llms-install.md` + `assets/logo-400.png` in parallel with unit tests; Wave 1 wires `audit` & `pr-guard` into `src/server.mjs` + `package.json` + `README.md` and runs E2E CLI + mock GitHub/Memoreal HTTP server tests.
6. **Callers & consumers checked**: Existing `setup`/`--version`/stdio MCP flows in `src/server.mjs` and `npm pack` checks in `test/unified-plugin-parity.e2e.test.mjs` remain 100% intact.

---

### Problem Solver Decision Record

- **Broken Assumption & Escape Altitude**: Instead of maintaining separate repos for a CLI diagnostic tool, a GitHub Action, and Cline marketplace install docs, hosting `audit`, `action.yml` (`uses: kolivritech/memoreal-mcp@main`), `llms-install.md`, and `assets/logo-400.png` inside `@kolivri/memoreal-mcp` (`L8` Single-Artifact Distribution) eliminates multi-repo drift and gives every GitHub star/backlink to one canonical repository.
- **Concept-Tree Occam Prune**: Pruned external AST/PNG/HTTP packages in favor of pure Node 20 built-ins (`node:fs`, `node:child_process`, `node:zlib`, `fetch`).
- **Unified Concept Set (Speed & Reliability)**: Single zero-dependency ESM package serving MCP stdio, `setup`, `audit`, and GitHub Action `pr-guard`.
- **Rejected Epicycle & Solution Occam Delta**: $\Delta\text{repos} = 0$, $\Delta\text{npm dependencies} = 0$.
- **Chosen Mechanism**: Rung 1/2 deterministic static rule/diff analyzers + idempotent GitHub comment upsert + IEEE 802.3 CRC32 PNG generator.
- **Codebase Consolidation**: Reuses `resolveProjectNamespaceInfo` (`bin/memoreal-ns.mjs`) for canonical project namespace resolution in both `audit` and `pr-guard`.
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/audit.test.mjs ./test/pr-guard.test.mjs ./test/marketplace-assets.test.mjs ./test/audit-and-pr-guard.e2e.test.mjs`
  - Invariant Assertion: `audit` scores unconfigured drifting repos vs configured repos deterministically (`--json` + human scorecard), `pr-guard` upserts `<!-- memoreal-pr-guard -->` comments without duplicating, `assets/logo-400.png` is a valid `400x400` PNG, and `npm test` passes (`0` failures).
  - Regression Suite: `npm test`

---

## Questions & Answers

- **Q1: How should `memoreal-pr-guard` behave on forked pull requests where `MEMOREAL_API_KEY` is unavailable?**
  - **A1**: Fall back deterministically to `analyzeDiffLocally(diffText)` (changed file count, line churn, touched symbol names, risk tier) so public open-source repos get immediate blast-radius PR comments even without secrets.

---

## Verification Criteria

1. `node ./src/server.mjs audit [dir]` and `node ./src/server.mjs audit --json [dir]` run offline in `<500 ms` with deterministic `compactionSurvivalScore` (`0–100`) and `grade` (`A`–`F`).
2. `action.yml` and `bin/memoreal-pr-guard.mjs` execute on Node 20, query `/v1/mcp` when `MEMOREAL_API_KEY` is present (or fall back locally), and idempotently create/update one `<!-- memoreal-pr-guard -->` PR comment.
3. `assets/logo-400.png` (`400x400` PNG) and `llms-install.md` exist and validate cleanly, and `npm test` passes (`0` failures).

---

## Workstream Manifest

```json
{
  "prdId": "010-audit-cli-pr-guard-and-marketplace-assets",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-audit-and-pr-guard",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "providers_parallel",
      "dependsOn": [],
      "title": "Implement Agent Amnesia & Rule-Rot Scanner (src/audit.mjs & test/audit.test.mjs)",
      "description": "Implement zero-dependency repository instruction & MCP config scanner (auditProjectMemory, formatAuditReport, runCliAudit) with unit tests.",
      "instructions": "1. Read `bin/memoreal-ns.mjs` (`L1-L80`) and `src/wizard.mjs` (`L1-L60`) for style context.\n2. Create `src/audit.mjs` using only Node built-ins (`node:fs`, `node:path`, `node:child_process`) and `resolveProjectNamespaceInfo` from `../bin/memoreal-ns.mjs`:\n   - Export `INSTRUCTION_CANDIDATES = ['CLAUDE.md', 'AGENTS.md', '.cursorrules', '.windsurfrules', '.clinerules', '.roorules', '.github/copilot-instructions.md', 'CONVENTIONS.md', '.aider.conf.yml']` plus `.cursor/rules/*.mdc` files if `.cursor/rules` directory exists, and `MCP_CONFIG_CANDIDATES = ['.mcp.json', 'mcp.json', '.cursor/mcp.json', '.vscode/mcp.json', 'opencode.json']`.\n   - Export `auditProjectMemory({ projectDir = process.cwd(), runGit = true } = {})`: scan existing instruction files (`filesFound: [{ relPath, bytes, estimatedTokens }]` where `estimatedTokens = Math.ceil(content.length / 4)`), compute `totalTokensPerTurn`, detect `hasMemorealConfigured` (true if any MCP config or instruction file references `@kolivri/memoreal-mcp`, `memoreal.kolivri.com`, or `<!-- memoreal:start -->`), detect `contradictions` (array of strings when across files or lines the repo pins conflicting major versions of `node`, `postgres`/`postgresql`, `python`, `react`, `next`, or `tailwind`, e.g. `Postgres 14` vs `Postgres 16`, OR contains opposing `never use <term>` vs `always use <term>` directives), compute `staleMarkers` (count of `TODO`, `FIXME`, `DEPRECATED`, `OUTDATED` in instruction files), compute `harnessDriftCount` (number of distinct instruction surfaces found), optionally count `recentRevertCommits` via `execFileSync('git', ['log', '-n', '50', '--oneline', '--grep=revert', '-i'], { cwd: rootDir, timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] })` wrapped in `try/catch`, and compute `compactionSurvivalScore` (`0..100`: start `100`, subtract `35` if `!hasMemorealConfigured`, subtract `Math.min(25, Math.floor(totalTokensPerTurn / 300) * 5)` when `!hasMemorealConfigured`, subtract `Math.min(24, contradictions.length * 12)`, subtract `Math.min(15, !hasMemorealConfigured && harnessDriftCount > 1 ? (harnessDriftCount - 1) * 5 : 0)`, subtract `Math.min(10, staleMarkers * 2 + recentRevertCommits * 2)`, clamped `0..100`) and `grade` (`>=85` `'A'`, `>=70` `'B'`, `>=55` `'C'`, `>=40` `'D'`, else `'F'`), plus `namespace` from `resolveProjectNamespaceInfo(rootDir).namespace`.\n   - Export `formatAuditReport(report)` returning a crisp shareable ASCII scorecard showing Project Namespace, Compaction Survival Score (`XX/100 · Grade X`), Static Prompt Token Tax (`X tokens/turn`), Harness Drift, Contradictions, and `Fix in 15s -> npx -y @kolivri/memoreal-mcp setup` when `!report.hasMemorealConfigured`.\n   - Export `async function runCliAudit({ argv = [], stdout = console.log } = {})`: support `--json` and positional `[dir]`, printing `JSON.stringify(report, null, 2)` when `--json` is passed or `formatAuditReport(report)` otherwise, returning `{ ok: true, report }`.\n3. Create `test/audit.test.mjs` testing: (a) drifting unconfigured repo with `CLAUDE.md` (`PostgreSQL 14`, `never use yarn`) + `.cursorrules` (`PostgreSQL 16`, `always use yarn`) + large token count -> detects version & directive contradictions, `hasMemorealConfigured === false`, low score, CTA present; (b) Memoreal-configured repo (`.mcp.json` with `@kolivri/memoreal-mcp`) -> `hasMemorealConfigured === true`, high `A` grade; (c) `runCliAudit` `--json` vs formatted output. Run `node --test ./test/audit.test.mjs`.",
      "atomicChanges": [
        "src/audit.mjs: implement `auditProjectMemory`, `formatAuditReport`, and `runCliAudit` scanning 17-harness instruction files, token bloat, version/directive contradictions, and Memoreal config status.",
        "test/audit.test.mjs: add unit tests covering contradiction detection, score/grade calculation, Memoreal-configured repos, and `--json` CLI output."
      ],
      "ownedFiles": [
        "src/audit.mjs",
        "test/audit.test.mjs"
      ],
      "readOnlyContext": [
        "prd/010-audit-cli-pr-guard-and-marketplace-assets.md",
        "bin/memoreal-ns.mjs"
      ],
      "verifyCmd": "node --test ./test/audit.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 0,
      "layer": "providers_parallel",
      "dependsOn": [],
      "title": "Implement GitHub Action memoreal-pr-guard (action.yml, src/pr-guard.mjs, bin/memoreal-pr-guard.mjs)",
      "description": "Implement zero-dependency GitHub PR Blast-Radius & Memory Guard Action with Cloud MCP + local fallback analysis and idempotent PR comment upsert.",
      "instructions": "1. Read `bin/memoreal-ns.mjs` (`L1-L60`) and `src/schemas.mjs` (`L1-L80`).\n2. Create `src/pr-guard.mjs` using only Node built-ins (`node:fs`, `node:child_process`) and `resolveProjectNamespaceInfo` from `../bin/memoreal-ns.mjs`:\n   - Export `COMMENT_MARKER = '<!-- memoreal-pr-guard -->'`.\n   - Export `analyzeDiffLocally(diffText = '')`: parse unified git diff (`diff --git a/... b/...`, `@@ ... @@ context`, `+`/`-` lines) to return `{ changedFiles: string[], additions: number, deletions: number, touchedSymbols: string[], riskLevel: 'low' | 'medium' | 'high' }` (extracting function/class/def/fn/func identifiers from hunk headers and modified declaration lines; `'high'` when `changedFiles.length >= 10 || additions + deletions >= 400` or auth/schema/billing files touched, `'medium'` when `changedFiles.length >= 4 || additions + deletions >= 100`, else `'low'`).\n   - Export `async function fetchCloudBlastRadius({ diffText, changedFiles, namespace, apiKey, apiUrl = 'https://memoreal.kolivri.com', fetchImpl = globalThis.fetch } = {})`: if `!apiKey`, return `null`; otherwise send JSON-RPC `tools/call` (`diff_risk` with `{ namespace, diff: diffText.slice(0, 24000) }` and `recall_memories` with `{ namespace, query: changedFiles.slice(0, 8).join(' '), limit: 3 }`) to `${apiUrl.replace(/\\/+$/, '')}/v1/mcp` with `Authorization: Bearer ${apiKey}` and `AbortSignal.timeout(10000)`, returning `{ cloudRisk, matchedRules }` (or `null` on network/auth error).\n   - Export `formatPrGuardComment({ namespace, local, cloud })`: render a concise Markdown comment starting with `${COMMENT_MARKER}\\n### Memoreal PR Blast-Radius & Memory Guard`, showing Risk badge, Namespace, Changed Files & Delta (`+add / -del`), Touched Symbols, Matched Team Rules (when `cloud?.matchedRules?.length`), and footer `*Powered by [Memoreal](https://memoreal.kolivri.com) — Deterministic AI Memory & 32-Tool Code Intelligence (npx -y @kolivri/memoreal-mcp setup)*`.\n   - Export `async function upsertGitHubPrComment({ repo, prNumber, token, body, githubApiUrl = 'https://api.github.com', fetchImpl = globalThis.fetch })`: `GET ${githubApiUrl}/repos/${repo}/issues/${prNumber}/comments?per_page=100`, if an existing comment body includes `COMMENT_MARKER` then `PATCH ${githubApiUrl}/repos/${repo}/issues/comments/${existing.id}` else `POST ${githubApiUrl}/repos/${repo}/issues/${prNumber}/comments`, returning `{ action: 'created' | 'updated', commentId }`.\n   - Export `async function runPrGuard(options = {})` reading `GITHUB_EVENT_PATH` / `INPUT_MEMOREAL_API_KEY` / `MEMOREAL_API_KEY` / `INPUT_GITHUB_TOKEN` / `GITHUB_TOKEN` / `GITHUB_REPOSITORY` (or explicit `options`), computing git diff when `options.diffText` not supplied, formatting the comment, and upserting on GitHub when `prNumber && token && repo` are present.\n3. Create executable `bin/memoreal-pr-guard.mjs` (`#!/usr/bin/env node`) invoking `runPrGuard()` when run directly.\n4. Create `action.yml` at repo root defining `name: 'Memoreal PR Blast-Radius & Memory Guard'`, `description: 'Deterministic blast-radius, symbol impact, and team memory guard for Pull Requests — powered by Memoreal.'`, `author: 'Kolivri'`, `branding: { icon: 'cpu', color: 'green' }`, `inputs` (`memoreal-api-key`, `github-token`, `api-url`, `base-ref`, `head-ref`, `comment-on-pr`), and `runs: { using: 'node20', main: 'bin/memoreal-pr-guard.mjs' }`.\n5. Create `test/pr-guard.test.mjs` testing `analyzeDiffLocally`, `fetchCloudBlastRadius` (mock `fetchImpl`), `formatPrGuardComment`, and `upsertGitHubPrComment` (`created` on first run -> `updated` via `PATCH` on second run without creating a duplicate comment!). Run `node --test ./test/pr-guard.test.mjs`.",
      "atomicChanges": [
        "src/pr-guard.mjs & bin/memoreal-pr-guard.mjs: implement `analyzeDiffLocally`, `fetchCloudBlastRadius`, `formatPrGuardComment`, `upsertGitHubPrComment`, and `runPrGuard`.",
        "action.yml: define Node 20 GitHub Action manifest for `kolivritech/memoreal-mcp`.",
        "test/pr-guard.test.mjs: add unit tests verifying local diff symbol/risk extraction, Cloud MCP blast-radius enrichment, and idempotent GitHub PR comment create/update."
      ],
      "ownedFiles": [
        "action.yml",
        "src/pr-guard.mjs",
        "bin/memoreal-pr-guard.mjs",
        "test/pr-guard.test.mjs"
      ],
      "readOnlyContext": [
        "prd/010-audit-cli-pr-guard-and-marketplace-assets.md",
        "bin/memoreal-ns.mjs"
      ],
      "verifyCmd": "node --test ./test/pr-guard.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 0,
      "layer": "providers_parallel",
      "dependsOn": [],
      "title": "Generate 400x400 Marketplace PNG Icon (assets/logo-400.png) & Agent Install Guide (llms-install.md)",
      "description": "Create pure-Node 400x400 PNG generator for Cline/IDE marketplaces (src/logo-png.mjs -> assets/logo-400.png) and author llms-install.md with unit tests.",
      "instructions": "1. Read `assets/logo.svg` (if present) and `server.json` (`L1-L50`).\n2. Create `src/logo-png.mjs` using `node:zlib` (`deflateSync`) to deterministically build a crisp `400x400` RGB (`colorType = 2`, `bitDepth = 8`) PNG buffer (`createLogo400PngBuffer()`): dark `#0b0f17` rounded badge background with `#142232` inner panel, `#3ce0c0` mint border/accent, and crisp geometric `#3ce0c0` `M` node-graph mark (5 circular nodes connected by thick mint strokes centered at `200,200`), with valid IEEE 802.3 CRC32 (`0xedb88320`) chunks (`IHDR`, `IDAT`, `IEND`), and write `assets/logo-400.png` on disk.\n3. Create `llms-install.md` at repo root following Cline MCP Marketplace's `llms-install.md` specification: step-by-step deterministic instructions for Cline, Roo Code, Goose, Continue, Cursor, and Claude Code agents to install `@kolivri/memoreal-mcp` (`npx -y @kolivri/memoreal-mcp`), configure `cline_mcp_settings.json` / `.roo/mcp.json` / `mcpServers.memoreal`, obtain a free API key via `connect_account` (`action: \"start\"`) or `https://memoreal.kolivri.com/register` (1,000 free API calls & memories), and verify via `health` + `bootstrap_project` (containing ZERO personal email addresses or phone numbers).\n4. Create `test/marketplace-assets.test.mjs` verifying `assets/logo-400.png` exists, has PNG signature `89504e470d0a1a0a`, `IHDR` `400x400`, `inflateSync` decompressed length `400 * (1 + 400 * 3)`, and `llms-install.md` exists, documents `@kolivri/memoreal-mcp` + `cline_mcp_settings.json` + `connect_account`, and contains zero `@kolivri.com` email addresses. Run `node --test ./test/marketplace-assets.test.mjs`.",
      "atomicChanges": [
        "src/logo-png.mjs & assets/logo-400.png: generate deterministic 400x400 RGB PNG marketplace icon using `node:zlib` + CRC32.",
        "llms-install.md: author autonomous agent installation guide for Cline, Roo Code, Goose, and MCP clients.",
        "test/marketplace-assets.test.mjs: add unit tests validating `assets/logo-400.png` (`400x400` PNG binary structure) and `llms-install.md` content & privacy invariants."
      ],
      "ownedFiles": [
        "src/logo-png.mjs",
        "assets/logo-400.png",
        "llms-install.md",
        "test/marketplace-assets.test.mjs"
      ],
      "readOnlyContext": [
        "prd/010-audit-cli-pr-guard-and-marketplace-assets.md",
        "server.json"
      ],
      "verifyCmd": "node --test ./test/marketplace-assets.test.mjs"
    },
    {
      "id": "WS-3",
      "wave": 1,
      "layer": "consumers_after",
      "dependsOn": ["WS-0", "WS-1", "WS-2"],
      "title": "Wire CLI Subcommands in src/server.mjs, Update package.json & README.md, and Run E2E Suite",
      "description": "Wire audit and pr-guard subcommands in src/server.mjs, expose action.yml & llms-install.md in package.json, document in README.md, and run E2E CLI + HTTP tests.",
      "instructions": "1. Read `src/server.mjs` (`L1-L40`, `L735-L778`), `package.json` (`L1-L40`), `README.md` (`L1-L120`), `src/audit.mjs` (read-only), and `src/pr-guard.mjs` (read-only).\n2. In `src/server.mjs`: import `{ runCliAudit }` from `./audit.mjs` and `{ runPrGuard }` from `./pr-guard.mjs`; update `--help` text (`L745-L758`) to document `audit [--json] [dir]` (`Scan repo instruction files for compaction risk & rule drift`) and `pr-guard` (`Run GitHub PR blast-radius & memory guard`); in CLI dispatch (`L766-L777`), handle `subCmd === 'audit'` -> `runCliAudit({ argv: process.argv.slice(3) })` and `subCmd === 'pr-guard'` -> `runPrGuard()`.\n3. In `package.json`: add `\"memoreal-pr-guard\": \"bin/memoreal-pr-guard.mjs\"` to `\"bin\"`, and add `\"action.yml\"` and `\"llms-install.md\"` to `\"files\"` (keeping `email` / `@kolivri.com` absent!).\n4. In `README.md`: add concise sections documenting `npx -y @kolivri/memoreal-mcp audit` (Agent Amnesia & Rule-Rot Scanner) and the GitHub Action (`uses: kolivritech/memoreal-mcp@main` with `memoreal-pr-guard`), ensuring zero `@kolivri.com` emails or phone numbers are introduced.\n5. Create `test/audit-and-pr-guard.e2e.test.mjs` testing end-to-end process execution: (a) spawn `node ./src/server.mjs audit --json <tempDir>` and without `--json` against a fixture repo, verifying exit code `0`, JSON schema, and terminal scorecard; (b) spawn `node ./bin/memoreal-pr-guard.mjs` with a real local `http.createServer` mocking both Memoreal `/v1/mcp` and GitHub `/repos/acme/demo/issues/42/comments`, verifying exit code `0`, `POST` creation on run 1, and `PATCH` update on run 2! Run `node --test ./test/audit-and-pr-guard.e2e.test.mjs ./test/readme-and-install.test.mjs ./test/unified-plugin-parity.e2e.test.mjs`.",
      "atomicChanges": [
        "src/server.mjs: wire `audit` and `pr-guard` CLI subcommands and update `--help` usage output.",
        "package.json & README.md: add `memoreal-pr-guard` bin, include `action.yml` and `llms-install.md` in `files`, and document `audit` + GitHub Action.",
        "test/audit-and-pr-guard.e2e.test.mjs: add end-to-end subprocess + local HTTP mock tests for `memoreal-mcp audit` and `memoreal-pr-guard`."
      ],
      "ownedFiles": [
        "src/server.mjs",
        "package.json",
        "README.md",
        "test/audit-and-pr-guard.e2e.test.mjs"
      ],
      "readOnlyContext": [
        "prd/010-audit-cli-pr-guard-and-marketplace-assets.md",
        "src/audit.mjs",
        "src/pr-guard.mjs",
        "action.yml",
        "llms-install.md"
      ],
      "verifyCmd": "node --test ./test/audit-and-pr-guard.e2e.test.mjs ./test/readme-and-install.test.mjs ./test/unified-plugin-parity.e2e.test.mjs"
    }
  ]
}
```

---

## Implementation Results

- **Wave 0 (`WS-0`, `WS-1`, `WS-2`)**: Implemented `src/audit.mjs` + `test/audit.test.mjs` (`8/8` passing, including `Next.js` prose & English determiner perturbation guards), `action.yml` + `src/pr-guard.mjs` + executable `bin/memoreal-pr-guard.mjs` (`100755`) + `test/pr-guard.test.mjs` (`14/14` passing, including `AbortSignal.timeout(10000)` on all GitHub calls, `-`-prefixed git ref rejection, and HTTP `403` forked-PR graceful fallback), and `src/logo-png.mjs` + `assets/logo-400.png` + `llms-install.md` + `test/marketplace-assets.test.mjs` (`4/4` passing).
- **Wave 1 (`WS-3`)**: Wired `audit` and `pr-guard` CLI subcommands into `src/server.mjs` (printing `res.commentBody` when run outside a PR), exposed `memoreal-pr-guard`, `action.yml`, and `llms-install.md` in `package.json`, documented both features in `README.md` with zero personal emails/phone numbers, and verified direct POSIX executable invocation + mock HTTP E2E flows in `test/audit-and-pr-guard.e2e.test.mjs` (`44/44` targeted suite passing).


