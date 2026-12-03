# 013 — Remove Legacy `/memoria-*` Slash Commands & Clean Stale Command Installs

Today: 2026-12-03

## Pre-Design Checkpoint

1. **Files, schemas & package contracts verified**:
   - Verified `skills/` directory (`skills/memoreal-{connect,doctor,sync,sync-code,wrap-up}` and legacy `skills/memoria-{connect,doctor,sync,sync-code,wrap-up}`).
   - Verified `install.sh` (`L467-L480` command loop, `L958` summary banner) and `src/config-store.mjs#provisionMemorealAgentAssets` (`L1306-L1308`, `L1460-L1463`, `L1497-L1500`).
   - Verified `0` database tables/columns changed (`0` fields changed) and `0` npm dependencies added.
2. **States and constraints verified**:
   - Local `mcp.memoria` engine configuration (`http://127.0.0.1:3000/v1/mcp` in `opencode.json` and `install.sh`) is an MCP server entry, NOT a slash command, and remains 100% preserved.
   - `src/server.mjs:424` internal MCP `prompts/get` backward compatibility (`test/memoria-mcp.test.mjs:536`) is preserved.
3. **Every referenced function behaves as claimed**: Read `install.sh`, `src/config-store.mjs`, `skills/memoreal-connect/SKILL.md`, `agents/memoreal.md`, `test/connect-wizard.test.mjs:837-850`, and `test/readme-and-install.test.mjs:1124-1145`.
4. **Concrete `file#symbol` references**: Inline `### [WS-X]` turnkey instructions below specify exact files and line ranges.
5. **Complete lifecycle traced end-to-end**:
   - `skills/memoria-*` directories removed from repo -> `install.sh` and `provisionMemorealAgentAssets` install only `/memoreal-*` commands (`memoreal-connect`, `memoreal-doctor`, `memoreal-sync`, `memoreal-sync-code`, `memoreal-wrap-up`) and actively delete any stale `memoria-{connect,doctor,sync,sync-code,wrap-up}.md` command files and `skills/memoria-*` / `source-command-memoria-*` directories from user environments.
6. **Callers and consumers checked**: Grepped `memoria-(connect|doctor|sync|wrap-up)` across `src/`, `skills/`, `agents/`, `install.sh`, and `test/`.

