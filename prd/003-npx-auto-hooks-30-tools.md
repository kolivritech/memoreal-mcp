# 003 — PRD: Auto-Provisioned Agent Hooks, Turn-1 Cold-Start Bootstrapper, 32 Deterministic MCP Tools & CI (`@kolivri/memoreal-mcp` v1.1.0)

Today: 2026-11-29
**Status**: Approved Architecture & Workstream Manifest
**Repository**: `memoria-mcp` (`@kolivri/memoreal-mcp`)
**Worktree**: `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-npx-auto-hooks-30-tools`
**Branch**: `feat/npx-auto-hooks-30-tools`

---

## Pre-Design Checkpoint

1. **Fields & config schemas verified**:
   - `package.json#version` (`lines 2-15`) is `"1.0.2"` with `"bin": { "memoreal-mcp": "src/server.mjs", "memoria-mcp": "src/server.mjs" }` and `"test": "node --test ./test/*.test.mjs"`. Bumping to `"1.1.0"` with `"publishConfig": { "access": "public" }` requires syncing `server.json#version` (`lines 6, 17`), `manifest.json#version` (`line 4`), and `.cursor-plugin/plugin.json#version` (`line 4`).
   - `src/schemas.mjs#MCP_TOOLS` (`lines 41-528`) currently exports 15 frozen tool descriptors (`encode_memory`, `batch_encode`, `recall_memories`, `build_context`, `forget_memory`, `delete_by_context`, `feedback`, `consolidate`, `health`, `stats`, `search_code`, `explain_code`, `list_agent_wings`, `handoff_to_agent`, `connect_account`), each publishing `name`, `title`, `description`, `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), `inputSchema`, and `outputSchema`.
   - `hooks/hooks.json#hooks` (`lines 1-119`) defines `SessionStart`, `PreCompact`, `PostCompact`, `UserPromptSubmit`, `PostToolUse` (`TaskCreate`, `Write`, `Edit`, `Read`), `TaskCompleted`, and `Stop` hooks referencing `$BASE_HOME/.memoreal/bin/memoreal-ns` and `[memoreal-*]` markers.
   - `opencode/memoreal-hooks.js#MemorealHooksPlugin` (`lines 1-609`) is a zero-relative-import standalone ESM plugin exporting `MemorealHooksPlugin`, `setup`, `deriveNamespace`, `resolveCloudConfig`, `isChildSession`, and `isChildSubagentSession`.
   - Zero database schema changes: `@kolivri/memoreal-mcp` is a stateless Node.js ESM MCP connector (`0 fields changed`); Turn-1 cold-start indexing uses existing Memoreal Cloud REST endpoints `POST /v1/memories/import` (`{ namespace, content, type: 'semantic' }`) and `POST /v1/memories/batch` (`{ namespace, memories }`).
2. **States & enum constraints verified**:
   - `src/schemas.mjs#MEMORY_TYPES` (`line 1`) allows `['episodic', 'semantic', 'buffer', 'core']`; `CONTEXT_MODES` (`lines 2-9`) allows `['organizational', 'research', 'operational', 'sales', 'support', 'personal']`.
   - `call_tree` `direction` enum is `['in', 'out']` (default `'in'`, `max_depth` default `5`); `explain_code` `depth` enum is `['shallow', 'standard', 'deep']` (default `'standard'`).
   - Glama TDQS checks in `test/memoria-mcp.test.mjs` (`lines 148-155`) enforce `typeof t.annotations.readOnlyHint === 'boolean'`, `t.outputSchema.type === 'object'`, and `/Use (when|at|to|after|before)/i.test(t.description)` across every entry in `MCP_TOOLS`.
3. **Referenced functions verified**:
   - `src/config-store.mjs#configureDetectedIdes` (`lines 307-486`) merges MCP server entries into `.config/opencode/opencode.json`, `.cursor/mcp.json`, `.codeium/windsurf/mcp_config.json`, `.vscode/mcp.json`, Claude Desktop `claude_desktop_config.json`, `.codex/mcp.json`, and existing `.claude.json` with `.bak` backups while skipping malformed JSON.
   - `src/wizard.mjs#createConnectWizardController` (`lines 176-522`) and `src/wizard.mjs#runCliSetupWizard` (`lines 637-921`) invoke `saveMemorealConfig` and `configureDetectedIdes` on device-flow approval (`lines 458-465`), `--key` setup (`lines 770-782`), and `--browser` setup (`lines 888-900`).
   - `src/server.mjs#createMemorealMcpService` (`lines 35-474`), `forwardCloudRpc` (`lines 77-132`), `callTool` (`lines 149-193`), and `isDirectExecution` (`lines 539-563`) verified in full.
   - `bin/memoreal-ns` (`lines 1-11`) and `bin/memoria-ns` (`lines 1-16`) verified: both currently strip `*/.claude/worktrees/*` and `*/.opencode/worktrees/*` and need `*/.worktrees/*` added for parity with `opencode/memoreal-hooks.js#deriveNamespace` (`lines 79-86`).
