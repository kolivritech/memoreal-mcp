# 005 — PRD: Cross-OS (Windows · Linux · macOS), OpenAI Codex (`config.toml`), All 17 Local AI Agent Harnesses & 5 Market Tracks (`@kolivri/memoreal-mcp` v1.1.0)

Today: 2026-11-29
**Status**: Approved Architecture & Workstream Manifest
**Repository**: `memoria-mcp` (`@kolivri/memoreal-mcp`)
**Worktree**: `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-cross-os-all-harnesses`
**Branch**: `feat/cross-os-all-harnesses`

---

## Pre-Design Checkpoint

1. **Fields & config schemas verified**:
   - `hooks/hooks.json` (`lines 1-119`) currently runs POSIX `/bin/sh` strings and pipes stdin through `jq -r` (`lines 46, 68, 78, 88`), failing on native Windows (`cmd.exe` / PowerShell) and bare Linux/macOS machines without `jq`.
   - `opencode/memoreal-hooks.js` (`lines 75-125`) uses forward-slash-only `deriveNamespace(cwd)` (`L79-86`), `PLAN_PATH_REGEX` (`L75`), and `SYSTEM_SKILL_PATH_REGEX` (`L77`), leaving Windows `C:\...\.worktrees\...` unstripped and missing `USERPROFILE` / `XDG_CONFIG_HOME` config resolution.
   - `src/config-store.mjs` (`lines 56, 227, 310-772`) resolves `resolveEffectiveApiUrl` fallback to `'https://memoria.kolivri.com'`, writes `.codex/mcp.json` instead of OpenAI Codex's native `~/.codex/config.toml` (`[mcp_servers.memoreal]`), omits `.codex/skills/`, hardcodes `~/.config/opencode` without `XDG_CONFIG_HOME` or `%APPDATA%`, omits OS `Code/User/mcp.json` (`servers.memoreal`) for VS Code/Copilot, and lacks config/rule adapters for Zed (`context_servers`), Gemini CLI, Cline, Roo Code, Kilo Code, Continue, Goose, Amp, Kiro, Amazon Q, Trae, and Aider.
   - `src/wizard.mjs` (`lines 17-28, 85-128`) only normalizes 7 client slugs and calls `cmd /c start "" <url>` on `win32` (`L104-105`), where `&` in query strings (`?code=XXXX-YYYY&tool=codex`) is parsed by `cmd.exe` as a command separator, and lacks WSL browser fallback on `linux`.
   - `README.md` (`lines 1-140`) omits the 5 Market Tracks & Automated Onboarding Showcases, Windows/Linux/WSL directory details, and Codex `config.toml` + 17-harness reference.
   - Zero database schema changes (`0` fields changed).
2. **States & enum constraints verified**:
   - All 32 MCP tool schemas in `src/schemas.mjs` and `package.json#files` (`bin/`, `hooks/`, `opencode/`, `rules/`, `skills/`, `src/`, `README.md`, `install.sh`) remain valid (`bin/memoreal-hook.mjs`, `bin/memoreal-ns.mjs`, and `bin/memoreal-ns.cmd` sit inside already-allowlisted `"bin/"`).
3. **Referenced functions verified**:
   - `resolveHomeDir`, `resolveEffectiveApiUrl`, `configureDetectedIdes`, `provisionMemorealAgentAssets` (`src/config-store.mjs`), `normalizeClientToolSlug`, `openUrlInBrowser` (`src/wizard.mjs`), `deriveProjectNamespace` (`src/bootstrap.mjs:169`), and `deriveNamespace`, `resolveCloudConfig` (`opencode/memoreal-hooks.js:79, 99`) verified directly from source and tests (`test/config-store.test.mjs`, `test/hooks-onboarding.test.mjs`, `test/wizard-unit.test.mjs`).
