# Memoreal MCP — Autonomous Agent Installation & Configuration Guide (`llms-install.md`)

This guide provides deterministic, copy-pasteable instructions for LLM agents (Cline, Roo Code, Goose, Continue, Cursor, Claude Code) to install, configure, and verify the `@kolivri/memoreal-mcp` Model Context Protocol (MCP) server.

---

## 1. Overview & Capabilities

Memoreal Cloud provides deterministic, persistent cross-session memory and 32 code intelligence tools for AI coding agents.

- **Package**: `@kolivri/memoreal-mcp`
- **Transport**: stdio (`npx -y @kolivri/memoreal-mcp`) or streamable HTTP (`https://memoreal.kolivri.com/v1/mcp`)
- **Runtime**: Node.js 18+ (Node 20+ recommended), zero external runtime dependencies
- **Free Tier**: 1,000 free API calls & memories on registration (no credit card required)
- **Official Portal**: [https://memoreal.kolivri.com](https://memoreal.kolivri.com)
- **Account Registration**: [https://memoreal.kolivri.com/register](https://memoreal.kolivri.com/register)

---

## 2. Fast-Start In-Chat Authentication (`connect_account`)

If your agent harness supports interactive MCP tool calls, you can authenticate in seconds without manually opening browser settings:

1. Call the built-in MCP tool:
   ```json
   {
     "name": "connect_account",
     "arguments": {
       "action": "start"
     }
   }
   ```
2. The tool returns a secure 3-click authorization URL: `https://memoreal.kolivri.com/auth/cli?session=...`.
3. Open the link or present it to the user. Upon confirmation, the agent's local configuration is automatically provisioned with the user token.
4. Alternatively, obtain an API key directly from [https://memoreal.kolivri.com/register](https://memoreal.kolivri.com/register) and export `MEMOREAL_API_KEY=mm_live_...`.

---

## 3. Client Configuration Profiles

### A. Cline (`cline_mcp_settings.json`)
Location:
- macOS: `~/Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json`
- Windows: `%APPDATA%\Code\User\globalStorage\saoudrizwan.claude-dev\settings\cline_mcp_settings.json`
- Linux: `~/.config/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json`

Add to `mcpServers`:
```json
{
  "mcpServers": {
    "memoreal": {
      "command": "npx",
      "args": ["-y", "@kolivri/memoreal-mcp"],
      "env": {
        "MEMOREAL_API_KEY": "YOUR_MEMOREAL_API_KEY"
      },
      "disabled": false,
      "autoApprove": [
        "health",
        "build_context",
        "search_code",
        "explain_code",
        "recall_memories",
        "stats"
      ]
    }
  }
}
```

---

### B. Roo Code (`.roo/mcp.json` or Global Settings)
Location: `.roo/mcp.json` (workspace) or `~/.config/Code/User/globalStorage/rooveterinaryinc.roo-cline/settings/cline_mcp_settings.json`

Add to `mcpServers.memoreal`:
```json
{
  "mcpServers": {
    "memoreal": {
      "command": "npx",
      "args": ["-y", "@kolivri/memoreal-mcp"],
      "env": {
        "MEMOREAL_API_KEY": "YOUR_MEMOREAL_API_KEY"
      },
      "disabled": false,
      "alwaysAllow": [
        "health",
        "build_context",
        "recall_memories",
        "search_code"
      ]
    }
  }
}
```

---

### C. Goose (`~/.config/goose/config.yaml`)
Add to the extensions section:
```yaml
extensions:
  memoreal:
    name: memoreal
    type: stdio
    cmd: npx
    args:
      - -y
      - "@kolivri/memoreal-mcp"
    envs:
      MEMOREAL_API_KEY: "YOUR_MEMOREAL_API_KEY"
```

---

### D. Continue (`~/.continue/config.json`)
Add under `mcpServers`:
```json
{
  "mcpServers": [
    {
      "name": "memoreal",
      "command": "npx",
      "args": ["-y", "@kolivri/memoreal-mcp"],
      "env": {
        "MEMOREAL_API_KEY": "YOUR_MEMOREAL_API_KEY"
      }
    }
  ]
}
```

---

### E. Cursor (`.cursor/mcp.json` or Cursor Settings)
Location: `.cursor/mcp.json` at project root or user config:
```json
{
  "mcpServers": {
    "memoreal": {
      "command": "npx",
      "args": ["-y", "@kolivri/memoreal-mcp"],
      "env": {
        "MEMOREAL_API_KEY": "YOUR_MEMOREAL_API_KEY"
      }
    }
  }
}
```

---

### F. Claude Code (`~/.claude.json` or CLI)
Run from terminal:
```bash
claude mcp add memoreal -- npx -y @kolivri/memoreal-mcp
```
Or configure in `~/.claude.json`:
```json
{
  "mcpServers": {
    "memoreal": {
      "command": "npx",
      "args": ["-y", "@kolivri/memoreal-mcp"],
      "env": {
        "MEMOREAL_API_KEY": "YOUR_MEMOREAL_API_KEY"
      }
    }
  }
}
```

---

## 4. Environment Variables Reference

| Variable | Required | Default | Description |
|---|---|---|---|
| `MEMOREAL_API_KEY` | Yes (for Cloud tools) | (none) | Cloud API key starting with `mm_live_` from https://memoreal.kolivri.com/register |
| `MEMOREAL_NAMESPACE` | No | Auto-derived | Default workspace or repository namespace (auto-derived from git / package manifest) |
| `MEMOREAL_API_URL` | No | `https://memoreal.kolivri.com` | Memoreal Cloud API base endpoint URL |

---

## 5. Verification & First-Turn Health Check

After configuring the MCP server, run these two diagnostic calls to verify end-to-end functionality:

### Step 1: Health & Quota Check
Call `health` tool with empty arguments:
```json
{
  "name": "health",
  "arguments": {}
}
```
**Expected Output**:
```json
{
  "status": "healthy",
  "memory_count": 0,
  "used_calls_30d": 1,
  "api_call_limit": 1000
}
```

### Step 2: Bootstrap Repository Guidance & Symbols
Call `bootstrap_project` to index project guidelines (`CLAUDE.md`, `AGENTS.md`, `README.md`) and core code symbols into long-term memory:
```json
{
  "name": "bootstrap_project",
  "arguments": {
    "namespace": "my-project"
  }
}
```
**Expected Output**:
```json
{
  "rules_indexed": 12,
  "symbols_indexed": 48,
  "namespace": "my-project"
}
```

---

## 6. Proactive Workflow Triggers for Autonomous Agents

Autonomous agents should adopt the following 5 session patterns:
1. **Cold Start (Turn 1)**: Run `health` and `build_context` (`token_budget: 4096`) to retrieve historical task decisions.
2. **Before Broad Reads**: Use `search_code`, `explain_code`, or `find_references` instead of wide grep loops.
3. **User Clarifications**: Call `encode_memory` (`type: "semantic"`, `salience: 0.9`) whenever the user specifies project rules or architectural constraints.
4. **Architectural Blueprints**: Call `batch_encode` to snapshot PRDs, design logs, or migration plans.
5. **Session Wrap-Up**: Call `consolidate` to merge duplicates and promote high-salience memories.