4. **Concrete `file#symbol` references**: Every claim in this specification cites verified `file#symbol` and line numbers with zero unverified assumptions.
5. **End-to-end lifecycle traced**:
   - **Agent asset provisioning**: Whenever `configureDetectedIdes` succeeds in `runCliSetupWizard` (`setup` / `init` / `login`) or `connect_account` (`pollStatus === 'approved'`), `provisionMemorealAgentAssets` installs `<homeDir>/.memoreal/bin/memoreal-ns` (`0o755`) and provisions hooks, skills, rules, and `<!-- memoreal:start --> ... <!-- memoreal:end -->` instructions into detected or preferred IDE directories (`opencode`, `claude-code`, `cursor`, `codex`) with `.bak` backups before modifying any existing file.
   - **Turn-1 cold-start bootstrap**: At the end of `runCliSetupWizard` (when run in a directory containing `CLAUDE.md`, `AGENTS.md`, `README.md`, `package.json`, `Cargo.toml`, or `pyproject.toml`, unless `--no-bootstrap` is passed) or via the `bootstrap_project` MCP tool, `bootstrapProjectContext` derives the canonical non-`org:` namespace, imports markdown docs via `POST /v1/memories/import`, extracts top-level definitions and callees across up to 40 source files via deterministic regex, and uploads at most 150 items via `POST /v1/memories/batch`.
   - **32-tool parity & local deterministic fallback**: `MCP_TOOLS` exposes all 32 tools (15 existing + 16 code-intelligence/causal tools + `bootstrap_project`). `src/server.mjs#callTool` forwards the 16 code-intelligence tools via `forwardCloudRpc('tools/call', ...)` and, when `project_dir` is provided or Cloud returns 0 candidates on a local repository, executes/enriches via `runLocalCodeIntelFallback` in `src/bootstrap.mjs`.
6. **Callers & consumers checked**:
   - `test/wizard-unit.test.mjs` (`lines 836-1174`) calls `runCliSetupWizard({ homeDir: tmpHome, fetchImpl: mockFetch })` where `mockFetch` throws on unexpected URLs; resolving `targetProjectDir = options.projectDir ?? (options.homeDir ? options.homeDir : process.cwd())` preserves isolated `tmpHome` unit tests while bootstrapping `process.cwd()` on real CLI runs and explicit `projectDir` test runs.
   - `test/memoria-mcp.test.mjs` (`lines 145-147`) asserts `MCP_TOOLS.length`; updating `15` to `32` aligns existing connector tests with the expanded toolset.

---

### Problem Solver Decision Record

