import fs from "node:fs";
import path from "node:path";
import child_process from "node:child_process";
import { resolveProjectNamespaceInfo } from "../bin/memoreal-ns.mjs";

export const INSTRUCTION_CANDIDATES = [
  "CLAUDE.md",
  "AGENTS.md",
  ".cursorrules",
  ".windsurfrules",
  ".clinerules",
  ".roorules",
  ".github/copilot-instructions.md",
  "CONVENTIONS.md",
  ".aider.conf.yml",
];

export const MCP_CONFIG_CANDIDATES = [
  ".mcp.json",
  "mcp.json",
  ".cursor/mcp.json",
  ".vscode/mcp.json",
  "opencode.json",
];

const MEMOREAL_SIGNATURES = [
  "@kolivri/memoreal-mcp",
  "memoreal.kolivri.com",
  "<!-- memoreal:start -->",
];

const VERSION_CONFLICT_TARGETS = [
  { name: "Node", regex: /\bnode(?:\.js)?(?:\s+|[:=]\s*)(?:v(?:ersion)?\s*)?(\d+)/gi },
  { name: "PostgreSQL", regex: /\bpostgres(?:ql)?(?:\s+|[:=]\s*)(?:v(?:ersion)?\s*)?(\d+)/gi },
  { name: "Python", regex: /\bpython(?:\s+|[:=]\s*)(?:v(?:ersion)?\s*)?(\d+)/gi },
  { name: "React", regex: /\breact(?:\s+|[:=]\s*)(?:v(?:ersion)?\s*)?(\d+)/gi },
  {
    name: "Next.js",
    regex:
      /(?:\b[nN]ext\.[jJ][sS](?:\s+|[:=]\s*)(?:[vV](?:[eE][rR][sS][iI][oO][nN])?\s*)?(\d+)|\b[nN]ext\s*[:=]\s*[vV]?(\d+)|\b[nN]ext\s+[vV](\d+)|\bNext\s+(\d+)\b(?!\s+(?:second|minute|hour|day|week|month|year|step|line|turn|item|phase|run|attempt|page|time)s?\b))/g,
  },
  { name: "Tailwind", regex: /\btailwind(?:css)?(?:\s+|[:=]\s*)(?:v(?:ersion)?\s*)?(\d+)/gi },
];

const DIRECTIVE_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "this",
  "that",
  "these",
  "those",
  "it",
  "them",
  "our",
  "your",
  "their",
]);