4. **Concrete `file#symbol` references**: Every workstream cites exact file paths, function names, and line ranges.
5. **Complete lifecycle traced end-to-end**:
   - On `npx -y @kolivri/memoreal-mcp setup` or `connect_account` approval across Windows (`win32`), Linux/WSL (`linux`), and macOS (`darwin`): `resolveOsPaths` computes OS-idiomatic `homeDir`, `xdgConfigHome`, `appData`, `localAppData`, and VS Code `userDir`/`globalStorageDir` -> `configureDetectedIdes` configures all detected/targeted harnesses (including Codex `config.toml` `[mcp_servers.memoreal]`, VS Code `servers`+`mcpServers`, Zed `context_servers`, Goose `extensions.memoreal`, Amp `amp.mcpServers`, and Windows `cmd /c npx` stdio shims) with `.bak` backups -> `provisionMemorealAgentAssets` installs `memoreal-hook.mjs`, `memoreal-ns.mjs`, `memoreal-ns`, and `memoreal-ns.cmd` and wires pure-Node `settings.json` hook commands + skills/rules across harnesses.
6. **Callers & consumers checked**:
   - Preserves `.claude.json` update-only-when-existing contract (`test/config-store.test.mjs:638-658`), `mcpServers.memoreal.type === 'http'` on `.vscode/mcp.json` & Claude Desktop (`L624-636`), and `sh -c` execution of raw `hooks/hooks.json` (`test/hooks-onboarding.test.mjs:385-559`).

---

### Problem Solver Decision Record