- **Broken Assumption & Escape Altitude $L^*$**: Shatters the assumption that `npx -y @kolivri/memoreal-mcp` users only receive a bare stdio JSON-RPC proxy (leaving hooks/skills uninstalled, repositories empty on Turn 1, and 16 AST/graph tools unavailable until a separate binary installer runs); ascends to `L14` (Bootstrap / Initialization) and `L23` (Computational Substrate Shift) via Alien-Domain Isomorphism `L28` (CPU MESI Cache Fill + Copy-on-Write `.bak` Page Provisioning).
- **Concept-Tree Occam Prune**: Pruned bundling native platform-specific Rust/tree-sitter C++ addons into the npm package (which would break zero-dependency `npx` portability across macOS/Linux/Windows) and pruned spawning external `jq`/`bash` scripts for hook merging in favor of pure Node.js `>= 18` built-ins.
- **Unified Concept Set (Speed & Reliability)**: Fuses *Single-Pass Deterministic Regex Symbol Indexer* (`scanProjectCodeIndex` in `src/bootstrap.mjs`) with *Idempotent `.bak`-Guarded Asset Provisioner* (`provisionMemorealAgentAssets` in `src/config-store.mjs`), collapsing cold-start Cloud batch indexing (`bootstrapProjectContext`) and pre-sync local fallback across all 16 code-intelligence tools (`runLocalCodeIntelFallback`) into 1 shared representation ($K \to 1$).
- **Rejected Epicycle & Solution Occam Delta**: Rejects Rung 6 LLM prompt-based manual file grepping and Rung 5 external binary downloads during `npx` startup; uses Rung 1 static MCP schemas (`32` tools) + Rung 3 deterministic regex AST/call-graph scanner and JSON/Markdown upserters with $\Delta\text{npm dependencies} = 0$ and $\Delta\text{src modules} = +1$ (`src/bootstrap.mjs`).
- **Chosen Mechanism**: Rung 1 static 32-tool schema table + Rung 3 pure-Node `provisionMemorealAgentAssets`, quota-capped (`<= 150` items, `<= 40` files) `bootstrapProjectContext`, and `forwardCloudRpc` + `runLocalCodeIntelFallback` hybrid dispatch.
- **Codebase Consolidation**: Reuses `src/config-store.mjs#resolveHomeDir`, `src/wizard.mjs#normalizeClientToolSlug`, `opencode/memoreal-hooks.js`, `hooks/hooks.json`, `rules/memoreal.mdc`, `CLAUDE.md`, and `skills/*` directly from package root without duplicating hook or skill definitions.
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/e2e-npx-32-tools.e2e.test.mjs`
  - Invariant Assertion: `MCP_TOOLS.length === 32` with 100% Glama TDQS compliance; `provisionMemorealAgentAssets` installs `0755` `memoreal-ns` and IDE hooks/skills/rules/instructions with `.bak` backups and zero duplicate Claude hooks; `bootstrapProjectContext` imports docs and batches `<= 150` symbols from `<= 40` files without `org:` prefix; all 16 code-intelligence tools forward to Cloud and fall back deterministically on unindexed local repos; `.github/workflows/ci.yml` validates `npm test`, `--help`, and 32-tool stdio JSON-RPC.
  - Regression Suite: `npm test`

---

## Questions & Answers

- **Q1: How do we ensure `bootstrapProjectContext` stays well under the 1,000-call free tier quota during `npx -y @kolivri/memoreal-mcp setup`?**
  - **A1**: `bootstrapProjectContext` scans at most 5 markdown rule/doc files (`CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.windsurfrules`, `README.md`) via `POST /v1/memories/import` and caps extracted symbol definitions from at most 40 source files to `150` items sent in a single `POST /v1/memories/batch` request (<16% of a 1,000-call free tier), and honors `--no-bootstrap` to skip indexing when requested.
- **Q2: How does `callTool` combine Cloud forwarding with local deterministic fallback for the 16 code-intelligence tools without bypassing authentication?**
  - **A2**: `src/server.mjs#callTool` always calls `forwardCloudRpc('tools/call', ...)` first (enforcing `requireApiKey` and propagating HTTP `401` onboarding errors). When `args.project_dir` is explicitly provided or Cloud returns 0 candidates (`total_candidates === 0` or an empty primary collection) and local repository files exist, `callTool` executes `runLocalCodeIntelFallback` from `src/bootstrap.mjs` to return or enrich structured AST/file/reference answers immediately.

---

## Verification Criteria

1. `provisionMemorealAgentAssets` installs `<homeDir>/.memoreal/bin/memoreal-ns` (`0o755`, stripping `/.worktrees/*`), copies OpenCode hooks/skills and upserts `.config/opencode/AGENTS.md`, merges Claude `hooks/hooks.json` into `.claude/settings.json` with `.bak` backup and duplicate-hook deduplication (skipping malformed JSON), copies `.cursor/rules/memoreal.mdc` (home and project `.cursor/`), and upserts `.codex/AGENTS.md` without crashing when optional directories are missing.
2. `bootstrapProjectContext` derives a canonical non-`org:` namespace (stripping `.worktrees/*`), imports present `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.windsurfrules`, and `README.md` via `POST /v1/memories/import`, extracts definitions and callees across up to 40 source files, and uploads at most 150 items via `POST /v1/memories/batch`, running automatically at the end of `setup` / `init` (unless `--no-bootstrap` is passed) and via the `bootstrap_project` MCP tool.
3. `MCP_TOOLS` defines all 32 tools (15 existing + 16 code-intelligence/causal tools + `bootstrap_project`) with Glama TDQS `annotations`, `outputSchema`, and `/Use (when|at|to|after|before)/i` descriptions; `callTool` forwards all 16 code-intelligence tools via `forwardCloudRpc` and executes deterministic local AST/file fallback when `project_dir` is provided or Cloud returns 0 candidates.
4. `package.json` version is `1.1.0` with `publishConfig: { "access": "public" }`, `.github/workflows/ci.yml` validates `npm test`, `node ./src/server.mjs --help`, and 32-tool stdio JSON-RPC `initialize` + `tools/list`, and `npm test` passes 100% (`0` failures).

---

## Workstream Manifest

