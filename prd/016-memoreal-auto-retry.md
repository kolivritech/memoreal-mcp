Today: 2026-12-11

## Pre-Design Checkpoint

1. Fields queried: `src/server.mjs#forwardCloudRpc` — verified exists (lines 195-265).
2. States and enum values: RETRYABLE_STATUSES = {408, 429, 500, 502, 503, 504} — all valid HTTP status codes.
3. Functions referenced: `forwardCloudRpc` — verified at `src/server.mjs:195`. `fetchImpl` — verified as injectable dependency at line 173. `AbortSignal.timeout` — verified at line 228.
4. File references: `src/server.mjs#forwardCloudRpc`, `src/server.mjs#createMemorealMcpService`.
5. Complete lifecycle traced: forwardCloudRpc is called by `callTool` at lines 384-392 and 406-414 for all MCP tool calls. It wraps all cloud RPC traffic to `https://memoreal.kolivri.com/v1/mcp`.
6. Callers checked: `callTool` (line 383), `bootstrap_project` (line 325). Consumers: all `memoreal` MCP tool callers.

## Questions & Answers

- Q: Should retries apply to 401/403 auth errors? A: No — auth errors indicate missing/invalid key, retrying won't help.
- Q: Max retries? A: 4 retries (5 total attempts) with 250ms/500ms/1s/2s backoff = max ~3.75s additional wait.
- Q: Body reuse? A: Yes, `body` is deterministic per call, computed once before the loop.

## Problem Solver Decision Record

- Broken Assumption & Escape Altitude: forwardCloudRpc makes a single fetch call with no retry. Transient network errors (429, 502, 503, 504, fetch failures) cause immediate tool failure with no recovery.
- Concept-Tree Occam Prune: Rejected full circuit-breaker pattern, rejected exponential backoff with jitter library, rejected retry-queue pattern. Chose minimal inline retry loop.
- Unified Concept Set: Single retry loop with exponential backoff (250ms base, 2^n) up to 4 retries. K→1 collapse: reuse existing `requestTimeoutMs` for AbortSignal, no new dependencies.
- Rejected Epicycle & Solution Occam Delta: Rejected adding `p-retry` npm package (zero new deps rule). Rejected separate retry middleware layer (single-function change suffices). Delta: +1 function (sleepMs), +1 helper (isTransientError), +1 loop wrapper in forwardCloudRpc.
- Chosen Mechanism: Deterministic retry loop in forwardCloudRpc with status-code and error-type classification. Non-retryable errors (401, 403) fail immediately. Retryable errors retry with backoff.
- Codebase Consolidation: Reuses existing `fetchImpl`, `requestTimeoutMs`, `runtimePairedApiKey`, `POLITE_ONBOARDING_ACTION`, `requireApiKey`. No new imports needed.

## Verification Criteria

- forwardCloudRpc retries on HTTP 429, 502, 503, 504, 408 with exponential backoff (250ms, 500ms, 1s, 2s).
- forwardCloudRpc fails immediately on 401, 403 without retry.
- forwardCloudRpc retries on fetch/timeout/AbortSignal transient errors.
- forwardCloudRpc succeeds on first attempt for 200 responses (no regression).
- Total max additional wait time ~3.75s across 4 retries.

## Workstream Manifest