- **Broken Assumption & Escape Altitude $L^*$**: Shatters the assumption that lifecycle hooks must be POSIX `/bin/sh` + `jq` scripts and that 17 AI harnesses require 17 bespoke imperative functions (`L23` Substrate Shift to pure-Node `bin/memoreal-hook.mjs` + `L19` Declarative `HARNESS_REGISTRY` Table).
- **Concept-Tree Occam Prune**: Pruned external TOML/YAML parser npm dependencies (`@iarna/toml`, `yaml`) in favor of deterministic 30-line section-scoped TOML (`[mcp_servers.memoreal]`) and YAML (`extensions:\n  memoreal:`) idempotent upserters with `.bak` backups and malformed-file preservation.
- **Unified Concept Set (Speed & Reliability)**: Fuse **Cross-OS Path Resolver (`resolveOsPaths`) + Declarative `HARNESS_REGISTRY`** with **Zero-Dependency Pure-Node Hook Runner (`bin/memoreal-hook.mjs`)**, collapsing $17 \times 3 = 51$ OS/harness paths into 1 table and 8 deterministic config adapters ($K \to 1$).
- **Rejected Epicycle & Solution Occam Delta**: Rejects Rung 6 manual per-OS user instructions and Rung 5 external shell/`jq` installers; $\Delta\text{npm dependencies} = 0$, $\Delta\text{bin scripts} = +3$ (`memoreal-hook.mjs`, `memoreal-ns.mjs`, `memoreal-ns.cmd` inside allowlisted `bin/`).
- **Chosen Mechanism**: Rung 1 declarative `HARNESS_REGISTRY` + Rung 3 pure-Node hook/namespace runners, `rundll32` Windows URL opener, and WSL browser bridge.
- **Codebase Consolidation**: Extends `src/config-store.mjs`, `src/wizard.mjs`, `src/bootstrap.mjs`, `opencode/memoreal-hooks.js`, `hooks/hooks.json`, and `README.md`.
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/hooks-onboarding.test.mjs ./test/config-store.test.mjs ./test/wizard-unit.test.mjs ./test/readme-and-install.test.mjs ./test/cross-os-harnesses.e2e.test.mjs`
  - Invariant Assertion: All 8 Claude lifecycle hooks execute via `node memoreal-hook.mjs` with zero `/bin/sh` or `jq` dependency across Windows/Linux/macOS paths; Codex `config.toml` `[mcp_servers.memoreal]` + `.codex/skills/*` + `.codex/AGENTS.md` and all 17 harnesses provision idempotently with `.bak` backups across simulated `win32` (`APPDATA`), `linux` (`XDG_CONFIG_HOME` & WSL), and `darwin`; `openUrlInBrowser` uses `rundll32` on `win32` without `&` truncation; `README.md` documents all 5 Market Tracks.
  - Regression Suite: `npm test`

---

## Questions & Answers

- **Q1: How do we make `hooks/hooks.json` work both when tested via `sh -c` on a fresh `tempHome` (`test/hooks-onboarding.test.mjs`) AND on native Windows / bare Linux without `jq`?**
  - **A1**: Replace all `jq -r` invocations inside `hooks/hooks.json` (`L46, 68, 78, 88`) with `node -e` JSON stdin parsing (eliminating `jq` everywhere while keeping `hooks/hooks.json` 100% compatible with `sh -c`), AND have `provisionMemorealAgentAssets` install `<home>/.memoreal/bin/memoreal-hook.mjs` and write pure `node "<forwardSlashedHome>/.memoreal/bin/memoreal-hook.mjs" <EventName> <Matcher> [memoreal-<tag>]` commands into `.claude/settings.json` so installed hooks run natively on Windows `cmd.exe`/PowerShell, Linux, and macOS without `/bin/sh`!

---

## Verification Criteria

1. Pure-Node `bin/memoreal-hook.mjs` and `bin/memoreal-ns.mjs` (+ `bin/memoreal-ns.cmd`) run all 8 lifecycle events and worktree-stripped namespace derivation identically across Windows (`C:\Users\...\.worktrees\...`), Linux, and macOS without `/bin/sh` or `jq`.
2. `configureDetectedIdes` and `provisionMemorealAgentAssets` support Windows (`USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `cmd /c npx`), Linux (`XDG_CONFIG_HOME`, `~/.config`), and macOS (`~/Library/Application Support`, `~/.config`) across all 17 local AI agent harnesses (`Codex` `config.toml` + `skills` + `AGENTS.md`, `Claude Code`, `Claude Desktop`, `Cursor`, `OpenCode`, `Windsurf`, `VS Code / GitHub Copilot`, `Zed`, `Gemini CLI`, `Cline`, `Roo Code`, `Kilo Code`, `Continue`, `Goose`, `Amp`, `Kiro`, `Amazon Q`, `Trae`, `Aider`) with `.bak` backups.
3. `openUrlInBrowser` uses `rundll32` (`url.dll,FileProtocolHandler`) on `win32` (preserving `&` query parameters safely) and `rundll32.exe` fallback on WSL Linux when `WSL_DISTRO_NAME` is set.
4. `README.md` documents The 5 Market Tracks & Automated Onboarding Showcases, Windows/Linux/macOS setup, and Codex + all 17 local AI agent harnesses, and `npm test` passes 100% (`0` failures).

---

## Workstream Manifest

```json
{
  "prdId": "005-cross-os-codex-all-harnesses",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/feat-cross-os-all-harnesses",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Pure-Node Cross-Platform Hook & Namespace Runners (bin/memoreal-hook.mjs, bin/memoreal-ns.mjs, bin/memoreal-ns.cmd, hooks/hooks.json)",
      "description": "Create zero-dependency Node hook and namespace runners that work natively on Windows, Linux, and macOS without /bin/sh or jq, and remove jq dependency from hooks/hooks.json.",
      "atomicChanges": [
        "bin/memoreal-ns.mjs & bin/memoreal-ns.cmd: create cross-platform Node namespace resolver normalizing `\\\\` -> `/`, stripping `/.worktrees/*`, `/.claude/worktrees/*`, `/.opencode/worktrees/*`, and `/.codex/worktrees/*`, and converting Windows drive colons and `/` to `-` (`C:\\\\Users\\\\alice\\\\repo` -> `C-Users-alice-repo`, `/Users/alice/repo` -> `-Users-alice-repo`), plus Windows `.cmd` wrapper.",
        "bin/memoreal-hook.mjs: create zero-dependency Node CLI (`node memoreal-hook.mjs <EventName> [Matcher] [Marker]`) resolving `MEMOREAL_HOME`/`USERPROFILE`/`HOME`, reading `.memoreal/config.env` & `.memoria/config.env` with placeholder filtering, parsing JSON stdin natively without `jq`, handling Windows `\\\\` and POSIX `/` paths, and emitting exact `[memoreal-*]` prompts across `SessionStart`, `PreCompact`, `PostCompact`, `UserPromptSubmit`, `PostToolUse` (`TaskCreate`, `Write`, `Edit`, `Read`), `TaskCompleted`, and `Stop` (staying 100% silent when unregistered except `SessionStart` 3-Click Wizard).",
        "hooks/hooks.json (L46, L68, L78, L88): replace `jq -r` stdin pipes with `node -e` JSON parsing and add `*/.codex/worktrees/*` stripping so `hooks/hooks.json` works on bare Linux/macOS without `jq` while preserving all `sh -c` behavior.",
        "test/hooks-onboarding.test.mjs: add unit tests executing `node bin/memoreal-hook.mjs` directly (zero `sh`, zero `jq`) across all 8 hook events with Windows (`C:\\\\Users\\\\alice\\\\repo\\\\design-log\\\\001.md`) and Linux/macOS paths, unregistered silence, placeholder keys, and `bin/memoreal-ns.mjs` Windows/POSIX worktree stripping."
      ],
      "ownedFiles": [
        "bin/memoreal-ns.mjs",
        "bin/memoreal-ns.cmd",
        "bin/memoreal-hook.mjs",
        "hooks/hooks.json",
        "test/hooks-onboarding.test.mjs"
      ],
      "readOnlyContext": [
        "prd/005-cross-os-codex-all-harnesses.md",
        "bin/memoreal-ns"
      ],
      "verifyCmd": "node --test ./test/hooks-onboarding.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Windows Backslash & Linux XDG_CONFIG_HOME Support in opencode/memoreal-hooks.js",
      "description": "Normalize Windows backslashes, drive letters, USERPROFILE, and Linux XDG_CONFIG_HOME in OpenCode plugin hooks.",
      "atomicChanges": [
        "opencode/memoreal-hooks.js (L75-L86): normalize `\\\\` to `/` in `PLAN_PATH_REGEX`, `SYSTEM_SKILL_PATH_REGEX`, `buildReadSuffix`, `buildWriteSuffix`, `buildEditSuffix`, and `deriveNamespace(cwd)` (stripping `/.worktrees/*`, `/.claude/worktrees/*`, `/.opencode/worktrees/*`, `/.codex/worktrees/*` on both Windows `C:\\\\...` and POSIX `/...` paths and replacing `:` and `/` with `-`).",
        "opencode/memoreal-hooks.js (L99-L145): support `process.env.USERPROFILE` on Windows alongside `MEMOREAL_HOME`, `HOME`, and `homedir()` in `resolveCloudConfig`.",
        "test/opencode-win-linux.test.mjs: create unit tests verifying `deriveNamespace` on Windows `C:\\\\Users\\\\alice\\\\repo\\\\.worktrees\\\\feat-1` and Linux `/home/alice/repo/.codex/worktrees/feat-1`, Windows backslash plan/doc detection (`design-log\\\\001-plan.md`, `README.md`), and `USERPROFILE` config resolution."
      ],
      "ownedFiles": [
        "opencode/memoreal-hooks.js",
        "test/opencode-win-linux.test.mjs"
      ],
      "readOnlyContext": [
        "prd/005-cross-os-codex-all-harnesses.md"
      ],
      "verifyCmd": "node --test ./test/opencode-win-linux.test.mjs ./test/hooks-onboarding.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 0,
      "layer": "interfaces_first",
      "dependsOn": [],
      "title": "Cross-OS Path Resolver, Codex config.toml & Declarative 17-Harness Registry in src/config-store.mjs",
      "description": "Support Windows (APPDATA/LOCALAPPDATA/USERPROFILE + cmd /c npx), Linux (XDG_CONFIG_HOME), and macOS across Codex (config.toml) and all 17 local AI agent harnesses.",
      "atomicChanges": [
        "src/config-store.mjs (L56-L60, L227): export `resolveOsPaths({ homeDir, env, platform })` resolving `home` (`homeDir || env.MEMOREAL_HOME || env.HOME || env.USERPROFILE || os.homedir()`), `xdgConfig` (`env.XDG_CONFIG_HOME || path.join(home, '.config')`), `appData` (`env.APPDATA || path.join(home, 'AppData', 'Roaming')`), `localAppData` (`env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')`), and OS-specific VS Code `User` & `globalStorage` directories; update `resolveEffectiveApiUrl` default (`L227`) to `'https://memoreal.kolivri.com'`.",
        "src/config-store.mjs: export `HARNESS_REGISTRY` and upgrade `configureDetectedIdes({ apiKey, apiUrl, homeDir, env, preferredTool, platform })` to support: (1) OpenAI Codex `<CODEX_HOME || home/.codex>/config.toml` idempotent `[mcp_servers.memoreal]` TOML upserter with `.bak` backup + `.codex/mcp.json`, (2) OpenCode (`xdgConfig/opencode` + `win32` `appData/opencode`), (3) Cursor, (4) Windsurf, (5) VS Code/Copilot (`~/.vscode/mcp.json` + OS `Code/User/mcp.json` writing both `servers.memoreal` & `mcpServers.memoreal`), (6) Claude Desktop (`darwin`/`linux` XDG/`win32` `appData` & `localAppData`), (7) Claude Code (`.claude.json` only when existing), (8) Zed (`context_servers.memoreal` in `xdgConfig/zed/settings.json` & `win32` `appData/Zed/settings.json`), (9) Gemini CLI (`~/.gemini/settings.json`), (10-12) Cline, Roo Code & Kilo Code (`globalStorage` stdio with `cmd /c npx` on `win32`), (13) Continue (`~/.continue/mcpServers/memoreal.json`), (14) Goose (`goose/config.yaml` `extensions.memoreal` with `.bak`), (15) Amp (`amp/settings.json` `amp.mcpServers`), and (16-17) Kiro (`~/.kiro/settings/mcp.json`), Amazon Q (`~/.aws/amazonq/mcp.json`), Trae (`Trae/User/mcp.json`).",
        "src/config-store.mjs#provisionMemorealAgentAssets: install `memoreal-ns`, `memoreal-ns.mjs`, `memoreal-ns.cmd`, and `memoreal-hook.mjs` into `<home>/.memoreal/bin/`, rewrite merged `.claude/settings.json` hook commands to cross-platform `node \"<forwardSlashedHome>/.memoreal/bin/memoreal-hook.mjs\" <EventName> <Matcher> <Marker>` (deduplicating `[memoreal-*]`), and provision skills/rules with `.bak` backups across OpenCode (`xdgConfig` + `win32` `appData`), Claude Code, Cursor, Codex (`.codex/AGENTS.md` + `.codex/skills/*` + `CODEX_HOME`), Windsurf (`memories/global_rules.md`), Gemini CLI (`.gemini/GEMINI.md`), Amp (`amp/AGENTS.md`), Kiro (`.kiro/steering/memoreal.md`), Aider (`CONVENTIONS.md`), and project `.github/copilot-instructions.md` / `.clinerules` / `.roorules` when parent markers exist.",
        "test/config-store.test.mjs: update `L406` default URL assertion to `'https://memoreal.kolivri.com'` and add unit tests covering simulated `win32` (`APPDATA`, `USERPROFILE`, `cmd /c npx`), `linux` (`XDG_CONFIG_HOME`), and `darwin` across Codex `config.toml` (`[mcp_servers.memoreal]` idempotent upsert preserving existing TOML sections + `.codex/skills/`), Zed `context_servers`, VS Code `Code/User/mcp.json`, Cline/Roo/Kilo `globalStorage`, Continue, Goose `config.yaml`, Gemini CLI, Amp, Kiro, Amazon Q, Trae, and pure-Node `.claude/settings.json` hook commands."
      ],
      "ownedFiles": [
        "src/config-store.mjs",
        "test/config-store.test.mjs"
      ],
      "readOnlyContext": [
        "prd/005-cross-os-codex-all-harnesses.md",
        "hooks/hooks.json",
        "CLAUDE.md",
        "rules/memoreal.mdc"
      ],
      "verifyCmd": "node --test ./test/config-store.test.mjs"
    },
    {
      "id": "WS-3",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Document 5 Market Tracks, Cross-OS & 17 Harnesses in README.md and Harden install.sh + bin/memoreal-ns",
      "description": "Save The 5 Market Tracks & Automated Feature Showcases into README.md alongside Windows/Linux/macOS & Codex/17-harness setup, update install.sh + POSIX namespace scripts, and verify with unit tests.",
      "atomicChanges": [
        "README.md: update default URL to `https://memoreal.kolivri.com`, add a dedicated `## The 5 Market Tracks & Automated Feature Showcases` section (`1. Software Developers & Engineering Teams [organizational]`, `2. Automated Call & Customer Support Centers [support]`, `3. Autonomous & Multi-Agent Builders [operational]`, `4. Sales, CRM & RevOps AI [sales]`, `5. Security- & Compliance-First Organizations [research]`), and document Windows (`PowerShell` / `%APPDATA%`), Linux (`$XDG_CONFIG_HOME` / WSL), macOS, OpenAI Codex (`~/.codex/config.toml`), and all 17 supported local AI agent harnesses.",
        "install.sh (L11, L30): update default URL from `https://memoria.kolivri.com/v1/mcp` to `https://memoreal.kolivri.com/v1/mcp`, honor `${XDG_CONFIG_HOME:-$HOME/.config}/opencode`, and copy `memoreal-ns.mjs`, `memoreal-ns.cmd`, and `memoreal-hook.mjs` into `$BIN_DIR` when present.",
        "bin/memoreal-ns & bin/memoria-ns: normalize `\\\\` to `/`, strip `*/.codex/worktrees/*` alongside `.worktrees/*`, `.claude/worktrees/*`, and `.opencode/worktrees/*`, and convert `:` and `/` to `-` for Git-Bash/MSYS/WSL parity.",
        "test/readme-and-install.test.mjs: create unit tests verifying `README.md` documents all 5 Market Tracks (`organizational`, `support`, `operational`, `sales`, `research`), Windows/Linux/macOS, Codex `config.toml`, and 17 harnesses; `install.sh` passes `bash -n` and defaults to `https://memoreal.kolivri.com/v1/mcp` with `$XDG_CONFIG_HOME`; and `bin/memoreal-ns` strips `/.codex/worktrees/` and Windows drive colons."
      ],
      "ownedFiles": [
        "README.md",
        "install.sh",
        "bin/memoreal-ns",
        "bin/memoria-ns",
        "test/readme-and-install.test.mjs"
      ],
      "readOnlyContext": [
        "prd/005-cross-os-codex-all-harnesses.md"
      ],
      "verifyCmd": "node --test ./test/readme-and-install.test.mjs"
    },
    {
      "id": "WS-4",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0", "WS-2"],
      "title": "Expand 17-Harness Slug Normalizer, Windows rundll32 + WSL Browser Opener & Windows Namespace Normalization",
      "description": "Support all 17 harness slugs and safe Windows/WSL browser opening in src/wizard.mjs, plus Windows drive-letter & .codex/worktrees normalization in src/bootstrap.mjs.",
      "atomicChanges": [
        "src/wizard.mjs#normalizeClientToolSlug (L17-L28): recognize all 17+ local AI agent harnesses (`opencode`, `cursor`, `claude-code`, `claude-desktop`, `vscode`, `windsurf`, `zed`, `codex`, `gemini`, `cline`, `roo-code`, `kilo-code`, `continue`, `goose`, `amp`, `kiro`, `amazon-q`, `trae`, `aider`), and update `--help` / wizard prompts accordingly.",
        "src/wizard.mjs#openUrlInBrowser (L98-L115): on `win32`, spawn `rundll32` with `['url.dll,FileProtocolHandler', targetUrl]` (preventing `cmd.exe` from splitting URLs on `&` query parameters); on `linux` when `env.WSL_DISTRO_NAME || env.WSL_INTEROP` is set, spawn `rundll32.exe` with `['url.dll,FileProtocolHandler', targetUrl]` so WSL opens the Windows host browser cleanly.",
        "src/bootstrap.mjs#deriveProjectNamespace (L118-L157): strip `/.codex/worktrees/*` and convert Windows drive colons (`C:/...` -> `C-...`) so Windows namespaces contain zero `:` characters.",
        "test/wizard-unit.test.mjs: update `openUrlInBrowser` `win32` assertion to `rundll32` (`['url.dll,FileProtocolHandler', testUrl]`), add WSL (`WSL_DISTRO_NAME: 'Ubuntu'`) and multi-query `&tool=codex` URL tests, test all 17 slugs in `normalizeClientToolSlug`, and verify Windows `C:\\\\Users\\\\alice\\\\repo\\\\.codex\\\\worktrees\\\\feat` namespace derivation."
      ],
      "ownedFiles": [
        "src/wizard.mjs",
        "src/bootstrap.mjs",
        "test/wizard-unit.test.mjs"
      ],
      "readOnlyContext": [
        "prd/005-cross-os-codex-all-harnesses.md",
        "src/config-store.mjs"
      ],
      "verifyCmd": "node --test ./test/wizard-unit.test.mjs ./test/bootstrap.test.mjs"
    },
    {
      "id": "WS-5",
      "wave": 2,
      "layer": "consumers_after",
      "dependsOn": ["WS-0", "WS-1", "WS-2", "WS-3", "WS-4"],
      "title": "End-to-End Windows, Linux/WSL & macOS + Codex & 17-Harness Onboarding Suite (test/cross-os-harnesses.e2e.test.mjs)",
      "description": "Execute end-to-end CLI setup, OAuth device pairing, pure-Node hook execution, Codex config.toml, and all 17 AI agent harnesses across simulated Windows, Linux/WSL, and macOS environments.",
      "atomicChanges": [
        "test/cross-os-harnesses.e2e.test.mjs: create end-to-end flow suite exercising `runCliSetupWizard` and `createConnectWizardController` across (1) simulated Windows (`platform: 'win32'`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `cmd /c npx` stdio entries, `rundll32` OAuth launch, `memoreal-ns.cmd` & `node memoreal-hook.mjs` execution without `sh`/`jq`), (2) simulated Linux + WSL (`platform: 'linux'`, `XDG_CONFIG_HOME`, `WSL_DISTRO_NAME`), and (3) simulated macOS (`platform: 'darwin'`), asserting valid configs, `.bak` backups, and provisioned rules/skills across Codex (`config.toml` `[mcp_servers.memoreal]` + `.codex/skills/` + `.codex/AGENTS.md`) and all 17 harnesses, plus asserting `README.md` contains all 5 Market Tracks."
      ],
      "ownedFiles": [
        "test/cross-os-harnesses.e2e.test.mjs"
      ],
      "readOnlyContext": [
        "prd/005-cross-os-codex-all-harnesses.md",
        "src/config-store.mjs",
        "src/wizard.mjs",
        "bin/memoreal-hook.mjs",
        "README.md"
      ],
      "verifyCmd": "node --test ./test/cross-os-harnesses.e2e.test.mjs"
    }
  ]
}
```