```json
{
  "prdId": "003-npx-auto-hooks-30-tools",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-npx-auto-hooks-30-tools",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "architecture_base",
      "title": "Cross-Platform Agent Asset Provisioner & Namespace Worktree Stripper",
      "description": "Update bin/memoreal-ns and bin/memoria-ns to strip /.worktrees/*, export provisionMemorealAgentAssets in src/config-store.mjs with .bak backups across OpenCode, Claude Code, Cursor, and Codex, and add unit tests in test/config-store.test.mjs.",
      "atomicChanges": [
        "bin/memoreal-ns (L6-L11) & bin/memoria-ns (L11-L16): add `*/.worktrees/*) P=\"${P%%/.worktrees/*}\" ;;` before `*/.claude/worktrees/*` so worktree paths resolve to the canonical repository namespace.",
        "src/config-store.mjs (L1-L5, L485-L486): resolve `PACKAGE_ROOT` via `fileURLToPath(import.meta.url)` and export `provisionMemorealAgentAssets({ homeDir, projectDir, env, preferredTool } = {})` installing `bin/memoreal-ns` to `<homeDir>/.memoreal/bin/memoreal-ns` (`0o755`) with `.bak` backup when overwriting.",
        "src/config-store.mjs#provisionMemorealAgentAssets: when `<homeDir>/.config/opencode` exists or `preferredTool === 'opencode'`, copy `opencode/memoreal-hooks.js` to `<homeDir>/.config/opencode/plugins/memoreal-hooks.js`, copy `skills/*` to `<homeDir>/.config/opencode/skills/`, and upsert `<!-- memoreal:start --> ... <!-- memoreal:end -->` from `CLAUDE.md` into `<homeDir>/.config/opencode/AGENTS.md` with `.bak` backups.",
        "src/config-store.mjs#provisionMemorealAgentAssets: support `<homeDir>/.claude` or `preferredTool === 'claude-code'` (merge `hooks/hooks.json` into `settings.json` with `settings.json.bak` skipping duplicate Memoreal hooks and malformed JSON, copy `skills/*` to `.claude/skills/`, upsert `.claude/CLAUDE.md`), `<homeDir>/.cursor` or `preferredTool === 'cursor'` (copy `rules/memoreal.mdc` to `<homeDir>/.cursor/rules/memoreal.mdc` and `<projectDir>/.cursor/rules/memoreal.mdc` when `<projectDir>/.cursor` exists), and `<homeDir>/.codex` or `preferredTool === 'codex'` (upsert `.codex/AGENTS.md`).",
        "test/config-store.test.mjs (L675-L680): add unit tests verifying `provisionMemorealAgentAssets` installs `0o755` `memoreal-ns` (stripping `.worktrees/`), provisions OpenCode/Claude/Cursor/Codex assets with `.bak` backups, deduplicates Claude hooks on repeat runs, skips malformed `settings.json`, and never crashes when optional dirs are absent."
      ],
      "ownedFiles": [
        "bin/memoreal-ns",
        "bin/memoria-ns",
        "src/config-store.mjs",
        "test/config-store.test.mjs"
      ],
      "readOnlyContext": [
        "prd/003-npx-auto-hooks-30-tools.md",
        "hooks/hooks.json",
        "opencode/memoreal-hooks.js",
        "CLAUDE.md",
        "rules/memoreal.mdc"
      ],
      "verifyCmd": "node --test ./test/config-store.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 0,
      "layer": "architecture_base",
      "title": "Turn-1 Cold-Start Repo Memory Bootstrapper & 16-Tool Local AST Fallback",
      "description": "Create src/bootstrap.mjs implementing canonical namespace derivation, bootstrapProjectContext (/v1/memories/import + <=150 item /v1/memories/batch), and deterministic local AST/file fallback for all 16 code-intelligence tools, with unit tests in test/bootstrap.test.mjs.",
      "atomicChanges": [
        "src/bootstrap.mjs: create module exporting `deriveProjectNamespace(projectDir, explicitNamespace)` (resolving git root or `projectDir`, stripping `/.worktrees/*`, `/.claude/worktrees/*`, `/.opencode/worktrees/*`, replacing `/` with `-`, and stripping any `^org:+` prefix) and `hasProjectMarkers(projectDir)` checking `CLAUDE.md`, `AGENTS.md`, `README.md`, `package.json`, `Cargo.toml`, and `pyproject.toml`.",
        "src/bootstrap.mjs: export `scanProjectCodeIndex(projectDir, { maxFiles = 40 } = {})` deterministically scanning up to 40 source files (`src/`, `lib/`, `app/`, and top-level `.js/.mjs/.cjs/.jsx/.ts/.tsx/.py/.rs/.go`, skipping `node_modules`, `.git`, `dist`, `build`, `.worktrees`) and extracting top-level function/class/interface/struct/trait definitions, line spans, `implements` traits, and callees via regex.",
        "src/bootstrap.mjs: export `bootstrapProjectContext({ projectDir = process.cwd(), apiUrl, apiKey, namespace, fetchImpl = globalThis.fetch, writeIdeRules = false } = {})` POSTing present `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.windsurfrules`, and `README.md` to `${apiUrl}/v1/memories/import` (`{ namespace, content, type: 'semantic' }`), POSTing extracted symbol memories (capped at `150` items) in a single batch to `${apiUrl}/v1/memories/batch`, and writing `<projectDir>/.cursor/rules/memoreal.mdc` (with `.bak`) when `writeIdeRules === true` and `.cursor` exists.",
        "src/bootstrap.mjs: export `CODE_INTEL_TOOLS` (`find_file`, `find_references`, `impact`, `call_tree`, `navigate`, `get_hierarchy`, `implementors`, `dead_code`, `test_gaps`, `diff_risk`, `downstream_effects`, `root_cause`, `trace_provenance`, `explain_diff`, `explain_error`, `rename`) and `runLocalCodeIntelFallback(toolName, args, projectDir)` executing deterministic local file, symbol, call-graph, hierarchy, diff, error, and rename worklist analysis.",
        "test/bootstrap.test.mjs: build unit tests verifying `deriveProjectNamespace` (`.worktrees/*` & `org:` stripping), `bootstrapProjectContext` (`/v1/memories/import` + `<= 150` `/v1/memories/batch` cap across >40 files + `writeIdeRules` `.bak`), and `runLocalCodeIntelFallback` across all 16 code-intelligence tools."
      ],
      "ownedFiles": [
        "src/bootstrap.mjs",
        "test/bootstrap.test.mjs"
      ],
      "readOnlyContext": [
        "prd/003-npx-auto-hooks-30-tools.md",
        "src/config-store.mjs",
        "rules/memoreal.mdc"
      ],
      "verifyCmd": "node --test ./test/bootstrap.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 0,
      "layer": "interfaces_first",
      "title": "All 32 MCP Tool Schemas with Glama TDQS Annotations & Output Schemas",
      "description": "Expand src/schemas.mjs from 15 to 32 tools by adding all 16 code-intelligence and causal/provenance tools plus bootstrap_project with complete inputSchema, outputSchema, annotations, and disambiguation text, verified by test/schemas-32-tools.test.mjs.",
      "atomicChanges": [
        "src/schemas.mjs (L38-L40): update `MCP_SERVER_INSTRUCTIONS` (preserving `Memoreal Cloud` and the 3-Click Interactive In-Chat Wizard) to reference `bootstrap_project` for Turn-1 cold-start repo indexing and the deterministic code-intelligence tools (`find_file`, `find_references`, `impact`, `call_tree`, `navigate`, `get_hierarchy`).",
        "src/schemas.mjs (L525-L528): append the 16 read-only deterministic tool schemas (`find_file`, `find_references`, `impact`, `call_tree`, `navigate`, `get_hierarchy`, `implementors`, `dead_code`, `test_gaps`, `diff_risk`, `downstream_effects`, `root_cause`, `trace_provenance`, `explain_diff`, `explain_error`, `rename`) with `annotations` (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`), optional `project_dir` and `namespace` inputs, `outputSchema` (`type: 'object'`), and `/Use (when|at|to|after|before)/i` descriptions.",
        "src/schemas.mjs: append `bootstrap_project` (`title: 'Bootstrap Project Memory'`, `annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }`, optional `project_dir`, `namespace`, `write_ide_rules`, `outputSchema`, and `/Use (when|at|to|after|before)/i` description) so `MCP_TOOLS.length === 32`.",
        "test/schemas-32-tools.test.mjs: create unit tests asserting `MCP_TOOLS.length === 32`, exact presence and uniqueness of all 32 tool names, boolean `annotations.readOnlyHint`, `outputSchema.type === 'object'`, and `/Use (when|at|to|after|before)/i` compliance."
      ],
      "ownedFiles": [
        "src/schemas.mjs",
        "test/schemas-32-tools.test.mjs"
      ],
      "readOnlyContext": [
        "prd/003-npx-auto-hooks-30-tools.md"
      ],
      "verifyCmd": "node --test ./test/schemas-32-tools.test.mjs"
    },
    {
      "id": "WS-3",
      "wave": 0,
      "layer": "architecture_base",
      "title": "Package v1.1.0 Bump, 32-Tool Docs/Rules & GitHub Actions CI Workflow",
      "description": "Bump package.json to 1.1.0 with publishConfig, update CLAUDE.md, rules/memoreal.mdc, and README.md for all 32 tools and cold-start bootstrap_project, and create .github/workflows/ci.yml.",
      "atomicChanges": [
        "package.json (L2-L39): bump `\"version\"` from `\"1.0.2\"` to `\"1.1.0\"` and add `\"publishConfig\": { \"access\": \"public\" }`.",
        "CLAUDE.md (L1-L54) & rules/memoreal.mdc (L1-L11): document all 32 Memoreal MCP tools (`find_file`, `find_references`, `impact`, `call_tree`, `navigate`, `get_hierarchy`, `implementors`, `dead_code`, `test_gaps`, `diff_risk`, `downstream_effects`, `root_cause`, `trace_provenance`, `explain_diff`, `explain_error`, `rename`, `bootstrap_project`), worktree-stripped non-`org:` namespace derivation, and Turn-1 `bootstrap_project` cold-start indexing.",
        "README.md (L27-L116): document `npx -y @kolivri/memoreal-mcp setup` / `init` auto-hook provisioning and update the tool reference table to cover all 32 MCP tools.",
        ".github/workflows/ci.yml: create GitHub Actions workflow on `push` and `pull_request` (`ubuntu-latest`, Node `20`) running `npm test`, `node ./src/server.mjs --help`, and a real stdio JSON-RPC `initialize` + `tools/list` (`32` tools) E2E check."
      ],
      "ownedFiles": [
        "package.json",
        "CLAUDE.md",
        "rules/memoreal.mdc",
        "README.md",
        ".github/workflows/ci.yml"
      ],
      "readOnlyContext": [
        "prd/003-npx-auto-hooks-30-tools.md"
      ],
      "verifyCmd": "node --test ./test/apify-actor.test.mjs"
    },
    {
      "id": "WS-4",
      "wave": 0,
      "layer": "architecture_base",
      "title": "Sync v1.1.0 & 32-Tool Metadata Across Registry Manifests & Legacy Rule Alias",
      "description": "Sync version 1.1.0 and 32-tool descriptions across server.json, manifest.json, .cursor-plugin/plugin.json, and rules/memoria.mdc.",
      "atomicChanges": [
        "server.json (L6, L17) & manifest.json (L4): update `\"version\"` from `\"1.0.2\"` to `\"1.1.0\"`.",
        ".cursor-plugin/plugin.json (L4-L5): update `\"version\"` to `\"1.1.0\"` and update description from `14 Cloud MCP tools` to `32 Cloud MCP tools`.",
        "rules/memoria.mdc (L1-L11): mirror the updated 32-tool, deterministic worktree-stripped namespace, and cold-start `bootstrap_project` workflow guidance from `rules/memoreal.mdc`."
      ],
      "ownedFiles": [
        "server.json",
        "manifest.json",
        ".cursor-plugin/plugin.json",
        "rules/memoria.mdc"
      ],
      "readOnlyContext": [
        "prd/003-npx-auto-hooks-30-tools.md",
        "rules/memoreal.mdc"
      ],
      "verifyCmd": "node --test ./test/apify-actor.test.mjs"
    },
    {
      "id": "WS-5",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0", "WS-1"],
      "title": "Wire Auto-Provisioning, init Alias & Cold-Start Bootstrap into src/wizard.mjs",
      "description": "Invoke provisionMemorealAgentAssets in createConnectWizardController and runCliSetupWizard, support setup/init --no-bootstrap, auto-run bootstrapProjectContext in project directories, and add unit tests in test/wizard-unit.test.mjs.",
      "atomicChanges": [
        "src/wizard.mjs (L3-L10, L455-L474): import `provisionMemorealAgentAssets` from `./config-store.mjs` and `bootstrapProjectContext`, `hasProjectMarkers` from `./bootstrap.mjs`; invoke `provisionMemorealAgentAssets({ homeDir, projectDir: options.projectDir, env, preferredTool: toolSlug })` inside `createConnectWizardController` when `pollStatus === 'approved'`.",
        "src/wizard.mjs (L637-L698): parse `--no-bootstrap` and `--bootstrap` flags alongside `setup`, `init`, and `login` subcommands, and update `--help` output to document `memoreal-mcp setup|init [options]` and `--no-bootstrap`.",
        "src/wizard.mjs (L776-L800, L894-L921): call `provisionMemorealAgentAssets` after `configureDetectedIdes` in both `mode === 'key'` and `mode === 'browser'`, and unless `--no-bootstrap` is set, run `bootstrapProjectContext` when `targetProjectDir` (`options.projectDir ?? (options.homeDir ? options.homeDir : process.cwd())`) satisfies `hasProjectMarkers(targetProjectDir)`.",
        "test/wizard-unit.test.mjs (L1180-L1183): add unit tests asserting `provisionMemorealAgentAssets` runs on `connect_account` approval and `runCliSetupWizard` (`setup` and `init`), auto-bootstraps project directories via `/v1/memories/import` and `/v1/memories/batch`, and skips bootstrap when `--no-bootstrap` is passed."
      ],
      "ownedFiles": [
        "src/wizard.mjs",
        "test/wizard-unit.test.mjs"
      ],
      "readOnlyContext": [
        "prd/003-npx-auto-hooks-30-tools.md",
        "src/config-store.mjs",
        "src/bootstrap.mjs"
      ],
      "verifyCmd": "node --test ./test/wizard-unit.test.mjs"
    },
    {
      "id": "WS-6",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-1", "WS-2"],
      "title": "Wire bootstrap_project, 16-Tool Cloud + Local Fallback & --help in src/server.mjs",
      "description": "Implement bootstrap_project tool execution, 16-tool Cloud RPC forwarding with local deterministic AST/file fallback, and CLI --help/--version in src/server.mjs, updating test/memoria-mcp.test.mjs for 32 tools.",
      "atomicChanges": [
        "src/server.mjs (L1-L34): import `bootstrapProjectContext`, `CODE_INTEL_TOOLS`, `hasProjectMarkers`, and `runLocalCodeIntelFallback` from `./bootstrap.mjs`, and update fallback `PACKAGE_VERSION` to `'1.1.0'`.",
        "src/server.mjs#callTool (L149-L193): handle `name === 'bootstrap_project'` by calling `requireApiKey(args.apiKey)` and invoking `bootstrapProjectContext({ projectDir: args.project_dir || args.path || options.projectDir || process.cwd(), apiUrl: getApiUrl(), apiKey, namespace: args.namespace !== undefined ? args.namespace : (defaultNamespace !== 'default' ? defaultNamespace : undefined), fetchImpl, writeIdeRules: Boolean(args.write_ide_rules) })`.",
        "src/server.mjs#callTool: forward all 16 `CODE_INTEL_TOOLS` (plus `search_code` and `explain_code`) via `forwardCloudRpc('tools/call', { name, arguments: enrichedArgs }, args.apiKey)` (preserving auth/401 errors), and when `args.project_dir` is provided or Cloud returns 0 candidates on an unindexed local repo, execute/enrich via `runLocalCodeIntelFallback(name, enrichedArgs, localProjectDir)`.",
        "src/server.mjs (L549-L563): handle `--help`, `-h`, `help`, `--version`, and `-v` in `isDirectExecution` so `node ./src/server.mjs --help` prints CLI & MCP server usage (`setup`, `init`, `login`, `--browser`, `--no-bootstrap`, `--key`, `--tool`, `--api-url`) and exits `0`.",
        "test/memoria-mcp.test.mjs (L132-L268): update `MCP_TOOLS` count assertions from `15` to `32` and add tests covering `bootstrap_project`, Cloud forwarding + local deterministic fallback across code-intelligence tools, and `node ./src/server.mjs --help`."
      ],
      "ownedFiles": [
        "src/server.mjs",
        "test/memoria-mcp.test.mjs"
      ],
      "readOnlyContext": [
        "prd/003-npx-auto-hooks-30-tools.md",
        "src/schemas.mjs",
        "src/bootstrap.mjs",
        "src/config-store.mjs"
      ],
      "verifyCmd": "node --test ./test/memoria-mcp.test.mjs"
    },
    {
      "id": "WS-7",
      "wave": 2,
      "layer": "consumers_after",
      "dependsOn": ["WS-0", "WS-1", "WS-2", "WS-3", "WS-4", "WS-5", "WS-6"],
      "title": "End-to-End npx Onboarding, Auto-Hooks, Cold-Start Bootstrap, 32-Tool Stdio & CI Suite",
      "description": "Extend test/connect-wizard.test.mjs and create test/e2e-npx-32-tools.e2e.test.mjs verifying end-to-end CLI setup/init, auto-installed hooks/skills/rules, cold-start repo bootstrap, all 32 stdio tools + local fallback, and CI workflow invariants.",
      "atomicChanges": [
        "test/connect-wizard.test.mjs (L156-L270, L456-L495): add `/v1/memories/import` and `/v1/memories/batch` handlers to the mock HTTP server and assert `connect_account` approval provisions `.memoreal/bin/memoreal-ns` (`0o755`), `.config/opencode/plugins/memoreal-hooks.js`, `.config/opencode/AGENTS.md`, and `.cursor/rules/memoreal.mdc`.",
        "test/e2e-npx-32-tools.e2e.test.mjs: add end-to-end flow test exercising CLI `node ./src/server.mjs init --key ...`, `setup --browser`, `--no-bootstrap`, and `node ./src/server.mjs --help` inside a sample git repo with `.bak` verification and cold-start `/v1/memories/import` + `/v1/memories/batch` assertions.",
        "test/e2e-npx-32-tools.e2e.test.mjs: add stdio JSON-RPC end-to-end flow tests verifying `initialize` (`1.1.0`), `tools/list` (`32` tools), `bootstrap_project`, Cloud forwarding + unindexed local fallback across all 16 code-intelligence tools, and `.github/workflows/ci.yml` validation."
      ],
      "ownedFiles": [
        "test/connect-wizard.test.mjs",
        "test/e2e-npx-32-tools.e2e.test.mjs"
      ],
      "readOnlyContext": [
        "prd/003-npx-auto-hooks-30-tools.md",
        "src/config-store.mjs",
        "src/bootstrap.mjs",
        "src/wizard.mjs",
        "src/schemas.mjs",
        "src/server.mjs",
        ".github/workflows/ci.yml"
      ],
      "verifyCmd": "node --test ./test/connect-wizard.test.mjs ./test/e2e-npx-32-tools.e2e.test.mjs"
    }
  ]
}
```

---

## Implementation Results

- **Wave 0 (`WS-0` through `WS-4`)**:
  - `WS-0`: Updated `bin/memoreal-ns` and `bin/memoria-ns` to strip `*/.worktrees/*`, implemented `provisionMemorealAgentAssets` in `src/config-store.mjs` (`0o755` `memoreal-ns`, OpenCode plugin/skills/`AGENTS.md`, Claude Code `hooks.json` merge into `settings.json` with deduplication and malformed-JSON protection + skills + `CLAUDE.md`, Cursor `memoreal.mdc` in home and project `.cursor/`, Codex `AGENTS.md` — all with `.bak` backups), and added 7 unit tests in `test/config-store.test.mjs` (`36/36` passing).
  - `WS-1`: Created `src/bootstrap.mjs` (`deriveProjectNamespace`, `hasProjectMarkers`, `scanProjectCodeIndex`, `bootstrapProjectContext` with strict HTTP `200` status gating + `<= 150` symbol batch cap + bundled `rules/memoreal.mdc` copy, and `runLocalCodeIntelFallback` across all 16 `CODE_INTEL_TOOLS` matching canonical `src/schemas.mjs` input/output keys) and `test/bootstrap.test.mjs` (`31/31` passing).
  - `WS-2`: Expanded `src/schemas.mjs` from 15 to 32 tools (adding the 16 code-intelligence & causal/provenance tools + `bootstrap_project` with Glama TDQS `annotations`, `outputSchema`, and `/Use (when|at|to|after|before)/i` disambiguation) and created `test/schemas-32-tools.test.mjs` (`8/8` passing).
  - `WS-3` & `WS-4`: Bumped `package.json`, `server.json`, `manifest.json`, and `.cursor-plugin/plugin.json` to `1.1.0` (`publishConfig: { "access": "public" }`), updated `CLAUDE.md`, `rules/memoreal.mdc`, `rules/memoria.mdc`, and `README.md` for all 32 tools, and created `.github/workflows/ci.yml`.
- **Wave 1 (`WS-5` & `WS-6`)**:
  - `WS-5`: Wired `provisionMemorealAgentAssets` into `createConnectWizardController` (`connect_account` approval) and `runCliSetupWizard` (`setup` / `init` / `login`), added `--no-bootstrap` flag and automatic `bootstrapProjectContext` execution in project directories, and added 5 unit tests in `test/wizard-unit.test.mjs` (`28/28` passing).
  - `WS-6`: Wired `bootstrap_project`, 16-tool Cloud RPC forwarding + deterministic local AST/file fallback (including empty-array replacement and non-401 unknown-tool fallback), and CLI `--help` / `-h` / `--version` into `src/server.mjs`, updating `test/memoria-mcp.test.mjs` (`11/11` passing).
- **Wave 2 (`WS-7`)**:
  - Extended `test/connect-wizard.test.mjs` (`6/6` passing) and created `test/e2e-npx-32-tools.e2e.test.mjs` (`2/2` passing) verifying CLI `init`/`setup`, `.bak` backups, cold-start `/v1/memories/import` + `/v1/memories/batch`, stdio JSON-RPC `initialize` (`1.1.0`) + `tools/list` (`32` tools), Cloud forwarding + local fallback across all 16 code-intelligence tools, and `.github/workflows/ci.yml`.
- **Full Suite Verification**: `171/171` tests passing (`0` failures) across 38 suites; deviations from initial design: none.

