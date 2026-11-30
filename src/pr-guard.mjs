import fs from "node:fs"
import { execFileSync } from "node:child_process"
import { resolveProjectNamespaceInfo } from "../bin/memoreal-ns.mjs"

export const COMMENT_MARKER = "<!-- memoreal-pr-guard -->"

const RESERVED_WORDS = new Set([
  "if", "else", "for", "while", "switch", "case", "catch", "finally",
  "try", "return", "throw", "constructor", "import", "export", "from",
  "as", "default", "true", "false", "null", "undefined", "typeof",
  "instanceof", "void", "delete", "with", "yield", "await", "do",
  "let", "const", "var", "function", "class", "interface", "type",
  "package", "public", "private", "protected", "static", "new",
])

function extractSymbolsFromLine(line) {
  if (!line || typeof line !== "string") return []
  const symbols = []
  const trimmed = line.trim()

  // 1. function / class / interface / type declarations
  const declMatch = trimmed.match(
    /(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\s*[*]?|class|interface|type)\s+([A-Za-z0-9_$]+)/
  )
  if (declMatch && !RESERVED_WORDS.has(declMatch[1])) {
    symbols.push(declMatch[1])
  }

  // 2. Variable function assignments: const foo = (...) => or function(...)
  const varFnMatch = trimmed.match(
    /(?:export\s+)?(?:const|let|var)\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z0-9_$]+)?\s*=>/
  )
  if (varFnMatch && !RESERVED_WORDS.has(varFnMatch[1])) {
    symbols.push(varFnMatch[1])
  }

  // 3. Python def/class
  const pyMatch = trimmed.match(/(?:def|class)\s+([A-Za-z0-9_]+)\s*\(/)
  if (pyMatch && !RESERVED_WORDS.has(pyMatch[1])) {
    symbols.push(pyMatch[1])
  }

  // 4. Rust fn/struct/enum/trait
  const rustMatch = trimmed.match(/(?:pub\s+)?(?:async\s+)?(?:fn|struct|enum|trait)\s+([A-Za-z0-9_]+)/)
  if (rustMatch && !RESERVED_WORDS.has(rustMatch[1])) {
    symbols.push(rustMatch[1])
  }

  // 5. Go func
  const goMatch = trimmed.match(/func\s+(?:\([^)]*\)\s*)?([A-Za-z0-9_]+)\s*\(/)
  if (goMatch && !RESERVED_WORDS.has(goMatch[1])) {
    symbols.push(goMatch[1])
  }

  // 6. Method signatures in classes / objects: foo(...) {
  const methodMatch = trimmed.match(/^(?:(?:public|private|protected|static|async)\s+)*([A-Za-z0-9_$]+)\s*\([^)]*\)\s*\{/)
  if (methodMatch && !RESERVED_WORDS.has(methodMatch[1])) {
    symbols.push(methodMatch[1])
  }

  return symbols
}

export function analyzeDiffLocally(diffText = "") {
  if (!diffText || typeof diffText !== "string") {
    return {
      changedFiles: [],
      additions: 0,
      deletions: 0,
      touchedSymbols: [],
      riskLevel: "low",
    }
  }

  const lines = diffText.split(/\r?\n/)
  const changedFilesSet = new Set()
  const touchedSymbolsSet = new Set()
  let additions = 0
  let deletions = 0

  for (const line of lines) {
    // Diff file headers
    const diffGitMatch = line.match(/^diff --git a\/(.*) b\/(.*)$/)
    if (diffGitMatch) {
      const file = diffGitMatch[2] !== "/dev/null" ? diffGitMatch[2] : diffGitMatch[1]
      if (file) changedFilesSet.add(file)
      continue
    }

    const plusFileMatch = line.match(/^\+\+\+ b\/(.*)$/)
    if (plusFileMatch) {
      if (plusFileMatch[1] !== "/dev/null") changedFilesSet.add(plusFileMatch[1])
      continue
    }

    const minusFileMatch = line.match(/^--- a\/(.*)$/)
    if (minusFileMatch) {
      if (minusFileMatch[1] !== "/dev/null") changedFilesSet.add(minusFileMatch[1])
      continue
    }

    // Hunk headers: @@ -... +... @@ context
    const hunkMatch = line.match(/^@@\s+-[0-9]+(?:,[0-9]+)?\s+\+[0-9]+(?:,[0-9]+)?\s+@@\s*(.*)$/)
    if (hunkMatch) {
      if (hunkMatch[1]) {
        for (const sym of extractSymbolsFromLine(hunkMatch[1])) {
          touchedSymbolsSet.add(sym)
        }
      }
      continue
    }

    // Line modifications
    if (line.startsWith("+") && !line.startsWith("+++")) {
      additions++
      for (const sym of extractSymbolsFromLine(line.slice(1))) {
        touchedSymbolsSet.add(sym)
      }
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      deletions++
      for (const sym of extractSymbolsFromLine(line.slice(1))) {
        touchedSymbolsSet.add(sym)
      }
    }
  }

  const changedFiles = Array.from(changedFilesSet)
  const touchedSymbols = Array.from(touchedSymbolsSet)

  const isSensitiveFile = changedFiles.some((f) =>
    /(?:auth|schema|billing|permission|token|secret|migration|payment)/i.test(f)
  )

  let riskLevel = "low"
  if (changedFiles.length >= 10 || additions + deletions >= 400 || isSensitiveFile) {
    riskLevel = "high"
  } else if (changedFiles.length >= 4 || additions + deletions >= 100) {
    riskLevel = "medium"
  }

  return {
    changedFiles,
    additions,
    deletions,
    touchedSymbols,
    riskLevel,
  }
}