### Problem Solver Decision Record
- **Broken Assumption & Escape Altitude**: Shattered the assumption that keeping duplicate `/memoria-*` slash-command files alongside `/memoreal-*` is harmless (`L8` Command Surface Hygiene — duplicate legacy commands clutter OpenCode/Claude slash menus and re-appear on every `install.sh` run unless actively pruned).
- **Concept-Tree Occam Prune**: Pruned deprecation wrappers in favor of deleting the 5 legacy `skills/memoria-*` directories (`-5` files) and pruning stale `memoria-*` command/skill artifacts during `install.sh` and `provisionMemorealAgentAssets`.
- **Unified Concept Set (Speed & Reliability)**: Single canonical `/memoreal-*` command set (`5` commands instead of `10`, $2 \to 1$ collapse) + idempotent stale-command cleanup on install.
- **Rejected Epicycle & Solution Occam Delta**: Rejected keeping hidden alias markdown files; $\Delta\text{files} = -4$ net (`-5` legacy skill files, `+1` PRD).
- **Chosen Mechanism**: `Rung 0` file removal + deterministic stale-file unlink list `LEGACY_MEMORIA_COMMANDS = ['memoria-connect', 'memoria-doctor', 'memoria-sync', 'memoria-sync-code', 'memoria-wrap-up']`.
- **Codebase Consolidation**: Eliminates 5 duplicated `SKILL.md` files that had to be maintained in lockstep with `skills/memoreal-*`.
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/readme-and-install.test.mjs ./test/connect-wizard.test.mjs ./test/opencode-connect-auto-poll.e2e.test.mjs`
  - Invariant Assertion: `fs.readdirSync('skills')` contains zero `memoria-*` entries, and running `install.sh` or `provisionMemorealAgentAssets` removes pre-existing `commands/memoria-*.md` and `skills/memoria-*` while installing all 5 `/memoreal-*` commands.
  - Regression Suite: `node --test --test-concurrency=2 ./test/*.test.mjs`

## Questions & Answers

None (`openQuestions: 0`).

## Detailed Workstream Slices

### [WS-0] Delete Legacy `skills/memoria-*` Slash-Command Files
1. Read `skills/memoria-connect/SKILL.md` (offset: 1, limit: 20), `skills/memoria-doctor/SKILL.md` (offset: 1, limit: 20), `skills/memoria-sync/SKILL.md` (offset: 1, limit: 20), `skills/memoria-sync-code/SKILL.md` (offset: 1, limit: 20), and `skills/memoria-wrap-up/SKILL.md` (offset: 1, limit: 20) in one parallel batch.
2. Delete all 5 legacy skill directories/files using `rm -rf skills/memoria-connect skills/memoria-doctor skills/memoria-sync skills/memoria-sync-code skills/memoria-wrap-up`.
3. Run `node --test ./test/memoria-mcp.test.mjs`.

### [WS-1] Active Stale `memoria-*` Command Cleanup in `install.sh` & `provisionMemorealAgentAssets`
1. Read `skills/memoreal-connect/SKILL.md` (offset: 1, limit: 20), `agents/memoreal.md` (offset: 1, limit: 145), `install.sh` (offset: 465, limit: 25), `install.sh` (offset: 948, limit: 20), `src/config-store.mjs` (offset: 1300, limit: 20), `src/config-store.mjs` (offset: 1458, limit: 48), and `test/readme-and-install.test.mjs` (offset: 1120, limit: 45) in one parallel batch.
2. In `skills/memoreal-connect/SKILL.md` (`L3`, `L9`):
   - Remove ` (legacy alias: /memoria-connect)` from frontmatter `description` (`L3`) and remove the `> **Note**: .../memoria-connect...` blockquote (`L9-L10`).
3. In `agents/memoreal.md` (`L14`, `L76`, `L132`, `L133`):
   - Remove ` (or \`/memoria-connect\`)`, ` (or \`/memoria-wrap-up\`)`, and ` (or \`/memoria-doctor\`)` so only `/memoreal-*` commands are referenced.
4. In `install.sh` (`L470-L480` and `L958`):
   - Right after `mkdir -p "$COMMANDS_DIR" "$OPENCODE_DIR/commands"` (`L470`), remove stale legacy `memoria-*` command and skill files:
     ```bash
     for LEGACY_CMD in memoria-connect memoria-doctor memoria-sync memoria-sync-code memoria-wrap-up; do
       rm -f "$COMMANDS_DIR/$LEGACY_CMD.md" "$OPENCODE_DIR/commands/$LEGACY_CMD.md"
       rm -rf "$OPENCODE_DIR/skills/$LEGACY_CMD" "$HOME/.claude/skills/$LEGACY_CMD" "$HOME/.codex/skills/$LEGACY_CMD" "$HOME/.agents/skills/$LEGACY_CMD" "$HOME/.agents/skills/source-command-$LEGACY_CMD"
     done
     ```
   - At `L958`, change `echo "  Commands:  /memoreal-connect, /memoreal-sync, /memoreal-sync-code, /memoreal-wrap-up, /memoreal-doctor (aliases: /memoria-*)"` to `echo "  Commands:  /memoreal-connect, /memoreal-sync, /memoreal-sync-code, /memoreal-wrap-up, /memoreal-doctor"`.
5. In `src/config-store.mjs` (`provisionMemorealAgentAssets`, around `L1306-L1312`, `L1460-L1464`, `L1497-L1500`):
   - Define `const LEGACY_MEMORIA_SKILL_NAMES = ['memoria-connect', 'memoria-doctor', 'memoria-sync', 'memoria-sync-code', 'memoria-wrap-up'];` and helper `removeLegacyMemoriaCommands(baseDir)`: removes `commands/<name>.md`, `skills/<name>`, and `skills/source-command-<name>` under `baseDir` via `fs.rmSync(..., { recursive: true, force: true })` inside `try/catch`.
   - Call `removeLegacyMemoriaCommands(opDir)` for touched OpenCode dirs, `removeLegacyMemoriaCommands(claudeDir)` for touched Claude dir, `removeLegacyMemoriaCommands(codexDir)` for touched Codex dir, and also clean `path.join(resolvedHome, '.agents', 'skills', ...)` when `.agents/skills` exists.
6. In `test/readme-and-install.test.mjs` (`L1120+`):
   - Update `memoreal-connect-helper and Connect Skills Verification` to verify `skills/memoreal-connect/SKILL.md` (without referencing removed `skills/memoria-connect/SKILL.md`), assert `skills/` has zero `memoria-*` directories, and verify `provisionMemorealAgentAssets` removes pre-seeded `commands/memoria-connect.md` and `skills/memoria-doctor`!
7. Run `node --test ./test/readme-and-install.test.mjs`.

### [WS-2] End-to-End Verification of Stale `memoria-*` Slash-Command Removal
1. Read `test/connect-wizard.test.mjs` (offset: 830, limit: 40) and `test/opencode-connect-auto-poll.e2e.test.mjs` (offset: 1, limit: 180) in one parallel batch.
2. In `test/connect-wizard.test.mjs` (`L837-L850`):
   - Replace the assertion that `skills/memoria-connect/SKILL.md` exists with an assertion that `fs.existsSync(path.join(PKG_ROOT, 'skills', 'memoria-connect')) === false` and `fs.readdirSync(path.join(PKG_ROOT, 'skills')).every((d) => !d.startsWith('memoria-'))`.
3. In `test/opencode-connect-auto-poll.e2e.test.mjs`:
   - Before running `bash install.sh` in Scenario 1, pre-seed stale `.config/opencode/commands/memoria-connect.md`, `.config/opencode/commands/memoria-doctor.md`, `.claude/commands/memoria-connect.md`, and `.agents/skills/source-command-memoria-doctor/SKILL.md` inside the isolated `HOME`, and after `install.sh` completes assert all four stale `memoria-*` artifacts were removed while `.config/opencode/commands/memoreal-connect.md` exists and works end-to-end!
4. Run `node --test ./test/connect-wizard.test.mjs ./test/opencode-connect-auto-poll.e2e.test.mjs`.

## Verification Criteria
1. Zero `skills/memoria-*` directories remain in `memoria-mcp`, and `/memoreal-connect` + `install.sh` omit `/memoria-*` alias notices.
2. Both `install.sh` and `provisionMemorealAgentAssets` remove stale `commands/memoria-*.md`, `skills/memoria-*`, and `source-command-memoria-*` directories while preserving `mcp.memoria` local engine config.
3. Full test suite (`node --test --test-concurrency=2 ./test/*.test.mjs`) passes `100%`.

## Workstream Manifest

```json
{
  "prdId": "013-remove-legacy-memoria-commands",
  "targetBranch": "fix/remove-legacy-memoria-commands",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/fix-remove-memoria-commands",
  "openQuestions": 0,
  "integrationVerifyCmd": "node --test --test-concurrency=2 ./test/*.test.mjs",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "architecture_base",
      "dependsOn": [],
      "title": "Remove all 5 legacy skills/memoria-* markdown command directories",
      "description": "Delete skills/memoria-connect, memoria-doctor, memoria-sync, memoria-sync-code, and memoria-wrap-up so only /memoreal-* commands exist.",
      "atomicChanges": [
        "skills/memoria-connect/SKILL.md & skills/memoria-doctor/SKILL.md: delete legacy `/memoria-connect` and `/memoria-doctor` command markdown files.",
        "skills/memoria-sync/SKILL.md, skills/memoria-sync-code/SKILL.md & skills/memoria-wrap-up/SKILL.md: delete remaining legacy `/memoria-*` command markdown files."
      ],
      "ownedFiles": [
        "skills/memoria-connect/SKILL.md",
        "skills/memoria-doctor/SKILL.md",
        "skills/memoria-sync/SKILL.md",
        "skills/memoria-sync-code/SKILL.md",
        "skills/memoria-wrap-up/SKILL.md"
      ],
      "readOnlyContext": [
        "test/memoria-mcp.test.mjs"
      ],
      "verifyCmd": "node --test ./test/memoria-mcp.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 0,
      "layer": "providers_parallel",
      "dependsOn": [],
      "title": "Prune stale memoria-* commands in install.sh & provisionMemorealAgentAssets and update unit tests",
      "description": "Remove /memoria-* alias references and actively clean stale commands/memoria-*.md and skills/memoria-* on install and asset provisioning.",
      "atomicChanges": [
        "skills/memoreal-connect/SKILL.md & agents/memoreal.md: remove legacy `/memoria-*` command alias references.",
        "install.sh & src/config-store.mjs: actively delete stale `commands/memoria-*.md`, `skills/memoria-*`, and `source-command-memoria-*` during installation and `provisionMemorealAgentAssets`.",
        "test/readme-and-install.test.mjs: update skill verification tests to assert zero `skills/memoria-*` and verify stale `memoria-*` command cleanup."
      ],
      "ownedFiles": [
        "skills/memoreal-connect/SKILL.md",
        "agents/memoreal.md",
        "install.sh",
        "src/config-store.mjs",
        "test/readme-and-install.test.mjs"
      ],
      "readOnlyContext": [],
      "verifyCmd": "node --test ./test/readme-and-install.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 1,
      "layer": "consumers_after",
      "dependsOn": ["WS-0", "WS-1"],
      "title": "End-to-end verification of legacy memoria-* command removal across install.sh and skills",
      "description": "Update connect-wizard and opencode-connect-auto-poll E2E suites to verify legacy memoria-* commands are absent and actively removed on install.",
      "atomicChanges": [
        "test/connect-wizard.test.mjs & test/opencode-connect-auto-poll.e2e.test.mjs: add end-to-end assertions verifying `install.sh` deletes pre-existing `memoria-*` commands and `skills/` contains only `memoreal-*`."
      ],
      "ownedFiles": [
        "test/connect-wizard.test.mjs",
        "test/opencode-connect-auto-poll.e2e.test.mjs"
      ],
      "readOnlyContext": [
        "install.sh",
        "src/config-store.mjs",
        "skills/memoreal-connect/SKILL.md"
      ],
      "verifyCmd": "node --test ./test/connect-wizard.test.mjs ./test/opencode-connect-auto-poll.e2e.test.mjs"
    }
  ]
}
```

## Implementation Results

- **Status:** Complete
- **Branch:** `fix/remove-legacy-memoria-commands`
- **Waves Executed:** Wave 0 (`WS-0`, `WS-1`), Wave 1 (`WS-2`)
- **Tests:** `440/440` passing across `73` suites (`node --test --test-concurrency=2 ./test/*.test.mjs`), including `43/43` in `test/readme-and-install.test.mjs` and `8/8` in `test/connect-wizard.test.mjs` + `test/opencode-connect-auto-poll.e2e.test.mjs`.
- **Summary of Deviations from Initial Design:** Replaced `node -e` in `WS-0` `verifyCmd` with `node --test ./test/memoria-mcp.test.mjs` (`14/14`) to comply with worker shell-discovery restrictions.
