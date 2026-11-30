import test from "node:test"
import assert from "node:assert/strict"
import {
  COMMENT_MARKER,
  analyzeDiffLocally,
  fetchCloudBlastRadius,
  formatPrGuardComment,
  upsertGitHubPrComment,
  runPrGuard,
} from "../src/pr-guard.mjs"

test("analyzeDiffLocally: handles empty and non-string inputs", () => {
  const result = analyzeDiffLocally("")
  assert.deepEqual(result, {
    changedFiles: [],
    additions: 0,
    deletions: 0,
    touchedSymbols: [],
    riskLevel: "low",
  })

  const nullResult = analyzeDiffLocally(null)
  assert.equal(nullResult.riskLevel, "low")
  assert.equal(nullResult.changedFiles.length, 0)
})

test("analyzeDiffLocally: accurately extracts changes, symbols, and low risk", () => {
  const diff = `diff --git a/src/math.mjs b/src/math.mjs
index 1111111..2222222 100644
--- a/src/math.mjs
+++ b/src/math.mjs
@@ -5,4 +5,7 @@ export function existingHelper() {
-export function oldAdd(a, b) {
-  return a + b;
-}
+export function add(a, b) {
  return a + b;
+}
+export const multiply = (x, y) => x * y;
`
  const result = analyzeDiffLocally(diff)
  assert.deepEqual(result.changedFiles, ["src/math.mjs"])
  assert.equal(result.deletions, 3)
  assert.equal(result.additions, 3)
  assert.ok(result.touchedSymbols.includes("existingHelper"))
  assert.ok(result.touchedSymbols.includes("oldAdd"))
  assert.ok(result.touchedSymbols.includes("add"))
  assert.ok(result.touchedSymbols.includes("multiply"))
  assert.equal(result.riskLevel, "low")
})

test("analyzeDiffLocally: extracts multi-language symbols (Python, Rust, Go, classes)", () => {
  const diff = `diff --git a/backend/worker.py b/backend/worker.py
--- a/backend/worker.py
+++ b/backend/worker.py
@@ -1,3 +1,6 @@
+def compute_metrics(events):
+    pass
diff --git a/crates/core/src/lib.rs b/crates/core/src/lib.rs
--- a/crates/core/src/lib.rs
+++ b/crates/core/src/lib.rs
@@ -1,3 +1,5 @@
+pub async fn handle_stream(id: u64) -> Result<()> {
+    Ok(())
+}
diff --git a/cmd/api/main.go b/cmd/api/main.go
--- a/cmd/api/main.go
+++ b/cmd/api/main.go
@@ -10,2 +10,4 @@
+func ProcessPayload(w http.ResponseWriter) {
+}
`
  const result = analyzeDiffLocally(diff)
  assert.equal(result.changedFiles.length, 3)
  assert.ok(result.touchedSymbols.includes("compute_metrics"))
  assert.ok(result.touchedSymbols.includes("handle_stream"))
  assert.ok(result.touchedSymbols.includes("ProcessPayload"))
})

test("analyzeDiffLocally: elevates risk to medium on moderate line churn or file count", () => {
  const mediumDiff = `diff --git a/src/f1.js b/src/f1.js
+++ b/src/f1.js
+line 1
diff --git a/src/f2.js b/src/f2.js
+++ b/src/f2.js
+line 2
diff --git a/src/f3.js b/src/f3.js
+++ b/src/f3.js
+line 3
diff --git a/src/f4.js b/src/f4.js
+++ b/src/f4.js
+line 4
`
  const result = analyzeDiffLocally(mediumDiff)
  assert.equal(result.changedFiles.length, 4)
  assert.equal(result.riskLevel, "medium")

  const churnDiff = `diff --git a/src/huge.js b/src/huge.js
+++ b/src/huge.js
` + "+line\n".repeat(105)
  const churnResult = analyzeDiffLocally(churnDiff)
  assert.equal(churnResult.riskLevel, "medium")
})

test("analyzeDiffLocally: elevates risk to high on sensitive files or massive churn", () => {
  const authDiff = `diff --git a/src/auth/jwt.mjs b/src/auth/jwt.mjs
+++ b/src/auth/jwt.mjs
+export function verifyJwt() {}
`
  const authResult = analyzeDiffLocally(authDiff)
  assert.equal(authResult.riskLevel, "high")

  const schemaDiff = `diff --git a/prisma/schema.prisma b/prisma/schema.prisma
+++ b/prisma/schema.prisma
+model User {}
`
  const schemaResult = analyzeDiffLocally(schemaDiff)
  assert.equal(schemaResult.riskLevel, "high")

  const billingDiff = `diff --git a/src/billing/stripe.ts b/src/billing/stripe.ts
+++ b/src/billing/stripe.ts
+const charge = () => {}
`
  const billingResult = analyzeDiffLocally(billingDiff)
  assert.equal(billingResult.riskLevel, "high")

  const massiveChurn = `diff --git a/src/massive.js b/src/massive.js
+++ b/src/massive.js
` + "+line\n".repeat(450)
  const massiveResult = analyzeDiffLocally(massiveChurn)
  assert.equal(massiveResult.riskLevel, "high")
})