export async function fetchCloudBlastRadius({
  diffText = "",
  changedFiles = [],
  namespace = "default",
  apiKey = "",
  apiUrl = "https://memoreal.kolivri.com",
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!apiKey || typeof apiKey !== "string") {
    return null
  }

  const endpoint = `${apiUrl.replace(/\/+$/, "")}/v1/mcp`

  async function callMcpTool(name, args) {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Math.floor(Math.random() * 1000000),
        method: "tools/call",
        params: {
          name,
          arguments: args,
        },
      }),
      signal: AbortSignal.timeout(10000),
    })

    if (!res.ok) {
      throw new Error(`MCP tool ${name} HTTP error: ${res.status}`)
    }

    const data = await res.json()
    if (data.error) {
      throw new Error(data.error.message || `MCP tool ${name} JSON-RPC error`)
    }
    return data.result
  }

  try {
    const [diffRiskResult, recallResult] = await Promise.all([
      callMcpTool("diff_risk", {
        namespace,
        diff: diffText.slice(0, 24000),
      }),
      callMcpTool("recall_memories", {
        namespace,
        query: changedFiles.slice(0, 8).join(" "),
        limit: 3,
      }),
    ])

    let cloudRisk = null
    if (diffRiskResult) {
      if (
        typeof diffRiskResult === "object" &&
        Array.isArray(diffRiskResult.content) &&
        diffRiskResult.content[0]?.text
      ) {
        try {
          cloudRisk = JSON.parse(diffRiskResult.content[0].text)
        } catch {
          cloudRisk = { summary: diffRiskResult.content[0].text }
        }
      } else {
        cloudRisk = diffRiskResult
      }
    }

    let matchedRules = []
    if (recallResult) {
      let rawRecall = recallResult
      if (
        typeof recallResult === "object" &&
        Array.isArray(recallResult.content) &&
        recallResult.content[0]?.text
      ) {
        try {
          rawRecall = JSON.parse(recallResult.content[0].text)
        } catch {
          rawRecall = recallResult.content[0].text
        }
      }

      if (Array.isArray(rawRecall)) {
        matchedRules = rawRecall
      } else if (Array.isArray(rawRecall?.results)) {
        matchedRules = rawRecall.results.map(
          (r) => r?.memory?.content || r?.content || String(r)
        )
      } else if (typeof rawRecall === "string") {
        matchedRules = [rawRecall]
      }
    }

    return { cloudRisk, matchedRules }
  } catch {
    return null
  }
}

