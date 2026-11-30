import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  auditProjectMemory,
  formatAuditReport,
  runCliAudit,
  INSTRUCTION_CANDIDATES,
  MCP_CONFIG_CANDIDATES,
} from "../src/audit.mjs";

function createTempDir(prefix = "audit-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function cleanupTempDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {}
}

describe("Agent Amnesia & Rule-Rot Scanner (src/audit.mjs)", () => {
  it("exports candidate instruction and MCP configuration constants", () => {
    assert.ok(Array.isArray(INSTRUCTION_CANDIDATES));
    assert.ok(INSTRUCTION_CANDIDATES.includes("CLAUDE.md"));
    assert.ok(INSTRUCTION_CANDIDATES.includes(".cursorrules"));
    assert.ok(INSTRUCTION_CANDIDATES.includes("AGENTS.md"));

    assert.ok(Array.isArray(MCP_CONFIG_CANDIDATES));
    assert.ok(MCP_CONFIG_CANDIDATES.includes(".mcp.json"));
    assert.ok(MCP_CONFIG_CANDIDATES.includes(".cursor/mcp.json"));
    assert.ok(MCP_CONFIG_CANDIDATES.includes("opencode.json"));
  });

  it("(a) detects version & directive contradictions, low score, and CTA on unconfigured drifting repo", () => {
    const tempDir = createTempDir("audit-drift-");
    try {
      fs.writeFileSync(
        path.join(tempDir, "package.json"),
        JSON.stringify({ name: "drifting-service", version: "1.0.0" })
      );

      // Large token count in CLAUDE.md + PostgreSQL 14 + never use yarn + TODO/FIXME markers
      const repeatedText = "Detailed agent instructions and long guidelines for development. ".repeat(
        60
      );
      const claudeMdContent = `# CLAUDE.md Guidelines\n` +
        `We use PostgreSQL 14 for our primary relational database.\n` +
        `Rule: never use yarn for any operations, strictly use npm.\n` +
        `TODO: update migration guide.\n` +
        `FIXME: address legacy auth flow.\n` +
        `${repeatedText}\n`;

      fs.writeFileSync(path.join(tempDir, "CLAUDE.md"), claudeMdContent, "utf8");

      // .cursorrules with PostgreSQL 16 + always use yarn
      const cursorRulesContent = `# Cursor Rules\n` +
        `Target PostgreSQL 16 extensions and queries.\n` +
        `Always use yarn when installing workspace dependencies.\n` +
        `DEPRECATED: old helper module.\n`;

      fs.writeFileSync(path.join(tempDir, ".cursorrules"), cursorRulesContent, "utf8");

      const report = auditProjectMemory({ projectDir: tempDir, runGit: false });

      assert.equal(report.hasMemorealConfigured, false);
      assert.equal(report.namespace, "drifting-service");
      assert.equal(report.harnessDriftCount, 2);
      assert.equal(report.filesFound.length, 2);
      assert.ok(report.totalTokensPerTurn > 300);

      // Verify contradictions
      assert.ok(report.contradictions.length >= 2);
      const versionContradiction = report.contradictions.find((c) =>
        c.includes("PostgreSQL") && c.includes("14") && c.includes("16")
      );
      assert.ok(versionContradiction, "Should detect PostgreSQL version contradiction");

      const directiveContradiction = report.contradictions.find(
        (c) => c.includes("never use yarn") && c.includes("always use yarn")
      );
      assert.ok(directiveContradiction, "Should detect yarn directive contradiction");

      // Stale markers: TODO, FIXME, DEPRECATED
      assert.equal(report.staleMarkers, 3);

      // Compaction survival score should be low (< 50) and grade D or F
      assert.ok(report.compactionSurvivalScore < 50);
      assert.ok(["D", "F"].includes(report.grade));

      // Test formatAuditReport
      const formatted = formatAuditReport(report);
      assert.ok(formatted.includes("Project Namespace          : drifting-service"));
      assert.ok(formatted.includes("Compaction Survival Score  :"));
      assert.ok(formatted.includes("Static Prompt Token Tax    :"));
      assert.ok(formatted.includes("Harness Drift              : 2 instruction surfaces"));
      assert.ok(formatted.includes("Fix in 15s -> npx -y @kolivri/memoreal-mcp setup"));
    } finally {
      cleanupTempDir(tempDir);
    }
  });

  it("(b) detects Memoreal configured repo via .mcp.json and yields high score and Grade A", () => {
    const tempDir = createTempDir("audit-configured-");
    try {
      fs.writeFileSync(
        path.join(tempDir, "package.json"),
        JSON.stringify({ name: "clean-service", version: "1.0.0" })
      );

      fs.writeFileSync(
        path.join(tempDir, ".mcp.json"),
        JSON.stringify(
          {
            mcpServers: {
              memoreal: {
                command: "npx",
                args: ["-y", "@kolivri/memoreal-mcp"],
              },
            },
          },
          null,
          2
        )
      );

      fs.writeFileSync(
        path.join(tempDir, "CLAUDE.md"),
        "# Instructions\nClean single-instruction file with no contradictions.\n",
        "utf8"
      );

      const report = auditProjectMemory({ projectDir: tempDir, runGit: false });

      assert.equal(report.hasMemorealConfigured, true);
      assert.equal(report.namespace, "clean-service");
      assert.equal(report.contradictions.length, 0);
      assert.equal(report.staleMarkers, 0);
      assert.equal(report.harnessDriftCount, 1);
      assert.equal(report.compactionSurvivalScore, 100);
      assert.equal(report.grade, "A");

      const formatted = formatAuditReport(report);
      assert.ok(formatted.includes("100/100 · Grade A"));
      assert.ok(formatted.includes("Configured (Long-Term Memory Active)"));
      // CTA should NOT be present when configured
      assert.ok(!formatted.includes("Fix in 15s -> npx -y @kolivri/memoreal-mcp setup"));
    } finally {
      cleanupTempDir(tempDir);
    }
  });

  it("detects Memoreal configured via instruction comments (<!-- memoreal:start -->) or URL", () => {
    const tempDir = createTempDir("audit-comment-");
    try {
      fs.writeFileSync(
        path.join(tempDir, "AGENTS.md"),
        "# Global Rules\n<!-- memoreal:start -->\nSynced memory\n<!-- memoreal:end -->\n",
        "utf8"
      );

      const report = auditProjectMemory({ projectDir: tempDir, runGit: false });
      assert.equal(report.hasMemorealConfigured, true);
    } finally {
      cleanupTempDir(tempDir);
    }
  });

  it("scans .cursor/rules/*.mdc files when present", () => {
    const tempDir = createTempDir("audit-mdc-");
    try {
      const rulesDir = path.join(tempDir, ".cursor", "rules");
      fs.mkdirSync(rulesDir, { recursive: true });

      fs.writeFileSync(
        path.join(rulesDir, "frontend.mdc"),
        "---\ndescription: Frontend rules\nglobs: *.tsx\n---\nRule: React 18 standards.\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(rulesDir, "backend.mdc"),
        "---\ndescription: Backend rules\nglobs: *.ts\n---\nRule: React 19 standards.\n",
        "utf8"
      );

      const report = auditProjectMemory({ projectDir: tempDir, runGit: false });
      assert.equal(report.filesFound.length, 2);
      assert.ok(report.filesFound.some((f) => f.relPath.includes("frontend.mdc")));
      assert.ok(report.filesFound.some((f) => f.relPath.includes("backend.mdc")));

      // Should detect React 18 vs React 19 contradiction
      const reactConflict = report.contradictions.find(
        (c) => c.includes("React") && c.includes("18") && c.includes("19")
      );
      assert.ok(reactConflict, "Should detect React version conflict across .mdc rules");
    } finally {
      cleanupTempDir(tempDir);
    }
  });

  it("(c) runCliAudit supports --json and formatted terminal output", async () => {
    const tempDir = createTempDir("audit-cli-");
    try {
      fs.writeFileSync(
        path.join(tempDir, "package.json"),
        JSON.stringify({ name: "cli-test-repo", version: "1.0.0" })
      );
      fs.writeFileSync(
        path.join(tempDir, "CONVENTIONS.md"),
        "# Conventions\nNode 20 required.\n",
        "utf8"
      );

      // 1. Test --json flag
      let jsonStdout = "";
      const jsonRes = await runCliAudit({
        argv: ["--json", tempDir],
        stdout: (msg) => {
          jsonStdout += msg;
        },
      });

      assert.equal(jsonRes.ok, true);
      assert.ok(jsonRes.report);
      const parsed = JSON.parse(jsonStdout);
      assert.equal(parsed.namespace, "cli-test-repo");
      assert.equal(parsed.harnessDriftCount, 1);
      assert.equal(typeof parsed.compactionSurvivalScore, "number");
      assert.equal(typeof parsed.grade, "string");

      // 2. Test formatted output
      let textStdout = "";
      const textRes = await runCliAudit({
        argv: [tempDir],
        stdout: (msg) => {
          textStdout += msg;
        },
      });

      assert.equal(textRes.ok, true);
      assert.ok(textStdout.includes("AGENT AMNESIA & RULE-ROT AUDIT SCORECARD"));
      assert.ok(textStdout.includes("cli-test-repo"));
      assert.ok(textStdout.includes("Compaction Survival Score"));
    } finally {
      cleanupTempDir(tempDir);
    }
  });

  it("avoids false contradictions on ordinary prose (next X seconds/minutes) and distinct directives with determiners", () => {
    const tempDir = createTempDir("audit-perturbation-");
    try {
      fs.writeFileSync(
        path.join(tempDir, "package.json"),
        JSON.stringify({ name: "perturbation-repo", version: "1.0.0" })
      );

      const content =
        "# Operational Rules\n" +
        "Wait for the next 5 seconds before retrying.\n" +
        "Schedule background poll within the next 30 minutes.\n" +
        "ALWAYS use the Edit tool for surgical changes.\n" +
        "Never use the force flag on git push.\n";

      fs.writeFileSync(path.join(tempDir, "CLAUDE.md"), content, "utf8");

      const report = auditProjectMemory({ projectDir: tempDir, runGit: false });

      assert.equal(report.contradictions.length, 0, "Should have zero false contradictions");
    } finally {
      cleanupTempDir(tempDir);
    }
  });

  it("detects genuine Next.js version conflicts and opposing directives with determiners", () => {
    const tempDir = createTempDir("audit-next-conflicts-");
    try {
      fs.writeFileSync(
        path.join(tempDir, "package.json"),
        JSON.stringify({ name: "next-conflict-repo", version: "1.0.0" })
      );

      fs.writeFileSync(
        path.join(tempDir, "CLAUDE.md"),
        "We use Next.js 14 for the web app.\nNever use the legacy-api.\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(tempDir, ".cursorrules"),
        "Upgrade to Next 15 app router.\nAlways use the legacy-api for backward compatibility.\n",
        "utf8"
      );

      const report = auditProjectMemory({ projectDir: tempDir, runGit: false });

      assert.equal(report.contradictions.length, 2);
      const nextConflict = report.contradictions.find(
        (c) => c.includes("Next.js") && c.includes("14") && c.includes("15")
      );
      assert.ok(nextConflict, "Should detect Next.js 14 vs 15 conflict");

      const directiveConflict = report.contradictions.find((c) =>
        c.includes("legacy-api")
      );
      assert.ok(directiveConflict, "Should detect opposing legacy-api directive");
    } finally {
      cleanupTempDir(tempDir);
    }
  });
});