test("fetchCloudBlastRadius: returns null when apiKey is missing", async () => {
  const res = await fetchCloudBlastRadius({
    diffText: "diff",
    apiKey: "",
  })
  assert.equal(res, null)
})

test("fetchCloudBlastRadius: queries MCP tools and returns enriched risk & rules", async () => {
  const recordedCalls = []
  const mockFetch = async (url, opts) => {
    const body = JSON.parse(opts.body)
    recordedCalls.push({ url, headers: opts.headers, body })

    if (body.params?.name === "diff_risk") {
      return {
        ok: true,
        json: async () => ({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  blastRadius: "moderate",
                  affectedCallers: ["server.listen", "dispatchRoute"],
                }),
              },
            ],
          },
        }),
      }
    }

    if (body.params?.name === "recall_memories") {
      return {
        ok: true,
        json: async () => ({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            results: [
              { memory: { content: "Always validate bearer token before handler dispatch" } },
              { memory: { content: "Do not expose internal stack traces in response" } },
            ],
          },
        }),
      }
    }

    return {
      ok: false,
      status: 404,
    }
  }

  const result = await fetchCloudBlastRadius({
    diffText: "sample diff",
    changedFiles: ["src/auth.mjs"],
    namespace: "acme-api",
    apiKey: "memoreal-sk-test",
    apiUrl: "https://memoreal.kolivri.com",
    fetchImpl: mockFetch,
  })

  assert.ok(result)
  assert.equal(recordedCalls.length, 2)
  assert.equal(recordedCalls[0].headers.Authorization, "Bearer memoreal-sk-test")
  assert.equal(result.cloudRisk?.blastRadius, "moderate")
  assert.equal(result.matchedRules.length, 2)
  assert.ok(result.matchedRules[0].includes("validate bearer token"))
})

test("fetchCloudBlastRadius: handles network error gracefully", async () => {
  const failingFetch = async () => {
    throw new Error("Connection refused")
  }

  const result = await fetchCloudBlastRadius({
    diffText: "sample diff",
    apiKey: "sk-key",
    fetchImpl: failingFetch,
  })
  assert.equal(result, null)
})

test("formatPrGuardComment: renders expected Markdown format with badge and footer", () => {
  const comment = formatPrGuardComment({
    namespace: "kolivri-memoreal",
    local: {
      changedFiles: ["src/pr-guard.mjs", "action.yml"],
      additions: 120,
      deletions: 10,
      touchedSymbols: ["runPrGuard", "analyzeDiffLocally"],
      riskLevel: "medium",
    },
    cloud: {
      cloudRisk: { summary: "Callers in 2 packages affected." },
      matchedRules: ["Rule A: keep zero deps"],
    },
  })

  assert.ok(comment.startsWith(COMMENT_MARKER))
  assert.ok(comment.includes("### Memoreal PR Blast-Radius & Memory Guard"))
  assert.ok(comment.includes("🟡 **MEDIUM RISK**"))
  assert.ok(comment.includes("`kolivri-memoreal`"))
  assert.ok(comment.includes("2 file(s) (+120 / -10)"))
  assert.ok(comment.includes("`runPrGuard`"))
  assert.ok(comment.includes("`analyzeDiffLocally`"))
  assert.ok(comment.includes("#### Cloud AST Blast-Radius Analysis"))
  assert.ok(comment.includes("Callers in 2 packages affected."))
  assert.ok(comment.includes("#### Matched Team Rules & Architectural Invariants"))
  assert.ok(comment.includes("Rule A: keep zero deps"))
  assert.ok(
    comment.includes(
      "*Powered by [Memoreal](https://memoreal.kolivri.com) — Deterministic AI Memory & 32-Tool Code Intelligence (npx -y @kolivri/memoreal-mcp setup)*"
    )
  )
})