export function formatPrGuardComment({ namespace = "default", local, cloud = null }) {
  const safeLocal = local || {
    changedFiles: [],
    additions: 0,
    deletions: 0,
    touchedSymbols: [],
    riskLevel: "low",
  }

  const riskBadge = {
    high: "🔴 **HIGH RISK**",
    medium: "🟡 **MEDIUM RISK**",
    low: "🟢 **LOW RISK**",
  }[safeLocal.riskLevel] || "⚪ **UNKNOWN**"

  const lines = [
    COMMENT_MARKER,
    "### Memoreal PR Blast-Radius & Memory Guard",
    "",
    "| Check | Detail |",
    "| :--- | :--- |",
    `| **Risk Level** | ${riskBadge} |`,
    `| **Namespace** | \`${namespace}\` |`,
    `| **Changes** | ${safeLocal.changedFiles.length} file(s) (+${safeLocal.additions} / -${safeLocal.deletions}) |`,
    `| **Touched Symbols** | ${
      safeLocal.touchedSymbols.length
        ? safeLocal.touchedSymbols.map((s) => `\`${s}\``).join(", ")
        : "_none detected_"
    } |`,
  ]

  if (safeLocal.changedFiles.length > 0) {
    lines.push("")
    lines.push("<details><summary><b>Changed Files</b></summary>")
    lines.push("")
    for (const f of safeLocal.changedFiles) {
      lines.push(`- \`${f}\``)
    }
    lines.push("")
    lines.push("</details>")
  }

  if (cloud?.cloudRisk) {
    lines.push("")
    lines.push("#### Cloud AST Blast-Radius Analysis")
    if (typeof cloud.cloudRisk === "object") {
      if (cloud.cloudRisk.summary) {
        lines.push(cloud.cloudRisk.summary)
      } else {
        lines.push("```json")
        lines.push(JSON.stringify(cloud.cloudRisk, null, 2))
        lines.push("```")
      }
    } else {
      lines.push(String(cloud.cloudRisk))
    }
  }

  if (cloud?.matchedRules && cloud.matchedRules.length > 0) {
    lines.push("")
    lines.push("#### Matched Team Rules & Architectural Invariants")
    for (const rule of cloud.matchedRules) {
      const text =
        typeof rule === "string"
          ? rule
          : rule?.title || rule?.summary || rule?.content || JSON.stringify(rule)
      lines.push(`- ${text}`)
    }
  }

  lines.push("")
  lines.push(
    "*Powered by [Memoreal](https://memoreal.kolivri.com) — Deterministic AI Memory & 32-Tool Code Intelligence (npx -y @kolivri/memoreal-mcp setup)*"
  )

  return lines.join("\n")
}

export async function upsertGitHubPrComment({
  repo,
  prNumber,
  token,
  body,
  githubApiUrl = "https://api.github.com",
  fetchImpl = globalThis.fetch,
}) {
  if (!repo || !prNumber || !token) {
    throw new Error("Missing required GitHub parameters: repo, prNumber, and token are required")
  }

  const baseHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "memoreal-pr-guard",
    "Content-Type": "application/json",
  }

  const listUrl = `${githubApiUrl.replace(/\/+$/, "")}/repos/${repo}/issues/${prNumber}/comments?per_page=100`
  const listRes = await fetchImpl(listUrl, {
    method: "GET",
    headers: baseHeaders,
    signal: AbortSignal.timeout(10000),
  })

  if (!listRes.ok) {
    const text = await listRes.text().catch(() => "")
    const err = new Error(`Failed to list GitHub comments: ${listRes.status} ${text}`.trim())
    err.status = listRes.status
    throw err
  }

  const comments = await listRes.json()
  const existing = Array.isArray(comments)
    ? comments.find((c) => c?.body && c.body.includes(COMMENT_MARKER))
    : null

  if (existing?.id) {
    const updateUrl = `${githubApiUrl.replace(/\/+$/, "")}/repos/${repo}/issues/comments/${existing.id}`
    const updateRes = await fetchImpl(updateUrl, {
      method: "PATCH",
      headers: baseHeaders,
      body: JSON.stringify({ body }),
      signal: AbortSignal.timeout(10000),
    })
    if (!updateRes.ok) {
      const text = await updateRes.text().catch(() => "")
      const err = new Error(`Failed to update GitHub comment ${existing.id}: ${updateRes.status} ${text}`.trim())
      err.status = updateRes.status
      throw err
    }
    const updated = await updateRes.json().catch(() => ({}))
    return {
      action: "updated",
      commentId: updated.id || existing.id,
    }
  }

  const createUrl = `${githubApiUrl.replace(/\/+$/, "")}/repos/${repo}/issues/${prNumber}/comments`
  const createRes = await fetchImpl(createUrl, {
    method: "POST",
    headers: baseHeaders,
    body: JSON.stringify({ body }),
    signal: AbortSignal.timeout(10000),
  })

  if (!createRes.ok) {
    const text = await createRes.text().catch(() => "")
    const err = new Error(`Failed to create GitHub comment: ${createRes.status} ${text}`.trim())
    err.status = createRes.status
    throw err
  }

  const created = await createRes.json()
  return {
    action: "created",
    commentId: created.id,
  }
}