```json
{
  "prdId": "016-memoreal-auto-retry",
  "worktreePath": ".worktrees/feat-memoreal-auto-retry",
  "openQuestions": 0,
  "integrationVerifyCmd": "npm test",
  "workstreams": [
    {
      "id": "WS-0",
      "wave": 0,
      "layer": "architecture_base",
      "title": "Add retry constants, helpers, and unit tests",
      "description": "Add RETRYABLE_STATUSES, MAX_RETRIES, BACKOFF_BASE_MS constants, isTransientError() and sleepMs() helpers to src/server.mjs, plus corresponding unit tests",
      "instructions": "In `src/server.mjs`, before `forwardCloudRpc`: (1) Add constants `RETRYABLE_STATUSES`, `MAX_RETRIES`, `BACKOFF_BASE_MS`. (2) Add `isTransientError(err)` helper. (3) Add `sleepMs(ms)` helper. In `tests/wizard-unit.test.mjs`: (4) Add unit tests for isTransientError (true for 429/503/fetch, false for 401/403). (5) Add unit tests for sleepMs (resolves after delay).",
      "atomicChanges": [
        "src/server.mjs: Add RETRYABLE_STATUSES, MAX_RETRIES, BACKOFF_BASE_MS constants before forwardCloudRpc.",
        "src/server.mjs: Add isTransientError() helper function classifying retryable vs non-retryable errors.",
        "src/server.mjs: Add sleepMs() helper using setTimeout promise.",
        "tests/wizard-unit.test.mjs: Add unit tests for isTransientError (true for 429/503/fetch, false for 401/403).",
        "tests/wizard-unit.test.mjs: Add unit tests for sleepMs (resolves after specified delay)."
      ],
      "ownedFiles": ["src/server.mjs", "tests/wizard-unit.test.mjs"],
      "readOnlyContext": ["prd/016-memoreal-auto-retry.md"],
      "verifyCmd": "npm test -- tests/wizard-unit.test.mjs"
    },
    {
      "id": "WS-1",
      "wave": 1,
      "layer": "providers_parallel",
      "dependsOn": ["WS-0"],
      "title": "Add retry loop to forwardCloudRpc and update unit tests",
      "description": "Wrap the fetch call in forwardCloudRpc with exponential backoff retry loop, add unit tests for retry-on-429/503, fail-fast-on-401, and no-regression-on-200",
      "instructions": "In `src/server.mjs`, modify `forwardCloudRpc`: (1) Move `body = JSON.stringify({...})` before the fetch call. (2) Wrap fetch call in `for (let attempt = 0; attempt <= MAX_RETRIES; attempt++)` loop. (3) On retryable HTTP status (RETRYABLE_STATUSES) with attempt < MAX_RETRIES, sleep with exponential backoff (BACKOFF_BASE_MS * 2^attempt) and continue. (4) On transient fetch errors with attempt < MAX_RETRIES, sleep and continue. (5) On 401/403 or exhausted retries, throw immediately. In `tests/wizard-unit.test.mjs`: (6) Add tests for retry-on-429/503 (2 calls), fail-fast-on-401 (1 call), no-regression-on-200 (1 call).",
      "atomicChanges": [
        "src/server.mjs: Move body JSON.stringify before fetch call in forwardCloudRpc.",
        "src/server.mjs: Wrap fetch call in forwardCloudRpc with for loop (attempt 0 to MAX_RETRIES).",
        "src/server.mjs: Add retry with exponential backoff on retryable status codes and transient errors.",
        "tests/wizard-unit.test.mjs: Add tests for retry-on-429/503 (2 calls), fail-fast-on-401 (1 call).",
        "tests/wizard-unit.test.mjs: Add test forwardCloudRpc succeeds on 200 with 1 call (no regression)."
      ],
      "ownedFiles": ["src/server.mjs", "tests/wizard-unit.test.mjs"],
      "readOnlyContext": ["prd/016-memoreal-auto-retry.md", "src/server.mjs"],
      "verifyCmd": "npm test -- tests/wizard-unit.test.mjs"
    },
    {
      "id": "WS-2",
      "wave": 2,
      "layer": "consumers_after",
      "dependsOn": ["WS-1"],
      "title": "End-to-end health check via memoreal MCP",
      "description": "Verify forwardCloudRpc retry logic works end-to-end by calling health() through the memoreal MCP server",
      "instructions": "Create `tests/e2e/memoreal-auto-retry.e2e.test.mjs` with an end-to-end test that: (1) Calls the memoreal MCP health() tool; (2) Verifies it returns status ok; (3) Verifies memory_count > 0. This confirms forwardCloudRpc works through the full MCP tool call path.",
      "atomicChanges": [
        "tests/e2e/memoreal-auto-retry.e2e.test.mjs: Create E2E test calling health() and verifying status ok with memory_count > 0."
      ],
      "ownedFiles": ["tests/e2e/memoreal-auto-retry.e2e.test.mjs"],
      "readOnlyContext": ["prd/016-memoreal-auto-retry.md", "src/server.mjs"],
      "verifyCmd": "npm test -- tests/e2e/memoreal-auto-retry.e2e.test.mjs"
    }
  ]
}
```
