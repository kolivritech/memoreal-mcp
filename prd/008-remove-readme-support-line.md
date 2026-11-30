# 008 — Remove Support Email & WhatsApp Line from `README.md`

Today: 2026-11-30
**Status**: Approved Architecture & Workstream Manifest
**Repository**: `memoria-mcp` (`@kolivri/memoreal-mcp`)
**Worktree**: `/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/fix-readme-support-line`
**Branch**: `fix/readme-support-line`

---

## Pre-Design Checkpoint

1. **Fields & files verified**: `README.md` (`line 10`) contains `- **Support**: \`stas@kolivri.com\` · WhatsApp \`054-787-5670\``.
2. **States & constraints verified**: `test/readme-and-install.test.mjs` (`lines 14-80`) verifies `README.md` sections with zero dependency on line 10.
3. **Referenced functions verified**: Read `README.md` (`lines 1-25`) and `test/readme-and-install.test.mjs` (`lines 1-65`).
4. **Concrete `file#symbol` references**: `README.md` (`line 10`), `test/readme-and-install.test.mjs` (`describe('README.md Documentation')`).
5. **Complete lifecycle traced end-to-end**: Remove line 10 in `README.md` -> assert absence in `test/readme-and-install.test.mjs` -> pass `npm test` & `critic` -> merge to `main` & push `origin/main`.
6. **Callers & consumers checked**: Grep across `memoria-mcp`, `ai-long-term-memory-memoria`, and `memoria-cloud-access` confirmed `memoria-mcp/README.md:10` is the sole README occurrence.

---

### Problem Solver Decision Record

- **Broken Assumption & Escape Altitude**: Personal phone/email contact details do not belong in public package `README.md` headers.
- **Concept-Tree Occam Prune**: Direct line removal (`-1` line) + regression test assertion.
- **Unified Concept Set (Speed & Reliability)**: Surgical removal in `README.md` + assertion in `test/readme-and-install.test.mjs`.
- **Rejected Epicycle & Solution Occam Delta**: $\Delta\text{files} = 0$, $\Delta\text{LOC} = -1$ in `README.md`.
- **Chosen Mechanism**: Exact string removal + negative substring assertion.
- **Codebase Consolidation**: Extends existing `describe('README.md Documentation')` in `test/readme-and-install.test.mjs`.
- **Verification Proof Contract**:
  - Repro Command: `node --test ./test/readme-and-install.test.mjs`
  - Invariant Assertion: `!readmeContent.includes('054-787-5670') && !readmeContent.includes('stas@kolivri.com')`.
  - Regression Suite: `npm test`

---

## Questions & Answers

- **Q1: Are there any other README files across the 3 repos containing `Support: stas@kolivri.com · WhatsApp 054-787-5670`?**
  - **A1**: Verified via cross-repo `grep`: `memoria-mcp/README.md:10` is the only README containing that line.

---

## Verification Criteria

1. `README.md` no longer contains `- **Support**: \`stas@kolivri.com\` · WhatsApp \`054-787-5670\``.
2. `node --test ./test/readme-and-install.test.mjs` and `npm test` pass (`0` failures).

---

## Workstream Manifest

```json
{
  "prdId": "008-remove-readme-support-line",
  "worktreePath": "/Users/stasarshanski/Projects/Kolivri/memoria-mcp/.worktrees/fix-readme-support-line",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "consumers_after",
      "dependsOn": [],
      "title": "Remove Support Email & WhatsApp Line from README.md & Add E2E Documentation Assertion",
      "description": "Delete line 10 ('- **Support**: `stas@kolivri.com` · WhatsApp `054-787-5670`') from README.md and add a regression check in test/readme-and-install.test.mjs.",
      "instructions": "1. Read `README.md` (`L1-L20`) and `test/readme-and-install.test.mjs` (`L14-L85`).\n2. In `README.md` (`L10`): remove the line `- **Support**: \\`stas@kolivri.com\\` · WhatsApp \\`054-787-5670\\``.\n3. In `test/readme-and-install.test.mjs` inside `describe('README.md Documentation', ...)`: add an `it('does not expose personal email or WhatsApp phone number in README.md', ...)` end-to-end documentation check asserting `!readmeContent.includes('054-787-5670')` and `!readmeContent.includes('stas@kolivri.com')`.\n4. Run `node --test ./test/readme-and-install.test.mjs` and confirm 100% pass.",
      "atomicChanges": [
        "README.md: remove `- **Support**: \\`stas@kolivri.com\\` · WhatsApp \\`054-787-5670\\`` at line 10.",
        "test/readme-and-install.test.mjs: add e2e documentation test asserting `README.md` excludes `stas@kolivri.com` and `054-787-5670`."
      ],
      "ownedFiles": [
        "README.md",
        "test/readme-and-install.test.mjs"
      ],
      "readOnlyContext": [
        "prd/008-remove-readme-support-line.md"
      ],
      "verifyCmd": "node --test ./test/readme-and-install.test.mjs"
    }
  ]
}
```