export async function runPrGuard(options = {}) {
  const env = options.env || process.env
  let prNumber = options.prNumber
  let repo = options.repo || env.GITHUB_REPOSITORY
  const token =
    options.token ||
    env.INPUT_GITHUB_TOKEN ||
    env["INPUT_GITHUB-TOKEN"] ||
    env.GITHUB_TOKEN
  const apiKey =
    options.apiKey ||
    env.INPUT_MEMOREAL_API_KEY ||
    env["INPUT_MEMOREAL-API-KEY"] ||
    env.MEMOREAL_API_KEY
  const apiUrl =
    options.apiUrl ||
    env.INPUT_API_URL ||
    env["INPUT_API-URL"] ||
    env.MEMOREAL_API_URL ||
    "https://memoreal.kolivri.com"
  const githubApiUrl =
    options.githubApiUrl ||
    env.GITHUB_API_URL ||
    "https://api.github.com"
  const baseRef = options.baseRef || env.INPUT_BASE_REF || env["INPUT_BASE-REF"]
  const headRef = options.headRef || env.INPUT_HEAD_REF || env["INPUT_HEAD-REF"]
  const rawCommentOnPr =
    options.commentOnPr !== undefined
      ? options.commentOnPr
      : env.INPUT_COMMENT_ON_PR !== undefined
      ? env.INPUT_COMMENT_ON_PR
      : env["INPUT_COMMENT-ON-PR"]
  const commentOnPr = rawCommentOnPr !== undefined ? String(rawCommentOnPr) !== "false" : true
  const fetchImpl = options.fetchImpl || globalThis.fetch
  const projectDir = options.projectDir || process.cwd()

  if (!prNumber && env.GITHUB_EVENT_PATH && fs.existsSync(env.GITHUB_EVENT_PATH)) {
    try {
      const eventData = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8"))
      if (eventData.pull_request?.number) {
        prNumber = eventData.pull_request.number
      }
      if (!repo && eventData.repository?.full_name) {
        repo = eventData.repository.full_name
      }
    } catch {}
  }

  let diffText = options.diffText
  if (diffText === undefined || diffText === null) {
    if (baseRef && typeof baseRef === "string" && baseRef.startsWith("-")) {
      throw new Error('Invalid git ref: refs must not start with "-"')
    }
    if (headRef && typeof headRef === "string" && headRef.startsWith("-")) {
      throw new Error('Invalid git ref: refs must not start with "-"')
    }

    try {
      const gitArgs = ["diff"]
      if (baseRef && headRef) {
        gitArgs.push(`${baseRef}...${headRef}`)
      } else if (baseRef) {
        gitArgs.push(`${baseRef}...HEAD`)
      } else {
        gitArgs.push("HEAD~1...HEAD")
      }
      diffText = execFileSync("git", gitArgs, {
        cwd: projectDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 10 * 1024 * 1024,
      })
    } catch {
      try {
        diffText = execFileSync("git", ["diff"], {
          cwd: projectDir,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          maxBuffer: 10 * 1024 * 1024,
        })
      } catch {
        diffText = ""
      }
    }
  }

  const nsInfo = resolveProjectNamespaceInfo(projectDir)
  const namespace = options.namespace || nsInfo.namespace || "default"
  const local = analyzeDiffLocally(diffText)
  const cloud = await fetchCloudBlastRadius({
    diffText,
    changedFiles: local.changedFiles,
    namespace,
    apiKey,
    apiUrl,
    fetchImpl,
  })

  const commentBody = formatPrGuardComment({ namespace, local, cloud })
  let commentResult = null

  if (commentOnPr && prNumber && token && repo) {
    try {
      commentResult = await upsertGitHubPrComment({
        repo,
        prNumber,
        token,
        body: commentBody,
        githubApiUrl,
        fetchImpl,
      })
    } catch (err) {
      if (err?.status === 403) {
        commentResult = {
          action: "skipped",
          status: 403,
          reason: "forbidden_fork_token",
        }
        if (env.GITHUB_STEP_SUMMARY) {
          try {
            fs.appendFileSync(env.GITHUB_STEP_SUMMARY, commentBody + "\n")
          } catch {}
        }
      } else {
        throw err
      }
    }
  }

  return {
    ok: true,
    namespace,
    local,
    cloud,
    commentBody,
    commentResult,
  }
}