const NEVER_DIRECTIVE_REGEX =
  /\bnever\s+use\s+[`"']?(?:(?:the|a|an|this|that|these|those|our|your|their)\s+[`"']?)?([a-zA-Z0-9_.-]+)[`"']?/gi;
const ALWAYS_DIRECTIVE_REGEX =
  /\balways\s+use\s+[`"']?(?:(?:the|a|an|this|that|these|those|our|your|their)\s+[`"']?)?([a-zA-Z0-9_.-]+)[`"']?/gi;

function calculateGrade(score) {
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 55) return "C";
  if (score >= 40) return "D";
  return "F";
}

function containsMemorealRef(content) {
  if (!content || typeof content !== "string") return false;
  return MEMOREAL_SIGNATURES.some((sig) => content.includes(sig));
}

export function auditProjectMemory({ projectDir = process.cwd(), runGit = true } = {}) {
  const rootDir = path.resolve(projectDir);

  const candidatePaths = new Set(INSTRUCTION_CANDIDATES);
  const cursorRulesDir = path.join(rootDir, ".cursor", "rules");
  if (fs.existsSync(cursorRulesDir)) {
    try {
      const entries = fs.readdirSync(cursorRulesDir);
      for (const entry of entries) {
        if (entry.endsWith(".mdc")) {
          candidatePaths.add(path.posix.join(".cursor", "rules", entry));
        }
      }
    } catch {}
  }

  const filesFound = [];
  const contents = [];
  let totalTokensPerTurn = 0;
  let staleMarkers = 0;

  for (const relPath of candidatePaths) {
    const fullPath = path.join(rootDir, relPath);
    if (fs.existsSync(fullPath)) {
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          const content = fs.readFileSync(fullPath, "utf8");
          const bytes = stat.size;
          const estimatedTokens = Math.ceil(content.length / 4);
          filesFound.push({ relPath, bytes, estimatedTokens });
          contents.push({ relPath, content });
          totalTokensPerTurn += estimatedTokens;

          const staleMatches = content.match(/\b(TODO|FIXME|DEPRECATED|OUTDATED)\b/g);
          if (staleMatches) {
            staleMarkers += staleMatches.length;
          }
        }
      } catch {}
    }
  }

  let hasMemorealConfigured = false;
  for (const { content } of contents) {
    if (containsMemorealRef(content)) {
      hasMemorealConfigured = true;
      break;
    }
  }

  if (!hasMemorealConfigured) {
    for (const mcpRel of MCP_CONFIG_CANDIDATES) {
      const fullMcpPath = path.join(rootDir, mcpRel);
      if (fs.existsSync(fullMcpPath)) {
        try {
          const text = fs.readFileSync(fullMcpPath, "utf8");
          if (containsMemorealRef(text)) {
            hasMemorealConfigured = true;
            break;
          }
        } catch {}
      }
    }
  }

  const combinedContent = contents.map((c) => c.content).join("\n");
  const contradictions = [];

  for (const target of VERSION_CONFLICT_TARGETS) {
    const versions = new Set();
    for (const match of combinedContent.matchAll(target.regex)) {
      const v = match[1] || match[2] || match[3] || match[4];
      if (v) {
        versions.add(v);
      }
    }
    if (versions.size > 1) {
      const sorted = Array.from(versions).sort((a, b) => Number(a) - Number(b));
      contradictions.push(
        `Conflicting ${target.name} versions: ${sorted.map((v) => `${target.name} ${v}`).join(" vs ")}`
      );
    }
  }

  const neverDirectives = new Set();
  const alwaysDirectives = new Set();

  for (const match of combinedContent.matchAll(NEVER_DIRECTIVE_REGEX)) {
    const term = match[1]
      .toLowerCase()
      .replace(/^[`"']+/, "")
      .replace(/[.,;:`"']+$/, "");
    if (term && !DIRECTIVE_STOPWORDS.has(term)) {
      neverDirectives.add(term);
    }
  }

  for (const match of combinedContent.matchAll(ALWAYS_DIRECTIVE_REGEX)) {
    const term = match[1]
      .toLowerCase()
      .replace(/^[`"']+/, "")
      .replace(/[.,;:`"']+$/, "");
    if (term && !DIRECTIVE_STOPWORDS.has(term)) {
      alwaysDirectives.add(term);
    }
  }

  for (const term of alwaysDirectives) {
    if (neverDirectives.has(term)) {
      contradictions.push(`Opposing directives: "never use ${term}" vs "always use ${term}"`);
    }
  }

  const harnessDriftCount = filesFound.length;

  let recentRevertCommits = 0;
  if (runGit) {
    try {
      const gitOut = child_process.execFileSync(
        "git",
        ["log", "-n", "50", "--oneline", "--grep=revert", "-i"],
        {
          cwd: rootDir,
          timeout: 1500,
          stdio: ["ignore", "pipe", "ignore"],
          encoding: "utf8",
        }
      );
      if (gitOut) {
        recentRevertCommits = gitOut.trim().split("\n").filter(Boolean).length;
      }
    } catch {
      recentRevertCommits = 0;
    }
  }

  let score = 100;
  if (!hasMemorealConfigured) {
    score -= 35;
    score -= Math.min(25, Math.floor(totalTokensPerTurn / 300) * 5);
  }
  score -= Math.min(24, contradictions.length * 12);
  if (!hasMemorealConfigured && harnessDriftCount > 1) {
    score -= Math.min(15, (harnessDriftCount - 1) * 5);
  }
  score -= Math.min(10, staleMarkers * 2 + recentRevertCommits * 2);

  const compactionSurvivalScore = Math.max(0, Math.min(100, Math.round(score)));
  const grade = calculateGrade(compactionSurvivalScore);

  let namespace = "unknown";
  try {
    const nsInfo = resolveProjectNamespaceInfo(rootDir);
    if (nsInfo?.namespace) {
      namespace = nsInfo.namespace;
    }
  } catch {}

  return {
    projectDir: rootDir,
    namespace,
    hasMemorealConfigured,
    filesFound,
    totalTokensPerTurn,
    harnessDriftCount,
    contradictions,
    staleMarkers,
    recentRevertCommits,
    compactionSurvivalScore,
    grade,
  };
}

export function formatAuditReport(report) {
  const lines = [];
  lines.push("================================================================");
  lines.push("             AGENT AMNESIA & RULE-ROT AUDIT SCORECARD           ");
  lines.push("================================================================");
  lines.push(`  Project Namespace          : ${report.namespace}`);
  lines.push(
    `  Compaction Survival Score  : ${report.compactionSurvivalScore}/100 · Grade ${report.grade}`
  );
  lines.push(`  Static Prompt Token Tax    : ${report.totalTokensPerTurn} tokens/turn`);
  lines.push(
    `  Harness Drift              : ${report.harnessDriftCount} instruction surface${
      report.harnessDriftCount === 1 ? "" : "s"
    }`
  );

  if (report.filesFound && report.filesFound.length > 0) {
    for (const f of report.filesFound) {
      lines.push(`    - ${f.relPath} (${f.bytes} B, ~${f.estimatedTokens} tokens)`);
    }
  }

  lines.push(
    `  Contradictions             : ${
      report.contradictions.length > 0 ? `${report.contradictions.length} detected` : "None"
    }`
  );
  if (report.contradictions.length > 0) {
    for (const c of report.contradictions) {
      lines.push(`    * ${c}`);
    }
  }

  lines.push(`  Stale Markers              : ${report.staleMarkers}`);
  lines.push(`  Recent Reverts             : ${report.recentRevertCommits}`);
  lines.push(
    `  Memoreal Status            : ${
      report.hasMemorealConfigured
        ? "Configured (Long-Term Memory Active)"
        : "Not Configured (High Amnesia Risk)"
    }`
  );

  if (!report.hasMemorealConfigured) {
    lines.push("----------------------------------------------------------------");
    lines.push("  Fix in 15s -> npx -y @kolivri/memoreal-mcp setup");
  }
  lines.push("================================================================");
  return lines.join("\n");
}

export async function runCliAudit({ argv = [], stdout = console.log } = {}) {
  const isJson = argv.includes("--json");
  const posArg = argv.find((a) => !a.startsWith("-"));
  const targetDir = posArg ? path.resolve(posArg) : process.cwd();
  const report = auditProjectMemory({ projectDir: targetDir });

  if (isJson) {
    stdout(JSON.stringify(report, null, 2));
  } else {
    stdout(formatAuditReport(report));
  }

  return { ok: true, report };
}