test("upsertGitHubPrComment: idempotently creates comment then updates existing comment", async () => {
  const commentStore = []
  let nextId = 500

  const mockGithubFetch = async (url, opts = {}) => {
    const method = opts.method || "GET"

    // 1. List comments
    if (method === "GET" && url.includes("/issues/99/comments")) {
      return {
        ok: true,
        json: async () => commentStore,
      }
    }

    // 2. Create comment
    if (method === "POST" && url.includes("/issues/99/comments")) {
      const payload = JSON.parse(opts.body)
      const newComment = { id: ++nextId, body: payload.body }
      commentStore.push(newComment)
      return {
        ok: true,
        json: async () => newComment,
      }
    }

    // 3. Update comment
    if (method === "PATCH" && url.includes("/issues/comments/")) {
      const idMatch = url.match(/\/issues\/comments\/(\d+)/)
      const id = Number(idMatch[1])
      const existing = commentStore.find((c) => c.id === id)
      if (existing) {
        const payload = JSON.parse(opts.body)
        existing.body = payload.body
        return {
          ok: true,
          json: async () => existing,
        }
      }
      return { ok: false, status: 404 }
    }

    return { ok: false, status: 404 }
  }

  // First run: comment should be created
  const firstRes = await upsertGitHubPrComment({
    repo: "acme/project",
    prNumber: 99,
    token: "gh-token-123",
    body: `${COMMENT_MARKER}\nRun 1 body`,
    fetchImpl: mockGithubFetch,
  })

  assert.equal(firstRes.action, "created")
  assert.equal(commentStore.length, 1)
  assert.equal(firstRes.commentId, 501)
  assert.ok(commentStore[0].body.includes("Run 1 body"))

  // Second run: comment should be updated in place (NO duplicate created!)
  const secondRes = await upsertGitHubPrComment({
    repo: "acme/project",
    prNumber: 99,
    token: "gh-token-123",
    body: `${COMMENT_MARKER}\nRun 2 updated body`,
    fetchImpl: mockGithubFetch,
  })

  assert.equal(secondRes.action, "updated")
  assert.equal(commentStore.length, 1)
  assert.equal(secondRes.commentId, 501)
  assert.ok(commentStore[0].body.includes("Run 2 updated body"))
})

test("upsertGitHubPrComment: passes AbortSignal and attaches HTTP status on failure", async () => {
  const signals = []
  const mockFetch = async (url, opts = {}) => {
    signals.push(opts.signal)
    if (opts.method === "POST") {
      return {
        ok: false,
        status: 422,
        text: async () => "Validation Failed",
      }
    }
    return {
      ok: true,
      json: async () => [],
    }
  }

  await assert.rejects(
    async () => {
      await upsertGitHubPrComment({
        repo: "acme/project",
        prNumber: 1,
        token: "tok",
        body: "test",
        fetchImpl: mockFetch,
      })
    },
    (err) => {
      assert.equal(err.status, 422)
      return true
    }
  )

  assert.ok(signals.length >= 2)
  for (const sig of signals) {
    assert.ok(sig instanceof AbortSignal)
  }
})

test("runPrGuard: leading '-' in baseRef or headRef throws Invalid git ref", async () => {
  await assert.rejects(
    async () => {
      await runPrGuard({
        baseRef: "--output=/tmp/malicious",
      })
    },
    {
      message: 'Invalid git ref: refs must not start with "-"',
    }
  )

  await assert.rejects(
    async () => {
      await runPrGuard({
        headRef: "-f",
      })
    },
    {
      message: 'Invalid git ref: refs must not start with "-"',
    }
  )
})

test("runPrGuard: HTTP 403 on comment POST returns action skipped without throwing", async () => {
  const mockFetch = async (url, opts = {}) => {
    const method = opts.method || "GET"
    if (method === "GET") {
      return {
        ok: true,
        json: async () => [],
      }
    }
    if (method === "POST") {
      return {
        ok: false,
        status: 403,
        text: async () => "Resource not accessible by integration",
      }
    }
    return { ok: false, status: 404 }
  }

  const result = await runPrGuard({
    diffText: `diff --git a/README.md b/README.md\n+++ b/README.md\n+test\n`,
    prNumber: 88,
    repo: "forked/repo",
    token: "github_pat_readonly",
    commentOnPr: true,
    fetchImpl: mockFetch,
  })

  assert.equal(result.ok, true)
  assert.equal(result.commentResult?.action, "skipped")
  assert.equal(result.commentResult?.status, 403)
  assert.equal(result.commentResult?.reason, "forbidden_fork_token")
})

test("runPrGuard: full execution with diffText and mocked comment upsert", async () => {
  const mockFetch = async (url, opts = {}) => {
    const method = opts.method || "GET"
    if (method === "GET" && url.includes("/issues/42/comments")) {
      return {
        ok: true,
        json: async () => [],
      }
    }
    if (method === "POST" && url.includes("/issues/42/comments")) {
      return {
        ok: true,
        json: async () => ({ id: 777 }),
      }
    }
    return { ok: false, status: 404 }
  }

  const result = await runPrGuard({
    diffText: `diff --git a/src/index.js b/src/index.js
+++ b/src/index.js
@@ -1,2 +1,4 @@
+export function bootstrapApp() {}
`,
    prNumber: 42,
    repo: "kolivritech/memoreal-mcp",
    token: "gh-token",
    commentOnPr: true,
    fetchImpl: mockFetch,
  })

  assert.ok(result.commentBody.includes(COMMENT_MARKER))
  assert.equal(result.local.changedFiles[0], "src/index.js")
  assert.ok(result.local.touchedSymbols.includes("bootstrapApp"))
  assert.equal(result.commentResult?.action, "created")
  assert.equal(result.commentResult?.commentId, 777)
})
