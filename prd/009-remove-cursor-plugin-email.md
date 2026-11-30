# 009 — Remove Personal Email from `.cursor-plugin/plugin.json`

Today: 2026-11-30
**Status**: Approved Architecture & Workstream Manifest
**Repository**: `memoria-mcp` (`@kolivri/memoreal-mcp`)
**Worktree**: `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/fix-plugin-json-email`
**Branch**: `fix/plugin-json-email`

---

## Pre-Design Checkpoint

1. **Fields & files verified**: `.cursor-plugin/plugin.json` (`lines 6-9`) currently contains `"author": { "name": "Kolivri", "email": "stas@kolivri.com" }`, whereas `.claude-plugin/plugin.json` (`lines 5-8`) uses `"author": { "name": "Kolivri", "url": "https://memoreal.kolivri.com" }` with no email field.
2. **States & constraints verified**: Cursor plugin manifest schema marks `author.email` as optional (`author.name` + `author.url` or `author.name` alone is valid).
3. **Referenced functions verified**: Verified `test/unified-plugin-parity.e2e.test.mjs` (`lines 432-450`) and `test/readme-and-install.test.mjs` (`lines 125-155`).
4. **Concrete `file#symbol` references**: `.cursor-plugin/plugin.json#author` (`lines 6-9`), `test/readme-and-install.test.mjs` (`describe('Claude Code Plugin Manifest')`).
5. **Complete lifecycle traced end-to-end**: Remove `"email"` from `.cursor-plugin/plugin.json#author` (aligning with `.claude-plugin/plugin.json` `"url": "https://memoreal.kolivri.com"`), assert zero personal email across all packaged plugin manifests in `test/readme-and-install.test.mjs`, verify `npm test` + `critic`, and merge to `main`.
6. **Callers & consumers checked**: Cross-repo grep confirmed `.cursor-plugin/plugin.json:8` was the sole remaining runtime file in `memoria-mcp` containing that email.

---

### Problem Solver Decision Record

- **Broken Assumption & Escape Altitude**: Plugin manifests do not require a personal developer email when company name and canonical URL (`https://memoreal.kolivri.com`) identify the publisher (`L4` Schema Hygiene).
- **Concept-Tree Occam Prune**: Direct field replacement (`author.email` removed, aligned with `.claude-plugin/plugin.json`) + unit assertion across all packaged manifests.
- **Unified Concept Set (Speed & Reliability)**: Single unified `author: { name: "Kolivri", url: "https://memoreal.kolivri.com" }` shape across `.cursor-plugin/plugin.json` and `.claude-plugin/plugin.json`.
- **Rejected Epicycle & Solution Occam Delta**: $\Delta\text{files} = 0$, $\Delta\text{fields} = 0$.
- **Chosen Mechanism**: Rung 1 static manifest cleanup + regression assertion.
- **Codebase Consolidation**: Extends existing plugin manifest suite in `test/readme-and-install.test.mjs`.
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/readme-and-install.test.mjs`
  - Invariant Assertion: `JSON.parse(fs.readFileSync('.cursor-plugin/plugin.json')).author.email === undefined` and zero `@kolivri.com` email across `.cursor-plugin/plugin.json`, `.claude-plugin/plugin.json`, `manifest.json`, `server.json`, `package.json`, and `README.md`.
  - Regression Suite: `npm test`

---

## Questions & Answers

- **Q1: Should `author.url` be set on `.cursor-plugin/plugin.json` to match `.claude-plugin/plugin.json`?**
  - **A1**: Yes — `{ "name": "Kolivri", "url": "https://memoreal.kolivri.com" }` aligns `.cursor-plugin/plugin.json` with `.claude-plugin/plugin.json` while removing `author.email`.

---

## Verification Criteria

1. `.cursor-plugin/plugin.json` contains no `email` property and no personal email address.
2. `node --test ./test/readme-and-install.test.mjs` and `npm test` pass (`0` failures).

---

## Workstream Manifest

```json
{
  "prdId": "009-remove-cursor-plugin-email",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/fix-plugin-json-email",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "consumers_after",
      "dependsOn": [],
      "title": "Remove author.email from .cursor-plugin/plugin.json & Add Manifest Privacy Test",
      "description": "Remove author.email from .cursor-plugin/plugin.json and add an end-to-end manifest privacy test in test/readme-and-install.test.mjs.",
      "instructions": "1. Read `.cursor-plugin/plugin.json` (`L1-L26`) and `test/readme-and-install.test.mjs` (`L120-L165`).\n2. In `.cursor-plugin/plugin.json` (`L6-L9`): remove `\"email\"` from `\"author\"`, replacing it with `\"url\": \"https://memoreal.kolivri.com\"` so `author` is `{ \"name\": \"Kolivri\", \"url\": \"https://memoreal.kolivri.com\" }`.\n3. In `test/readme-and-install.test.mjs`: add an `it('ensures .cursor-plugin/plugin.json and all packaged manifests omit personal email addresses', ...)` end-to-end check asserting `cursorPlugin.author.email === undefined`, `cursorPlugin.author.name === 'Kolivri'`, and none of `['.cursor-plugin/plugin.json', '.claude-plugin/plugin.json', 'manifest.json', 'server.json', 'package.json', 'README.md']` contain `'@kolivri.com'`.\n4. Run `node --test ./test/readme-and-install.test.mjs` and confirm 100% pass.",
      "atomicChanges": [
        ".cursor-plugin/plugin.json: remove `author.email` and align `author` with `{ \"name\": \"Kolivri\", \"url\": \"https://memoreal.kolivri.com\" }`.",
        "test/readme-and-install.test.mjs: add e2e manifest privacy test verifying `.cursor-plugin/plugin.json` and all packaged manifests omit `@kolivri.com` email addresses."
      ],
      "ownedFiles": [
        ".cursor-plugin/plugin.json",
        "test/readme-and-install.test.mjs"
      ],
      "readOnlyContext": [
        "prd/009-remove-cursor-plugin-email.md"
      ],
      "verifyCmd": "node --test ./test/readme-and-install.test.mjs"
    }
  ]
}
```
