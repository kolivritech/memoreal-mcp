import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import os from 'node:os';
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

describe('Claude Code Plugin Manifest (.claude-plugin/plugin.json)', () => {
  const pluginJsonPath = path.join(REPO_ROOT, '.claude-plugin', 'plugin.json');
  const pkgJsonPath = path.join(REPO_ROOT, 'package.json');

  it('exists and conforms to plugin manifest specification', () => {
    assert.ok(fs.existsSync(pluginJsonPath), '.claude-plugin/plugin.json must exist');
    const content = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf-8'));
    assert.equal(content.name, 'memoreal');
    assert.equal(content.version, '1.1.0');
    assert.ok(typeof content.description === 'string' && content.description.length > 20);
    assert.equal(content.author?.name, 'Kolivri');
    assert.equal(content.author?.url, 'https://memoreal.kolivri.com');
  });

  it('package.json files array includes .claude-plugin/', () => {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'));
    assert.ok(Array.isArray(pkg.files));
    assert.ok(
      pkg.files.includes('.claude-plugin/'),
      'package.json#files must include .claude-plugin/'
    );
  });
});

describe('install.sh Execution & Security Isolation', () => {
  const installShPath = path.join(REPO_ROOT, 'install.sh');

  it('rejects non-HTTPS remote URLs with non-zero exit code', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-install-url-test-'));
    try {
      const result = spawnSync('bash', [installShPath], {
        env: {
          ...process.env,
          HOME: tmpHome,
          MEMOREAL_URL: 'http://insecure-remote.example.com/v1/mcp',
          MEMOREAL_NONINTERACTIVE: '1',
          MEMOREAL_SKIP_CLAUDE_CLI: '1',
        },
        encoding: 'utf-8',
      });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /must use https:\/\//);
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('rejects API keys containing shell metacharacters', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-install-key-test-'));
    try {
      const maliciousKeys = [
        'mem_dev_key; rm -rf /',
        'key$(whoami)',
        'key`id`',
        'key with spaces',
      ];
      for (const badKey of maliciousKeys) {
        const result = spawnSync('bash', [installShPath], {
          env: {
            ...process.env,
            HOME: tmpHome,
            MEMOREAL_KEY: badKey,
            MEMOREAL_NONINTERACTIVE: '1',
            MEMOREAL_SKIP_CLAUDE_CLI: '1',
          },
          encoding: 'utf-8',
        });
        assert.notEqual(result.status, 0, `Expected failure for key: ${badKey}`);
        assert.match(result.stderr, /Error: Invalid MEMOREAL_KEY format/);
      }
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('normalizes placeholder API keys to empty string without error', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-install-ph-test-'));
    try {
      const placeholders = [
        'mem_dev_your_key_here',
        'mem_dev_...',
        '<your_api_key_here>',
        'your_api_key_here',
      ];
      for (const ph of placeholders) {
        const phHome = path.join(tmpHome, ph.replace(/[^A-Za-z0-9_-]/g, '_'));
        fs.mkdirSync(phHome, { recursive: true });
        const result = spawnSync('bash', [installShPath], {
          env: {
            ...process.env,
            HOME: phHome,
            MEMOREAL_KEY: ph,
            MEMOREAL_NONINTERACTIVE: '1',
            MEMOREAL_SKIP_CLAUDE_CLI: '1',
          },
          encoding: 'utf-8',
        });
        assert.equal(result.status, 0, `Failed on placeholder: ${ph}\nSTDERR: ${result.stderr}`);
        const cfgPath = path.join(phHome, '.memoreal', 'config.env');
        assert.ok(fs.existsSync(cfgPath));
        const cfgContent = fs.readFileSync(cfgPath, 'utf-8');
        assert.match(cfgContent, /MEMOREAL_API_KEY=""/);
      }
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('executes in isolated HOME with XDG_CONFIG_HOME, provisions dual memoreal/memoria configs', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-install-isolated-'));
    const tmpXdg = path.join(tmpHome, 'custom_xdg');
    try {
      const testKey = 'mem_dev_live_test_key_abc123';
      const testUrl = 'https://memoreal.kolivri.com/v1/mcp';
      const result = spawnSync('bash', [installShPath], {
        env: {
          ...process.env,
          HOME: tmpHome,
          XDG_CONFIG_HOME: tmpXdg,
          MEMOREAL_KEY: testKey,
          MEMOREAL_URL: testUrl,
          MEMOREAL_NONINTERACTIVE: '1',
          MEMOREAL_SKIP_CLAUDE_CLI: '1',
        },
        encoding: 'utf-8',
      });
      assert.equal(result.status, 0, `install.sh failed:\n${result.stderr}`);

      const memorealEnv = path.join(tmpHome, '.memoreal', 'config.env');
      assert.ok(fs.existsSync(memorealEnv));
      const stat = fs.statSync(memorealEnv);
      assert.equal(stat.mode & 0o777, 0o600, 'config.env must be mode 0600');
      const envText = fs.readFileSync(memorealEnv, 'utf-8');
      assert.match(envText, new RegExp(`MEMOREAL_API_KEY="${testKey}"`));
      assert.match(envText, new RegExp(`MEMORIA_API_KEY="${testKey}"`));

      const memoriaEnv = path.join(tmpHome, '.memoria', 'config.env');
      assert.ok(fs.existsSync(memoriaEnv));

      const binDir = path.join(tmpHome, '.memoreal', 'bin');
      assert.ok(fs.existsSync(path.join(binDir, 'memoreal-ns')));
      assert.ok(fs.existsSync(path.join(binDir, 'memoria-ns')));
      assert.ok(fs.existsSync(path.join(binDir, 'memoreal-ns.mjs')));
      assert.ok(fs.existsSync(path.join(binDir, 'memoreal-ns.cmd')));
      assert.ok(fs.existsSync(path.join(binDir, 'memoreal-hook.mjs')));

      const opencodeBin = path.join(tmpXdg, 'opencode', 'bin', 'memoreal-ns.mjs');
      assert.ok(fs.existsSync(opencodeBin), 'Must co-install opencode/bin/memoreal-ns.mjs');

      const pluginsDir = path.join(tmpXdg, 'opencode', 'plugins');
      assert.ok(fs.existsSync(path.join(pluginsDir, 'memoreal-hooks.js')));
      assert.ok(fs.existsSync(path.join(pluginsDir, 'memoria-hooks.js')));

      const opencodeJsonPath = path.join(tmpXdg, 'opencode', 'opencode.json');
      assert.ok(fs.existsSync(opencodeJsonPath));
      const opencodeJson = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf-8'));
      assert.ok(opencodeJson.mcp.memoreal);
      assert.ok(opencodeJson.mcp.memoria);
      assert.equal(opencodeJson.mcp.memoreal.url, testUrl);
      assert.equal(opencodeJson.mcp.memoria.url, testUrl);
      assert.equal(opencodeJson.mcp.memoreal.headers.Authorization, `Bearer ${testKey}`);
      assert.equal(opencodeJson.mcp.memoria.headers.Authorization, `Bearer ${testKey}`);

      const cursorJsonPath = path.join(tmpHome, '.cursor', 'mcp.json');
      assert.ok(fs.existsSync(cursorJsonPath));
      const cursorJson = JSON.parse(fs.readFileSync(cursorJsonPath, 'utf-8'));
      assert.ok(cursorJson.mcpServers.memoreal);
      assert.ok(cursorJson.mcpServers.memoria);
      assert.equal(cursorJson.mcpServers.memoreal.url, testUrl);
      assert.equal(cursorJson.mcpServers.memoria.url, testUrl);
      assert.equal(cursorJson.mcpServers.memoreal.headers.Authorization, `Bearer ${testKey}`);
      assert.equal(cursorJson.mcpServers.memoria.headers.Authorization, `Bearer ${testKey}`);

      const continueMemoreal = path.join(tmpHome, '.continue', 'mcpServers', 'memoreal.json');
      const continueMemoria = path.join(tmpHome, '.continue', 'mcpServers', 'memoria.json');
      assert.ok(fs.existsSync(continueMemoreal));
      assert.ok(fs.existsSync(continueMemoria));

      const zedJsonPath = path.join(tmpHome, '.config', 'zed', 'settings.json');
      assert.ok(fs.existsSync(zedJsonPath));
      const zedJson = JSON.parse(fs.readFileSync(zedJsonPath, 'utf-8'));
      assert.ok(zedJson.context_servers.memoreal);
      assert.ok(zedJson.context_servers.memoria);

      const updatedUrl = 'https://custom.memoreal.kolivri.com/v1/mcp';
      const updatedKey = 'mem_dev_updated_key_xyz987';
      const rerunResult = spawnSync('bash', [installShPath], {
        env: {
          ...process.env,
          HOME: tmpHome,
          XDG_CONFIG_HOME: tmpXdg,
          MEMOREAL_KEY: updatedKey,
          MEMOREAL_URL: updatedUrl,
          MEMOREAL_NONINTERACTIVE: '1',
          MEMOREAL_SKIP_CLAUDE_CLI: '1',
        },
        encoding: 'utf-8',
      });
      assert.equal(rerunResult.status, 0);
      const updatedEnv = fs.readFileSync(memorealEnv, 'utf-8');
      assert.match(updatedEnv, new RegExp(`MEMOREAL_API_KEY="${updatedKey}"`));
      assert.match(updatedEnv, new RegExp(`MEMOREAL_URL="${updatedUrl}"`));

      const updatedOpencodeJson = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf-8'));
      assert.equal(updatedOpencodeJson.mcp.memoreal.url, updatedUrl);
      assert.equal(updatedOpencodeJson.mcp.memoreal.headers.Authorization, `Bearer ${updatedKey}`);
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('succeeds without jq installed using node fallback', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-install-nojq-'));
    try {
      const testKey = 'mem_dev_nojq_test_key_123';
      const result = spawnSync('bash', [installShPath], {
        env: {
          ...process.env,
          HOME: tmpHome,
          MEMOREAL_KEY: testKey,
          MEMOREAL_NO_JQ: '1',
          MEMOREAL_NONINTERACTIVE: '1',
          MEMOREAL_SKIP_CLAUDE_CLI: '1',
        },
        encoding: 'utf-8',
      });
      assert.equal(result.status, 0, `Failed without jq:\n${result.stderr}`);
      const opencodeJsonPath = path.join(tmpHome, '.config', 'opencode', 'opencode.json');
      assert.ok(fs.existsSync(opencodeJsonPath));
      const opencodeJson = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf-8'));
      assert.ok(opencodeJson.mcp.memoreal);
      assert.ok(opencodeJson.mcp.memoria);
      assert.equal(opencodeJson.mcp.memoreal.headers.Authorization, `Bearer ${testKey}`);
      assert.equal(opencodeJson.mcp.memoria.headers.Authorization, `Bearer ${testKey}`);

      const cursorJsonPath = path.join(tmpHome, '.cursor', 'mcp.json');
      assert.ok(fs.existsSync(cursorJsonPath));
      const cursorJson = JSON.parse(fs.readFileSync(cursorJsonPath, 'utf-8'));
      assert.ok(cursorJson.mcpServers.memoreal);
      assert.ok(cursorJson.mcpServers.memoria);
      assert.equal(cursorJson.mcpServers.memoreal.headers.Authorization, `Bearer ${testKey}`);
      assert.equal(cursorJson.mcpServers.memoria.headers.Authorization, `Bearer ${testKey}`);
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });
});
