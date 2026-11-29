import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

describe('README.md Documentation', () => {
  const readmeContent = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf-8');

  it('updates default MEMOREAL_API_URL to https://memoreal.kolivri.com', () => {
    assert.match(
      readmeContent,
      /\|\s*`MEMOREAL_API_URL`\s*\|\s*Optional\s*\|\s*`https:\/\/memoreal\.kolivri\.com`\s*\|/
    );
  });

  it('documents all 5 Market Tracks and their context modes', () => {
    assert.ok(readmeContent.includes('## The 5 Market Tracks & Automated Feature Showcases'));
    assert.match(readmeContent, /Software Developers & Engineering Teams.*mode:\s*"organizational"/);
    assert.match(readmeContent, /Automated Call & Customer Support Centers.*mode:\s*"support"/);
    assert.match(readmeContent, /Autonomous & Multi-Agent Builders.*mode:\s*"operational"/);
    assert.match(readmeContent, /Sales, CRM & Revenue Operations AI.*mode:\s*"sales"/);
    assert.match(readmeContent, /Security- & Compliance-First Organizations.*mode:\s*"research"/);
  });

  it('documents Cross-OS support for Windows, Linux/WSL, and macOS', () => {
    assert.ok(readmeContent.includes('## Cross-OS Support (Windows · Linux / WSL · macOS)'));
    assert.ok(readmeContent.includes('PowerShell'));
    assert.ok(readmeContent.includes('%APPDATA%'));
    assert.ok(readmeContent.includes('$XDG_CONFIG_HOME'));
    assert.ok(readmeContent.includes('WSL'));
    assert.ok(readmeContent.includes('macOS'));
  });

  it('documents OpenAI Codex config.toml [mcp_servers.memoreal] and http_headers', () => {
    assert.ok(readmeContent.includes('~/.codex/config.toml'));
    assert.ok(readmeContent.includes('[mcp_servers.memoreal]'));
    assert.ok(readmeContent.includes('http_headers = { "Authorization" = "Bearer your-memoreal-api-key" }'));
  });

  it('documents exact config filenames for Cline and Roo/Kilo Code', () => {
    assert.ok(readmeContent.includes('cline_mcp_settings.json'));
    assert.ok(readmeContent.includes('`mcp_settings.json` in globalStorage'));
  });

  it('documents all 17 supported local AI agent harnesses', () => {
    const harnesses = [
      'Claude Code',
      'Claude Desktop',
      'Cursor',
      'OpenCode',
      'OpenAI Codex',
      'Windsurf',
      'VS Code / GitHub Copilot',
      'Zed',
      'Gemini CLI',
      'Cline',
      'Roo Code',
      'Kilo Code',
      'Continue',
      'Block Goose',
      'Sourcegraph Amp',
      'AWS Kiro & Amazon Q',
      'Trae',
    ];
    for (const harness of harnesses) {
      assert.ok(
        readmeContent.includes(harness),
        `README.md missing harness: ${harness}`
      );
    }
  });

  it('documents 15+ supported programming languages for code intelligence', () => {
    assert.ok(readmeContent.includes('15+ Supported Programming Languages'));
    assert.ok(readmeContent.includes('TypeScript'));
    assert.ok(readmeContent.includes('Python'));
    assert.ok(readmeContent.includes('Go'));
    assert.ok(readmeContent.includes('Rust'));
    assert.ok(readmeContent.includes('Java'));
    assert.ok(readmeContent.includes('C#'));
  });
});

describe('install.sh Script Verification', () => {
  const installShPath = path.join(REPO_ROOT, 'install.sh');
  const installShContent = fs.readFileSync(installShPath, 'utf-8');

  it('passes bash syntax check (bash -n)', () => {
    const result = execFileSync('bash', ['-n', installShPath], { encoding: 'utf-8' });
    assert.equal(result, '');
  });

  it('defaults MEMOREAL_URL to https://memoreal.kolivri.com/v1/mcp', () => {
    assert.match(
      installShContent,
      /MEMOREAL_URL="\$\{MEMOREAL_URL:-\$\{MEMORIA_URL:-https:\/\/memoreal\.kolivri\.com\/v1\/mcp\}\}"/
    );
  });

  it('honors XDG_CONFIG_HOME for OPENCODE_DIR', () => {
    assert.match(
      installShContent,
      /OPENCODE_DIR="\$\{XDG_CONFIG_HOME:-\$HOME\/\.config\}\/opencode"/
    );
  });

  it('copies memoreal-ns.mjs, memoreal-ns.cmd, and memoreal-hook.mjs when present', () => {
    assert.ok(installShContent.includes('cp "$SCRIPT_DIR/bin/memoreal-ns.mjs" "$BIN_DIR/memoreal-ns.mjs"'));
    assert.ok(installShContent.includes('cp "$SCRIPT_DIR/bin/memoreal-ns.cmd" "$BIN_DIR/memoreal-ns.cmd"'));
    assert.ok(installShContent.includes('cp "$SCRIPT_DIR/bin/memoreal-hook.mjs" "$BIN_DIR/memoreal-hook.mjs"'));
  });
});

describe('bin/memoreal-ns and bin/memoria-ns Namespace Resolvers', () => {
  const memorealNs = path.join(REPO_ROOT, 'bin', 'memoreal-ns');
  const memoriaNs = path.join(REPO_ROOT, 'bin', 'memoria-ns');

  it('strips /.codex/worktrees/ suffix on POSIX paths', () => {
    const output = execFileSync(memorealNs, ['/Users/alice/app/.codex/worktrees/feat-1'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(output, '-Users-alice-app');
  });

  it('strips /.worktrees/ suffix and converts Windows backslashes and drive colon', () => {
    const output = execFileSync(memorealNs, ['C:\\Users\\alice\\app\\.worktrees\\feat-1'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(output, 'C-Users-alice-app');
  });

  it('strips /.claude/worktrees/ suffix', () => {
    const output = execFileSync(memorealNs, ['/home/bob/project/.claude/worktrees/task-2'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(output, '-home-bob-project');
  });

  it('strips /.opencode/worktrees/ suffix', () => {
    const output = execFileSync(memorealNs, ['/home/bob/project/.opencode/worktrees/task-3'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(output, '-home-bob-project');
  });

  it('strips trailing slashes on POSIX and Windows paths', () => {
    const outPosix = execFileSync(memorealNs, ['/Users/alice/app/'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(outPosix, '-Users-alice-app');

    const outWin = execFileSync(memorealNs, ['C:\\Users\\alice\\app\\'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(outWin, 'C-Users-alice-app');

    const outAliasPosix = execFileSync(memoriaNs, ['/Users/alice/app/'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(outAliasPosix, '-Users-alice-app');

    const outAliasWin = execFileSync(memoriaNs, ['C:\\Users\\alice\\app\\'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(outAliasWin, 'C-Users-alice-app');
  });

  it('memoria-ns alias behaves identically to memoreal-ns', () => {
    const outCodex = execFileSync(memoriaNs, ['/Users/alice/app/.codex/worktrees/feat-1'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(outCodex, '-Users-alice-app');

    const outWin = execFileSync(memoriaNs, ['C:\\Users\\alice\\app\\.worktrees\\feat-1'], {
      encoding: 'utf-8',
    }).trim();
    assert.equal(outWin, 'C-Users-alice-app');
  });
});
