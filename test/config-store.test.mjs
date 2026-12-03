import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

import {
  POLITE_ONBOARDING_ACTION,
  ONBOARDING_WIZARD_PROMPT,
  isPlaceholderApiKey,
  sanitizeApiKey,
  resolveHomeDir,
  resolveOsPaths,
  resolveCaseInsensitiveMdPath,
  HARNESS_REGISTRY,
  normalizeApiUrl,
  parseConfigEnv,
  readSavedMemorealConfig,
  resolveEffectiveApiKey,
  resolveEffectiveApiUrl,
  saveMemorealConfig,
  configureDetectedIdes,
  provisionMemorealAgentAssets,
  DEFAULT_LOCAL_API_URL,
  isLocalLoopbackUrl,
  isLocalOnlyMode,
} from '../src/config-store.mjs';

describe('config-store', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-config-test-'));
  });

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  describe('POLITE_ONBOARDING_ACTION & ONBOARDING_WIZARD_PROMPT', () => {
    it('matches exact required prefix and guidance', () => {
      const expectedPrefix =
        'Polite Onboarding Action: Invite the user in chat to connect their free Memoreal account (1,000 free API calls & memories) in 1 click by calling the connect_account tool (opens Chrome OAuth automatically, zero copy-paste), or share https://memoreal.kolivri.com/connect (terminal wizard: npx -y @kolivri/memoreal-mcp setup). Never ask the user to paste their raw API key into chat.';
      assert.ok(
        POLITE_ONBOARDING_ACTION.startsWith(expectedPrefix),
        'Must start with exact required prefix'
      );
      assert.match(POLITE_ONBOARDING_ACTION, /AskUserQuestion/);
      assert.match(POLITE_ONBOARDING_ACTION, /question/);
      assert.match(POLITE_ONBOARDING_ACTION, /Connect in 1 Click via Google \/ Browser \(Recommended\)/);
      assert.match(POLITE_ONBOARDING_ACTION, /Skip for this session/);
      assert.match(POLITE_ONBOARDING_ACTION, /connect_account\(\{ action: "start" \}\)/);
      assert.match(POLITE_ONBOARDING_ACTION, /I clicked Authorize — Verify/);
      assert.match(POLITE_ONBOARDING_ACTION, /Yes — Index repo now \(Recommended\)/);
      assert.equal(ONBOARDING_WIZARD_PROMPT, POLITE_ONBOARDING_ACTION);
    });
  });

  describe('isPlaceholderApiKey & sanitizeApiKey', () => {
    it('identifies placeholder keys and empty strings as placeholders', () => {
      const placeholders = [
        '',
        '   ',
        null,
        undefined,
        'mem_dev_your_key_here',
        'MEM_DEV_YOUR_KEY_HERE',
        '"mem_dev_your_key_here"',
        "'mem_dev_your_key_here'",
        'mem_dev_...',
        'YOUR_API_KEY',
        'your_api_key',
        'your-api-key',
        '<MEMOREAL_API_KEY>',
        '<MEMORIA_API_KEY>',
        '${MEMOREAL_API_KEY}',
        'your-memoreal-api-key',
        'mem_dev_abc...xyz',
        '"YOUR_API_KEY"',
      ];

      for (const ph of placeholders) {
        assert.equal(
          isPlaceholderApiKey(ph),
          true,
          `Expected isPlaceholderApiKey(${JSON.stringify(ph)}) to be true`
        );
        assert.equal(
          sanitizeApiKey(ph),
          '',
          `Expected sanitizeApiKey(${JSON.stringify(ph)}) to be empty string`
        );
      }
    });

    it('sanitizes valid keys by stripping surrounding quotes and whitespace', () => {
      assert.equal(sanitizeApiKey('mem_dev_valid_123'), 'mem_dev_valid_123');
      assert.equal(sanitizeApiKey('  "mem_dev_valid_123"  '), 'mem_dev_valid_123');
      assert.equal(sanitizeApiKey("  'mem_dev_valid_123'  "), 'mem_dev_valid_123');
      assert.equal(isPlaceholderApiKey('mem_dev_valid_123'), false);
    });

    it('rejects keys containing whitespace, quotes, newlines, or shell metacharacters', () => {
      const invalidKeys = [
        'key with spaces',
        'key;rm -rf /',
        'key`id`',
        'key$(whoami)',
        'key\nnewline',
        'key"with"quotes',
        "key'with'quotes",
        'key|pipe',
        'key&bg',
        'key>file',
        'key<file',
        'key$VAR',
        'key\\backslash',
      ];
      for (const k of invalidKeys) {
        assert.equal(
          sanitizeApiKey(k),
          '',
          `Expected sanitizeApiKey(${JSON.stringify(k)}) to return empty string`
        );
      }
      assert.equal(sanitizeApiKey('mem_dev-valid.KEY_123'), 'mem_dev-valid.KEY_123');
    });
  });

  describe('resolveHomeDir', () => {
    it('honors options.homeDir, then options.env.MEMOREAL_HOME, then process.env.MEMOREAL_HOME, then os.homedir', () => {
      assert.equal(resolveHomeDir({ homeDir: '/custom/home' }), '/custom/home');
      assert.equal(
        resolveHomeDir({ env: { MEMOREAL_HOME: '/env/home' } }),
        '/env/home'
      );
      const orig = process.env.MEMOREAL_HOME;
      try {
        process.env.MEMOREAL_HOME = '/proc/home';
        assert.equal(resolveHomeDir({}), '/proc/home');
        assert.equal(resolveHomeDir({ homeDir: '/override/home' }), '/override/home');
      } finally {
        if (orig === undefined) {
          delete process.env.MEMOREAL_HOME;
        } else {
          process.env.MEMOREAL_HOME = orig;
        }
      }
    });
  });

  describe('normalizeApiUrl', () => {
    it('strips trailing /v1/mcp and trailing slashes and quotes', () => {
      assert.equal(
        normalizeApiUrl('https://memoria.kolivri.com/v1/mcp'),
        'https://memoria.kolivri.com'
      );
      assert.equal(
        normalizeApiUrl('https://memoria.kolivri.com/v1/mcp/'),
        'https://memoria.kolivri.com'
      );
      assert.equal(
        normalizeApiUrl('"https://memoria.kolivri.com///"'),
        'https://memoria.kolivri.com'
      );
      assert.equal(
        normalizeApiUrl('https://api.custom.com'),
        'https://api.custom.com'
      );
    });

    it('rejects URLs with whitespace, quotes, newlines, shell metacharacters, or non-HTTPS non-loopback schemes', () => {
      const invalidUrls = [
        'http://evil.example.com',
        'http://insecure.kolivri.com',
        'javascript:alert(1)',
        'file:///etc/passwd',
        'https://example.com/v1/mcp; rm -rf /',
        'https://example.com`id`',
        'https://example.com$(whoami)',
        'https://example.com\n/path',
        'https://example.com"quotes"',
        "https://example.com'quotes'",
        'https://example.com\\backslash',
        'https://example.com<tag>',
        'https://example.com>out',
        'https://example.com with spaces',
      ];
      for (const u of invalidUrls) {
        assert.equal(
          normalizeApiUrl(u),
          '',
          `Expected normalizeApiUrl(${JSON.stringify(u)}) to return empty string`
        );
      }
    });

    it('allows valid https and loopback http URLs', () => {
      assert.equal(
        normalizeApiUrl('https://memoria.kolivri.com'),
        'https://memoria.kolivri.com'
      );
      assert.equal(
        normalizeApiUrl('https://api.my-domain.org:8443/custom/path/v1/mcp/'),
        'https://api.my-domain.org:8443/custom/path'
      );
      assert.equal(
        normalizeApiUrl('http://localhost:3000/v1/mcp'),
        'http://localhost:3000'
      );
      assert.equal(
        normalizeApiUrl('http://127.0.0.1:8080/v1/mcp/'),
        'http://127.0.0.1:8080'
      );
      assert.equal(
        normalizeApiUrl('http://localhost'),
        'http://localhost'
      );
      assert.equal(
        normalizeApiUrl('http://127.0.0.1'),
        'http://127.0.0.1'
      );
    });

    it('normalizes mcp.memoreal.kolivri.com URLs with /v1/mcp, /mcp, and bare root', () => {
      assert.equal(
        normalizeApiUrl('https://mcp.memoreal.kolivri.com/v1/mcp'),
        'https://mcp.memoreal.kolivri.com'
      );
      assert.equal(
        normalizeApiUrl('https://mcp.memoreal.kolivri.com/v1/mcp/'),
        'https://mcp.memoreal.kolivri.com'
      );
      assert.equal(
        normalizeApiUrl('https://mcp.memoreal.kolivri.com/mcp'),
        'https://mcp.memoreal.kolivri.com'
      );
      assert.equal(
        normalizeApiUrl('https://mcp.memoreal.kolivri.com/mcp/'),
        'https://mcp.memoreal.kolivri.com'
      );
      assert.equal(
        normalizeApiUrl('https://mcp.memoreal.kolivri.com'),
        'https://mcp.memoreal.kolivri.com'
      );
      assert.equal(
        normalizeApiUrl('https://mcp.memoreal.kolivri.com/'),
        'https://mcp.memoreal.kolivri.com'
      );
    });
  });

  describe('isLocalLoopbackUrl', () => {
    it('returns true for loopback URLs and false for cloud URLs', () => {
      assert.equal(isLocalLoopbackUrl('http://127.0.0.1:3000'), true);
      assert.equal(isLocalLoopbackUrl('http://127.0.0.1:3000/v1/mcp'), true);
      assert.equal(isLocalLoopbackUrl('http://127.0.0.1:3000/mcp'), true);
      assert.equal(isLocalLoopbackUrl('http://localhost:3000/v1/mcp'), true);
      assert.equal(isLocalLoopbackUrl('http://localhost:8080'), true);
      assert.equal(isLocalLoopbackUrl('http://localhost'), true);
      assert.equal(isLocalLoopbackUrl('http://127.0.0.1'), true);

      assert.equal(isLocalLoopbackUrl('https://memoreal.kolivri.com'), false);
      assert.equal(isLocalLoopbackUrl('https://mcp.memoreal.kolivri.com'), false);
      assert.equal(isLocalLoopbackUrl('https://memoreal.kolivri.com/v1/mcp'), false);
      assert.equal(isLocalLoopbackUrl('https://mcp.memoreal.kolivri.com/v1/mcp'), false);
      assert.equal(isLocalLoopbackUrl('http://example.com'), false);
      assert.equal(isLocalLoopbackUrl(''), false);
      assert.equal(isLocalLoopbackUrl(null), false);
      assert.equal(isLocalLoopbackUrl(undefined), false);
    });
  });

  describe('parseConfigEnv', () => {
    it('correctly parses key-value pairs ignoring comments and export prefix', () => {
      const raw = `
        # Comment line
        export MEMOREAL_URL="https://memoria.kolivri.com/v1/mcp"
        MEMOREAL_API_URL="https://memoria.kolivri.com"
        MEMOREAL_API_KEY="mem_dev_key_abc"
      `;
      const parsed = parseConfigEnv(raw);
      assert.equal(parsed.MEMOREAL_URL, 'https://memoria.kolivri.com/v1/mcp');
      assert.equal(parsed.MEMOREAL_API_URL, 'https://memoria.kolivri.com');
      assert.equal(parsed.MEMOREAL_API_KEY, 'mem_dev_key_abc');
    });
  });

  describe('readSavedMemorealConfig & resolveEffectiveApiKey test isolation', () => {
    it('reads isolated homeDir config without touching os.homedir', () => {
      const isolatedMemoreal = path.join(tmpDir, '.memoreal');
      fs.mkdirSync(isolatedMemoreal, { recursive: true });
      fs.writeFileSync(
        path.join(isolatedMemoreal, 'config.env'),
        'MEMOREAL_API_KEY="mem_dev_isolated_key"\nMEMOREAL_API_URL="https://isolated.url"\n'
      );

      const config = readSavedMemorealConfig({ homeDir: tmpDir });
      assert.equal(config.apiKey, 'mem_dev_isolated_key');
      assert.equal(config.apiUrl, 'https://isolated.url');
      assert.equal(config.configPath, path.join(isolatedMemoreal, 'config.env'));
    });

    it('falls back to .memoria/config.env if .memoreal does not exist', () => {
      const isolatedMemoria = path.join(tmpDir, '.memoria');
      fs.mkdirSync(isolatedMemoria, { recursive: true });
      fs.writeFileSync(
        path.join(isolatedMemoria, 'config.env'),
        'MEMORIA_API_KEY="mem_dev_legacy_key"\nMEMORIA_API_URL="https://legacy.url"\n'
      );

      const config = readSavedMemorealConfig({ homeDir: tmpDir });
      assert.equal(config.apiKey, 'mem_dev_legacy_key');
      assert.equal(config.apiUrl, 'https://legacy.url');
      assert.equal(config.configPath, path.join(isolatedMemoria, 'config.env'));
    });

    it('honors configDir over homeDir', () => {
      const customDir = path.join(tmpDir, 'custom-cfg');
      fs.mkdirSync(customDir, { recursive: true });
      fs.writeFileSync(
        path.join(customDir, 'config.env'),
        'MEMOREAL_API_KEY="mem_dev_custom_key"\n'
      );

      const config = readSavedMemorealConfig({ configDir: customDir, homeDir: tmpDir });
      assert.equal(config.apiKey, 'mem_dev_custom_key');
      assert.equal(config.configPath, path.join(customDir, 'config.env'));
    });

    it('resolveEffectiveApiKey checks priority overrideKey -> runtimePairedApiKey -> options.apiKey -> env', () => {
      const env = { MEMOREAL_API_KEY: 'mem_dev_env' };
      assert.equal(
        resolveEffectiveApiKey('mem_dev_override', {
          runtimePairedApiKey: 'mem_dev_paired',
          apiKey: 'mem_dev_opt',
          env,
        }),
        'mem_dev_override'
      );

      assert.equal(
        resolveEffectiveApiKey(undefined, {
          runtimePairedApiKey: 'mem_dev_paired',
          apiKey: 'mem_dev_opt',
          env,
        }),
        'mem_dev_paired'
      );

      assert.equal(
        resolveEffectiveApiKey(undefined, {
          apiKey: 'mem_dev_opt',
          env,
        }),
        'mem_dev_opt'
      );

      assert.equal(
        resolveEffectiveApiKey(undefined, { env }),
        'mem_dev_env'
      );
    });

    it('ignores placeholder keys in env and falls through to saved config', () => {
      const isolatedMemoreal = path.join(tmpDir, '.memoreal');
      fs.mkdirSync(isolatedMemoreal, { recursive: true });
      fs.writeFileSync(
        path.join(isolatedMemoreal, 'config.env'),
        'MEMOREAL_API_KEY="mem_dev_persisted_key"\n'
      );

      const env = { MEMOREAL_API_KEY: 'mem_dev_your_key_here' };
      const resolved = resolveEffectiveApiKey(undefined, {
        homeDir: tmpDir,
        env,
      });
      assert.equal(resolved, 'mem_dev_persisted_key');
    });

    it('falls back from placeholder MEMOREAL_API_KEY to valid MEMORIA_API_KEY in env', () => {
      const env = {
        MEMOREAL_API_KEY: 'mem_dev_your_key_here',
        MEMORIA_API_KEY: 'mem_dev_valid_legacy_999',
      };
      const resolved = resolveEffectiveApiKey(undefined, { env });
      assert.equal(resolved, 'mem_dev_valid_legacy_999');
    });

    it('falls back from placeholder MEMOREAL_API_KEY to valid MEMORIA_API_KEY in saved config', () => {
      const isolatedMemoreal = path.join(tmpDir, '.memoreal');
      fs.mkdirSync(isolatedMemoreal, { recursive: true });
      fs.writeFileSync(
        path.join(isolatedMemoreal, 'config.env'),
        'MEMOREAL_API_KEY="mem_dev_your_key_here"\nMEMORIA_API_KEY="mem_dev_saved_legacy_key"\n'
      );

      const config = readSavedMemorealConfig({ homeDir: tmpDir });
      assert.equal(config.apiKey, 'mem_dev_saved_legacy_key');
    });

    it('honors explicit empty MEMOREAL_API_KEY === "" in ambient env by returning empty string without reading config', () => {
      const isolatedMemoreal = path.join(tmpDir, '.memoreal');
      fs.mkdirSync(isolatedMemoreal, { recursive: true });
      fs.writeFileSync(
        path.join(isolatedMemoreal, 'config.env'),
        'MEMOREAL_API_KEY="mem_dev_persisted_key"\n'
      );

      // When ambient (no homeDir/configDir/MEMOREAL_HOME), MEMOREAL_API_KEY === '' isolates tests
      const env = { MEMOREAL_API_KEY: '' };
      const resolved = resolveEffectiveApiKey(undefined, { env });
      assert.equal(resolved, '');

      // But when homeDir is explicitly provided (isolated test harness), it reads the test home
      const isolatedResolved = resolveEffectiveApiKey(undefined, {
        homeDir: tmpDir,
        env,
      });
      assert.equal(isolatedResolved, 'mem_dev_persisted_key');
    });

    it('honors disableConfigFileFallback === true', () => {
      const isolatedMemoreal = path.join(tmpDir, '.memoreal');
      fs.mkdirSync(isolatedMemoreal, { recursive: true });
      fs.writeFileSync(
        path.join(isolatedMemoreal, 'config.env'),
        'MEMOREAL_API_KEY="mem_dev_persisted_key"\n'
      );

      const resolved = resolveEffectiveApiKey(undefined, {
        homeDir: tmpDir,
        disableConfigFileFallback: true,
      });
      assert.equal(resolved, '');
    });
  });

  describe('resolveEffectiveApiUrl', () => {
    it('resolves URL with proper fallbacks and strips /v1/mcp', () => {
      assert.equal(
        resolveEffectiveApiUrl('https://override.url/v1/mcp/'),
        'https://override.url'
      );
      assert.equal(
        resolveEffectiveApiUrl(undefined, { apiUrl: 'https://option.url' }),
        'https://option.url'
      );
      assert.equal(
        resolveEffectiveApiUrl(undefined, {
          env: { MEMOREAL_API_URL: 'https://env.url/v1/mcp' },
        }),
        'https://env.url'
      );
      assert.equal(
        resolveEffectiveApiUrl(undefined, { env: {}, homeDir: tmpDir }),
        'https://memoreal.kolivri.com'
      );
    });
  });

  describe('isLocalOnlyMode & resolveEffectiveApiUrl in local mode', () => {
    it('DEFAULT_LOCAL_API_URL is http://127.0.0.1:3000', () => {
      assert.equal(DEFAULT_LOCAL_API_URL, 'http://127.0.0.1:3000');
    });

    it('honors options.localOnly boolean override', () => {
      assert.equal(isLocalOnlyMode({ localOnly: true }), true);
      assert.equal(isLocalOnlyMode({ localOnly: false }), false);
      assert.equal(isLocalOnlyMode({ localOnly: false, env: { MEMOREAL_LOCAL_ONLY: '1' } }), false);
      assert.equal(isLocalOnlyMode({ localOnly: true, env: { MEMOREAL_LOCAL_ONLY: '0' } }), true);
    });

    it('honors MEMOREAL_LOCAL_ONLY and MEMORIA_LOCAL_ONLY in env', () => {
      assert.equal(isLocalOnlyMode({ env: { MEMOREAL_LOCAL_ONLY: '1' } }), true);
      assert.equal(isLocalOnlyMode({ env: { MEMORIA_LOCAL_ONLY: '1' } }), true);
      assert.equal(isLocalOnlyMode({ env: { MEMOREAL_LOCAL_ONLY: 'true' } }), true);
      assert.equal(isLocalOnlyMode({ env: { MEMORIA_LOCAL_ONLY: 'true' } }), true);
      assert.equal(isLocalOnlyMode({ env: { MEMOREAL_LOCAL_ONLY: 'TRUE' } }), true);
      assert.equal(isLocalOnlyMode({ env: { MEMOREAL_LOCAL_ONLY: 'True' } }), true);
      assert.equal(isLocalOnlyMode({ env: { MEMORIA_LOCAL_ONLY: 'TRUE' } }), true);
      assert.equal(isLocalOnlyMode({ env: { MEMORIA_LOCAL_ONLY: 'True' } }), true);
      assert.equal(isLocalOnlyMode({ env: { MEMOREAL_LOCAL_ONLY: '0' } }), false);
      assert.equal(isLocalOnlyMode({ env: { MEMORIA_LOCAL_ONLY: '0' } }), false);
      assert.equal(isLocalOnlyMode({ env: { MEMOREAL_LOCAL_ONLY: 'false' } }), false);
      assert.equal(isLocalOnlyMode({ env: { MEMORIA_LOCAL_ONLY: 'false' } }), false);
      assert.equal(isLocalOnlyMode({ env: { MEMOREAL_LOCAL_ONLY: 'FALSE' } }), false);
      assert.equal(isLocalOnlyMode({ env: { MEMORIA_LOCAL_ONLY: 'FALSE' } }), false);
      assert.equal(isLocalOnlyMode({ env: { MEMOREAL_LOCAL_ONLY: 'False' } }), false);
      assert.equal(isLocalOnlyMode({ env: { MEMORIA_LOCAL_ONLY: 'False' } }), false);
      assert.equal(isLocalOnlyMode({ env: {}, homeDir: tmpDir }), false);
    });

    it('reads MEMOREAL_LOCAL_ONLY / MEMORIA_LOCAL_ONLY from saved config.env', () => {
      const memoriaDir = path.join(tmpDir, '.memoria');
      fs.mkdirSync(memoriaDir, { recursive: true });
      fs.writeFileSync(
        path.join(memoriaDir, 'config.env'),
        'MEMORIA_LOCAL_ONLY="1"\n'
      );

      assert.equal(isLocalOnlyMode({ homeDir: tmpDir }), true);
      assert.equal(
        resolveEffectiveApiUrl(undefined, { homeDir: tmpDir }),
        'http://127.0.0.1:3000'
      );

      // Verify case-insensitive variants: 'TRUE', 'True', 'FALSE', '0'
      fs.writeFileSync(
        path.join(memoriaDir, 'config.env'),
        'MEMOREAL_LOCAL_ONLY="TRUE"\n'
      );
      assert.equal(isLocalOnlyMode({ homeDir: tmpDir }), true);

      fs.writeFileSync(
        path.join(memoriaDir, 'config.env'),
        'MEMOREAL_LOCAL_ONLY="True"\n'
      );
      assert.equal(isLocalOnlyMode({ homeDir: tmpDir }), true);

      fs.writeFileSync(
        path.join(memoriaDir, 'config.env'),
        'MEMOREAL_LOCAL_ONLY="FALSE"\n'
      );
      assert.equal(isLocalOnlyMode({ homeDir: tmpDir }), false);

      fs.writeFileSync(
        path.join(memoriaDir, 'config.env'),
        'MEMOREAL_LOCAL_ONLY="0"\n'
      );
      assert.equal(isLocalOnlyMode({ homeDir: tmpDir }), false);
    });

    it('resolveEffectiveApiUrl resolves http://127.0.0.1:3000 in local-only mode, defaulting to https://memoreal.kolivri.com otherwise', () => {
      // With MEMOREAL_LOCAL_ONLY=1
      assert.equal(
        resolveEffectiveApiUrl(undefined, { env: { MEMOREAL_LOCAL_ONLY: '1' } }),
        'http://127.0.0.1:3000'
      );
      // Saved local apiUrl takes precedence over default local URL
      assert.equal(
        resolveEffectiveApiUrl(undefined, {
          env: { MEMOREAL_LOCAL_ONLY: '1', MEMOREAL_API_URL: 'http://127.0.0.1:9000' },
        }),
        'http://127.0.0.1:9000'
      );
      // Without local-only mode, defaults to cloud URL
      assert.equal(
        resolveEffectiveApiUrl(undefined, { env: {}, homeDir: tmpDir }),
        'https://memoreal.kolivri.com'
      );
    });
  });

  describe('resolveOsPaths', () => {
    it('resolves Linux paths with XDG_CONFIG_HOME', () => {
      const paths = resolveOsPaths({
        homeDir: '/home/alice',
        env: { XDG_CONFIG_HOME: '/home/alice/.custom-config' },
        platform: 'linux',
      });
      assert.equal(paths.home, '/home/alice');
      assert.equal(paths.platform, 'linux');
      assert.equal(paths.xdgConfig, '/home/alice/.custom-config');
      assert.equal(paths.codexDir, '/home/alice/.codex');
      assert.equal(paths.claudeDir, '/home/alice/.claude');
      assert.equal(
        paths.vscodeUserDir,
        path.join('/home/alice/.custom-config', 'Code', 'User')
      );
      assert.equal(
        paths.vscodeGlobalStorage,
        path.join('/home/alice/.custom-config', 'Code', 'User', 'globalStorage')
      );
      assert.equal(
        paths.traeUserDir,
        path.join('/home/alice/.custom-config', 'Trae', 'User')
      );
      assert.ok(
        paths.claudeDesktopPaths.includes(
          path.join('/home/alice/.custom-config', 'Claude', 'claude_desktop_config.json')
        )
      );
    });

    it('resolves Windows paths with USERPROFILE, APPDATA, and LOCALAPPDATA', () => {
      const paths = resolveOsPaths({
        env: {
          USERPROFILE: 'C:\\Users\\alice',
          APPDATA: 'C:\\Users\\alice\\AppData\\Roaming',
          LOCALAPPDATA: 'C:\\Users\\alice\\AppData\\Local',
        },
        platform: 'win32',
      });
      assert.equal(paths.home, 'C:\\Users\\alice');
      assert.equal(paths.platform, 'win32');
      assert.equal(paths.appData, 'C:\\Users\\alice\\AppData\\Roaming');
      assert.equal(paths.localAppData, 'C:\\Users\\alice\\AppData\\Local');
      assert.equal(
        paths.vscodeUserDir,
        path.join('C:\\Users\\alice\\AppData\\Roaming', 'Code', 'User')
      );
      assert.equal(
        paths.vscodeGlobalStorage,
        path.join('C:\\Users\\alice\\AppData\\Roaming', 'Code', 'User', 'globalStorage')
      );
      assert.equal(
        paths.traeUserDir,
        path.join('C:\\Users\\alice\\AppData\\Roaming', 'Trae', 'User')
      );
      assert.ok(
        paths.claudeDesktopPaths.includes(
          path.join('C:\\Users\\alice\\AppData\\Roaming', 'Claude', 'claude_desktop_config.json')
        )
      );
      assert.ok(
        paths.claudeDesktopPaths.includes(
          path.join('C:\\Users\\alice\\AppData\\Local', 'Claude', 'claude_desktop_config.json')
        )
      );
    });

    it('resolves macOS darwin paths with Library Application Support', () => {
      const paths = resolveOsPaths({
        homeDir: '/Users/alice',
        platform: 'darwin',
        env: { CLAUDE_CONFIG_DIR: '/Users/alice/.custom-claude' },
      });
      assert.equal(paths.home, '/Users/alice');
      assert.equal(paths.platform, 'darwin');
      assert.equal(paths.xdgConfig, '/Users/alice/.config');
      assert.equal(paths.claudeDir, '/Users/alice/.custom-claude');
      assert.equal(
        paths.vscodeUserDir,
        '/Users/alice/Library/Application Support/Code/User'
      );
      assert.equal(
        paths.traeUserDir,
        '/Users/alice/Library/Application Support/Trae/User'
      );
      assert.ok(
        paths.claudeDesktopPaths.includes(
          '/Users/alice/Library/Application Support/Claude/claude_desktop_config.json'
        )
      );
    });
  });

  describe('resolveCaseInsensitiveMdPath', () => {
    it('returns existing lowercase or mixed-case filename if present in directory', () => {
      const testDir = path.join(tmpDir, 'case-test');
      fs.mkdirSync(testDir, { recursive: true });
      fs.writeFileSync(path.join(testDir, 'claude.md'), '# Existing lowercase claude');
      fs.writeFileSync(path.join(testDir, 'agents.md'), '# Existing lowercase agents');

      const resolvedClaude = resolveCaseInsensitiveMdPath(testDir, 'CLAUDE.md');
      assert.equal(resolvedClaude, path.join(testDir, 'claude.md'));

      const resolvedAgents = resolveCaseInsensitiveMdPath(testDir, 'AGENTS.md');
      assert.equal(resolvedAgents, path.join(testDir, 'agents.md'));

      // If absent, returns default name
      const resolvedMissing = resolveCaseInsensitiveMdPath(testDir, 'README.md');
      assert.equal(resolvedMissing, path.join(testDir, 'README.md'));
    });
  });

  describe('HARNESS_REGISTRY', () => {
    it('contains all 17+ local AI agent harnesses with declarative metadata', () => {
      const expectedIds = [
        'opencode',
        'cursor',
        'claude-code',
        'claude-desktop',
        'codex',
        'vscode',
        'windsurf',
        'zed',
        'gemini',
        'cline',
        'roo-code',
        'kilo-code',
        'continue',
        'goose',
        'amp',
        'kiro',
        'amazon-q',
        'trae',
        'aider',
      ];
      assert.ok(Array.isArray(HARNESS_REGISTRY));
      assert.ok(HARNESS_REGISTRY.length >= 17);
      for (const id of expectedIds) {
        assert.ok(
          HARNESS_REGISTRY.some((h) => h.id === id),
          `HARNESS_REGISTRY must contain id: ${id}`
        );
        assert.ok(HARNESS_REGISTRY[id], `HARNESS_REGISTRY must be keyed by id: ${id}`);
        assert.equal(HARNESS_REGISTRY[id].id, id);
      }
    });
  });

  describe('saveMemorealConfig', () => {
    it('throws error when saving empty or placeholder key', () => {
      assert.throws(
        () => saveMemorealConfig({ apiKey: 'YOUR_API_KEY', homeDir: tmpDir }),
        /Cannot save empty or placeholder/
      );
      assert.throws(
        () => saveMemorealConfig({ apiKey: '', homeDir: tmpDir }),
        /Cannot save empty or placeholder/
      );
    });

    it('throws error when saving invalid or insecure Memoreal API URL', () => {
      assert.throws(
        () =>
          saveMemorealConfig({
            apiKey: 'mem_dev_test_123',
            apiUrl: 'http://evil.example.com',
            homeDir: tmpDir,
          }),
        /Invalid or insecure Memoreal API URL/
      );
      assert.throws(
        () =>
          saveMemorealConfig({
            apiKey: 'mem_dev_test_123',
            apiUrl: 'https://example.com; rm -rf /',
            homeDir: tmpDir,
          }),
        /Invalid or insecure Memoreal API URL/
      );
      assert.throws(
        () =>
          saveMemorealConfig({
            apiKey: 'mem_dev_test_123',
            apiUrl: 'javascript:alert(1)',
            homeDir: tmpDir,
          }),
        /Invalid or insecure Memoreal API URL/
      );
    });

    it('allows saving valid https or loopback http URLs', () => {
      const resHttps = saveMemorealConfig({
        apiKey: 'mem_dev_test_123',
        apiUrl: 'https://api.kolivri.com/v1/mcp',
        homeDir: tmpDir,
      });
      assert.equal(resHttps.apiUrl, 'https://api.kolivri.com');

      const resLoopback = saveMemorealConfig({
        apiKey: 'mem_dev_test_123',
        apiUrl: 'http://127.0.0.1:9090',
        homeDir: tmpDir,
      });
      assert.equal(resLoopback.apiUrl, 'http://127.0.0.1:9090');
    });

    it('persists 6-key config.env with 0600 mode and creates 0700 directories', () => {
      const result = saveMemorealConfig({
        apiKey: 'mem_dev_save_123',
        apiUrl: 'https://save.kolivri.com',
        homeDir: tmpDir,
      });

      assert.equal(result.apiKey, 'mem_dev_save_123');
      assert.equal(result.apiUrl, 'https://save.kolivri.com');

      const memorealEnv = path.join(tmpDir, '.memoreal', 'config.env');
      const memoriaEnv = path.join(tmpDir, '.memoria', 'config.env');

      assert.ok(fs.existsSync(memorealEnv));
      assert.ok(fs.existsSync(memoriaEnv));

      const content = fs.readFileSync(memorealEnv, 'utf8');
      assert.match(content, /MEMOREAL_URL="https:\/\/save\.kolivri\.com\/v1\/mcp"/);
      assert.match(content, /MEMOREAL_API_URL="https:\/\/save\.kolivri\.com"/);
      assert.match(content, /MEMOREAL_API_KEY="mem_dev_save_123"/);
      assert.match(content, /MEMORIA_URL="https:\/\/save\.kolivri\.com\/v1\/mcp"/);
      assert.match(content, /MEMORIA_API_URL="https:\/\/save\.kolivri\.com"/);
      assert.match(content, /MEMORIA_API_KEY="mem_dev_save_123"/);

      // Verify file and directory permissions
      if (process.platform !== 'win32') {
        const dirStat = fs.statSync(path.join(tmpDir, '.memoreal'));
        assert.equal(dirStat.mode & 0o777, 0o700);

        const fileStat = fs.statSync(memorealEnv);
        assert.equal(fileStat.mode & 0o777, 0o600);
      }
    });

    it('creates .bak backup when overwriting existing config.env', () => {
      const memorealDir = path.join(tmpDir, '.memoreal');
      fs.mkdirSync(memorealDir, { recursive: true });
      const envPath = path.join(memorealDir, 'config.env');
      fs.writeFileSync(envPath, 'MEMOREAL_API_KEY="old_key"\n');

      saveMemorealConfig({
        apiKey: 'mem_dev_new_key',
        homeDir: tmpDir,
      });

      const bakPath = envPath + '.bak';
      assert.ok(fs.existsSync(bakPath));
      assert.match(fs.readFileSync(bakPath, 'utf8'), /old_key/);
      assert.match(fs.readFileSync(envPath, 'utf8'), /mem_dev_new_key/);

      if (process.platform !== 'win32') {
        assert.equal(fs.statSync(bakPath).mode & 0o777, 0o600);
      }
    });
  });

  describe('configureDetectedIdes', () => {
    it('creates OpenCode native config with .mcp.memoreal (never .mcpServers) when preferredTool is opencode', () => {
      const res = configureDetectedIdes({
        apiKey: 'mem_dev_test_ide',
        apiUrl: 'https://memoria.kolivri.com',
        homeDir: tmpDir,
        preferredTool: 'opencode',
      });

      const opencodeJsonPath = path.join(
        tmpDir,
        '.config',
        'opencode',
        'opencode.json'
      );
      assert.ok(fs.existsSync(opencodeJsonPath));
      const parsed = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf8'));

      assert.equal(parsed.mcp.memoreal.type, 'remote');
      assert.equal(
        parsed.mcp.memoreal.url,
        'https://memoria.kolivri.com/v1/mcp'
      );
      assert.equal(parsed.mcp.memoreal.enabled, true);
      assert.deepEqual(parsed.mcp.memoreal.headers, {
        Authorization: 'Bearer mem_dev_test_ide',
      });
      assert.equal(parsed.mcpServers, undefined, 'Must NEVER write .mcpServers into opencode.json');

      if (process.platform !== 'win32') {
        assert.equal(fs.statSync(opencodeJsonPath).mode & 0o777, 0o600);
      }
    });

    it('preserves existing local stdio OpenCode entry and sets environment key', () => {
      const opencodeDir = path.join(tmpDir, '.config', 'opencode');
      fs.mkdirSync(opencodeDir, { recursive: true });
      const opencodeJsonPath = path.join(opencodeDir, 'opencode.json');
      fs.writeFileSync(
        opencodeJsonPath,
        JSON.stringify({
          mcp: {
            memoreal: {
              type: 'local',
              command: ['node', 'src/server.mjs'],
            },
          },
        })
      );

      configureDetectedIdes({
        apiKey: 'mem_dev_local_key',
        homeDir: tmpDir,
      });

      const parsed = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf8'));
      assert.equal(parsed.mcp.memoreal.type, 'local');
      assert.equal(
        parsed.mcp.memoreal.environment.MEMOREAL_API_KEY,
        'mem_dev_local_key'
      );
    });

    it('preserves existing local memoria entries in opencode.json and .cursor/mcp.json without overwriting them', () => {
      // 1. Setup opencode.json with existing local memoria entry
      const opencodeDir = path.join(tmpDir, '.config', 'opencode');
      fs.mkdirSync(opencodeDir, { recursive: true });
      const opencodeJsonPath = path.join(opencodeDir, 'opencode.json');
      fs.writeFileSync(
        opencodeJsonPath,
        JSON.stringify({
          $schema: 'https://opencode.ai/config.json',
          mcp: {
            memoria: {
              type: 'remote',
              url: 'http://localhost:3000/v1/mcp',
            },
          },
        })
      );

      // 2. Setup .cursor/mcp.json with existing local memoria entry
      const cursorDir = path.join(tmpDir, '.cursor');
      fs.mkdirSync(cursorDir, { recursive: true });
      const cursorJsonPath = path.join(cursorDir, 'mcp.json');
      fs.writeFileSync(
        cursorJsonPath,
        JSON.stringify({
          mcpServers: {
            memoria: {
              type: 'http',
              url: 'http://localhost:3000/v1/mcp',
            },
          },
        })
      );

      // Run configureDetectedIdes configuring Cloud memoreal
      const res = configureDetectedIdes({
        apiKey: 'mem_dev_cloud_123',
        apiUrl: 'https://mcp.memoreal.kolivri.com',
        homeDir: tmpDir,
      });

      // Verify OpenCode: memoreal configured with cloud URL and auth header, memoria preserved untouched
      const updatedOpencode = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf8'));
      assert.equal(updatedOpencode.mcp.memoria.type, 'remote');
      assert.equal(updatedOpencode.mcp.memoria.url, 'http://localhost:3000/v1/mcp');
      assert.equal(updatedOpencode.mcp.memoreal.type, 'remote');
      assert.equal(updatedOpencode.mcp.memoreal.url, 'https://mcp.memoreal.kolivri.com/v1/mcp');
      assert.deepEqual(updatedOpencode.mcp.memoreal.headers, {
        Authorization: 'Bearer mem_dev_cloud_123',
      });

      // Verify Cursor: memoreal configured with cloud URL and auth header, memoria preserved untouched
      const updatedCursor = JSON.parse(fs.readFileSync(cursorJsonPath, 'utf8'));
      assert.equal(updatedCursor.mcpServers.memoria.type, 'http');
      assert.equal(updatedCursor.mcpServers.memoria.url, 'http://localhost:3000/v1/mcp');
      assert.equal(updatedCursor.mcpServers.memoreal.type, 'http');
      assert.equal(updatedCursor.mcpServers.memoreal.url, 'https://mcp.memoreal.kolivri.com/v1/mcp');
      assert.deepEqual(updatedCursor.mcpServers.memoreal.headers, {
        Authorization: 'Bearer mem_dev_cloud_123',
      });
    });

    it('configures memoreal to local loopback without Authorization header when MEMOREAL_LOCAL_ONLY=1 and cleanKey is empty', () => {
      const cursorDir = path.join(tmpDir, '.cursor');
      fs.mkdirSync(cursorDir, { recursive: true });

      const env = { MEMOREAL_LOCAL_ONLY: '1' };
      configureDetectedIdes({
        homeDir: tmpDir,
        env,
      });

      const cursorJson = JSON.parse(
        fs.readFileSync(path.join(cursorDir, 'mcp.json'), 'utf8')
      );
      assert.equal(cursorJson.mcpServers.memoreal.type, 'http');
      assert.equal(cursorJson.mcpServers.memoreal.url, 'http://127.0.0.1:3000/v1/mcp');
      assert.equal(cursorJson.mcpServers.memoreal.headers, undefined);
    });

    it('merges into Cursor, Windsurf, VS Code, and Claude Desktop when directories exist', () => {
      // Create parent directories
      const cursorDir = path.join(tmpDir, '.cursor');
      const windsurfDir = path.join(tmpDir, '.codeium', 'windsurf');
      const vscodeDir = path.join(tmpDir, '.vscode');
      const claudeDesktopDir = path.join(tmpDir, '.config', 'Claude');

      fs.mkdirSync(cursorDir, { recursive: true });
      fs.mkdirSync(windsurfDir, { recursive: true });
      fs.mkdirSync(vscodeDir, { recursive: true });
      fs.mkdirSync(claudeDesktopDir, { recursive: true });

      const res = configureDetectedIdes({
        apiKey: 'mem_dev_all_ides',
        apiUrl: 'https://memoria.kolivri.com',
        homeDir: tmpDir,
      });

      const cursorJson = JSON.parse(
        fs.readFileSync(path.join(cursorDir, 'mcp.json'), 'utf8')
      );
      assert.equal(cursorJson.mcpServers.memoreal.type, 'http');
      assert.equal(
        cursorJson.mcpServers.memoreal.url,
        'https://memoria.kolivri.com/v1/mcp'
      );
      assert.equal(
        cursorJson.mcpServers.memoreal.headers.Authorization,
        'Bearer mem_dev_all_ides'
      );

      const windsurfJson = JSON.parse(
        fs.readFileSync(path.join(windsurfDir, 'mcp_config.json'), 'utf8')
      );
      assert.equal(windsurfJson.mcpServers.memoreal.type, 'http');

      const vscodeJson = JSON.parse(
        fs.readFileSync(path.join(vscodeDir, 'mcp.json'), 'utf8')
      );
      assert.equal(vscodeJson.mcpServers.memoreal.type, 'http');

      const desktopJson = JSON.parse(
        fs.readFileSync(
          path.join(claudeDesktopDir, 'claude_desktop_config.json'),
          'utf8'
        )
      );
      assert.equal(desktopJson.mcpServers.memoreal.type, 'http');
    });

    it('updates .claude.json ONLY when it already exists', () => {
      // Does not exist: should not be created
      configureDetectedIdes({
        apiKey: 'mem_dev_claude',
        homeDir: tmpDir,
        preferredTool: 'claude-code',
      });
      const claudeJsonPath = path.join(tmpDir, '.claude.json');
      assert.equal(fs.existsSync(claudeJsonPath), false);

      // Now create existing .claude.json
      fs.writeFileSync(claudeJsonPath, JSON.stringify({ mcpServers: {} }));
      configureDetectedIdes({
        apiKey: 'mem_dev_claude',
        homeDir: tmpDir,
      });
      assert.ok(fs.existsSync(claudeJsonPath));
      assert.ok(fs.existsSync(claudeJsonPath + '.bak'));
      const parsed = JSON.parse(fs.readFileSync(claudeJsonPath, 'utf8'));
      assert.equal(parsed.mcpServers.memoreal.type, 'http');
    });

    it('leaves malformed JSON completely untouched and reports skipped_malformed_json', () => {
      const cursorDir = path.join(tmpDir, '.cursor');
      fs.mkdirSync(cursorDir, { recursive: true });
      const cursorJsonPath = path.join(cursorDir, 'mcp.json');
      const malformedContent = '{ invalid json "missing close brace"';
      fs.writeFileSync(cursorJsonPath, malformedContent);

      const result = configureDetectedIdes({
        apiKey: 'mem_dev_malformed_test',
        homeDir: tmpDir,
      });

      // Verify file was NOT modified
      assert.equal(fs.readFileSync(cursorJsonPath, 'utf8'), malformedContent);
      // Verify .bak was NOT created
      assert.equal(fs.existsSync(cursorJsonPath + '.bak'), false);
      // Verify skipped status in report
      const entry = result.updated.find((u) => u.file === cursorJsonPath);
      assert.ok(entry);
      assert.equal(entry.status, 'skipped_malformed_json');
    });

    it('creates and idempotently updates Codex config.toml preserving existing sections and keys with .bak backup', () => {
      const codexDir = path.join(tmpDir, '.codex');
      fs.mkdirSync(codexDir, { recursive: true });
      const configTomlPath = path.join(codexDir, 'config.toml');

      const initialToml = [
        '# Global settings',
        'model = "o3-mini"',
        '',
        '[mcp_servers.other]',
        'url = "https://example.com/other/mcp"',
        '',
        '[mcp_servers.memoreal]',
        'url = "https://old.kolivri.com/v1/mcp"',
        'http_headers = { "Authorization" = "Bearer old_key" }',
        '',
        '[mcp_servers.memoreal.env]',
        'SOME_OLD_KEY = "1"',
        '',
        '[telemetry]',
        'enabled = true',
      ].join('\n') + '\n';

      fs.writeFileSync(configTomlPath, initialToml);

      const result = configureDetectedIdes({
        apiKey: 'mem_dev_codex_key',
        apiUrl: 'https://memoreal.kolivri.com',
        homeDir: tmpDir,
        preferredTool: 'codex',
      });

      assert.ok(fs.existsSync(configTomlPath));
      assert.ok(fs.existsSync(configTomlPath + '.bak'));
      assert.equal(fs.readFileSync(configTomlPath + '.bak', 'utf8'), initialToml);

      const updatedToml = fs.readFileSync(configTomlPath, 'utf8');
      assert.match(updatedToml, /model = "o3-mini"/);
      assert.match(updatedToml, /\[mcp_servers\.other\]/);
      assert.match(updatedToml, /url = "https:\/\/example\.com\/other\/mcp"/);
      assert.match(updatedToml, /\[telemetry\]/);
      assert.match(updatedToml, /enabled = true/);
      assert.match(updatedToml, /\[mcp_servers\.memoreal\]/);
      assert.match(updatedToml, /url = "https:\/\/memoreal\.kolivri\.com\/v1\/mcp"/);
      assert.match(updatedToml, /http_headers = \{ "Authorization" = "Bearer mem_dev_codex_key" \}/);
      assert.ok(!updatedToml.includes('SOME_OLD_KEY'));

      // Also updates codex mcp.json
      const mcpJsonPath = path.join(codexDir, 'mcp.json');
      assert.ok(fs.existsSync(mcpJsonPath));
      const mcpJson = JSON.parse(fs.readFileSync(mcpJsonPath, 'utf8'));
      assert.equal(mcpJson.mcpServers.memoreal.type, 'http');

      // Skips malformed/binary toml safely
      fs.writeFileSync(configTomlPath, 'binary\0data');
      const malformedResult = configureDetectedIdes({
        apiKey: 'mem_dev_key',
        homeDir: tmpDir,
        preferredTool: 'codex',
      });
      const skippedEntry = malformedResult.updated.find((u) => u.file === configTomlPath);
      assert.ok(skippedEntry);
      assert.equal(skippedEntry.status, 'skipped_malformed_toml');
    });

    it('configures simulated Windows harnesses with cmd /c npx stdio and dual VS Code servers/mcpServers', () => {
      const winHome = path.join(tmpDir, 'win-user');
      const winAppData = path.join(winHome, 'AppData', 'Roaming');
      const winLocalAppData = path.join(winHome, 'AppData', 'Local');
      const winVscodeUser = path.join(winAppData, 'Code', 'User');
      const winStorage = path.join(winVscodeUser, 'globalStorage');

      // Create extension directories for Cline, Roo, Kilo, Zed, Continue, Trae
      const clineDir = path.join(winStorage, 'saoudrizwan.claude-dev');
      const rooDir = path.join(winStorage, 'rooveterinaryinc.roo-cline');
      const kiloDir = path.join(winStorage, 'kilocode.kilo-code');
      const zedDir = path.join(winAppData, 'Zed');
      const continueDir = path.join(winHome, '.continue');
      const traeDir = path.join(winAppData, 'Trae', 'User');

      fs.mkdirSync(clineDir, { recursive: true });
      fs.mkdirSync(rooDir, { recursive: true });
      fs.mkdirSync(kiloDir, { recursive: true });
      fs.mkdirSync(zedDir, { recursive: true });
      fs.mkdirSync(continueDir, { recursive: true });
      fs.mkdirSync(winVscodeUser, { recursive: true });
      fs.mkdirSync(traeDir, { recursive: true });

      const env = {
        USERPROFILE: winHome,
        APPDATA: winAppData,
        LOCALAPPDATA: winLocalAppData,
      };

      const result = configureDetectedIdes({
        apiKey: 'mem_dev_win_key',
        apiUrl: 'https://memoreal.kolivri.com',
        homeDir: winHome,
        env,
        platform: 'win32',
      });

      // 1. VS Code: writes both servers.memoreal AND mcpServers.memoreal
      const vscodeMcpPath = path.join(winVscodeUser, 'mcp.json');
      assert.ok(fs.existsSync(vscodeMcpPath));
      const vscodeJson = JSON.parse(fs.readFileSync(vscodeMcpPath, 'utf8'));
      assert.equal(vscodeJson.servers.memoreal.type, 'http');
      assert.equal(vscodeJson.servers.memoreal.url, 'https://memoreal.kolivri.com/v1/mcp');
      assert.equal(vscodeJson.mcpServers.memoreal.type, 'http');
      assert.equal(vscodeJson.mcpServers.memoreal.url, 'https://memoreal.kolivri.com/v1/mcp');

      // 2. Cline: stdio cmd /c npx
      const clinePath = path.join(clineDir, 'settings', 'cline_mcp_settings.json');
      assert.ok(fs.existsSync(clinePath));
      const clineJson = JSON.parse(fs.readFileSync(clinePath, 'utf8'));
      assert.equal(clineJson.mcpServers.memoreal.command, 'cmd');
      assert.deepEqual(clineJson.mcpServers.memoreal.args, ['/c', 'npx', '-y', '@kolivri/memoreal-mcp']);
      assert.equal(clineJson.mcpServers.memoreal.env.MEMOREAL_API_KEY, 'mem_dev_win_key');
      assert.equal(clineJson.mcpServers.memoreal.env.MEMOREAL_API_URL, 'https://memoreal.kolivri.com');

      // 3. Roo Code: stdio cmd /c npx
      const rooPath = path.join(rooDir, 'settings', 'mcp_settings.json');
      assert.ok(fs.existsSync(rooPath));
      const rooJson = JSON.parse(fs.readFileSync(rooPath, 'utf8'));
      assert.equal(rooJson.mcpServers.memoreal.command, 'cmd');
      assert.deepEqual(rooJson.mcpServers.memoreal.args, ['/c', 'npx', '-y', '@kolivri/memoreal-mcp']);

      // 4. Kilo Code: stdio cmd /c npx
      const kiloPath = path.join(kiloDir, 'settings', 'mcp_settings.json');
      assert.ok(fs.existsSync(kiloPath));
      const kiloJson = JSON.parse(fs.readFileSync(kiloPath, 'utf8'));
      assert.equal(kiloJson.mcpServers.memoreal.command, 'cmd');

      // 5. Zed: context_servers.memoreal cmd /c npx
      const zedPath = path.join(zedDir, 'settings.json');
      assert.ok(fs.existsSync(zedPath));
      const zedJson = JSON.parse(fs.readFileSync(zedPath, 'utf8'));
      assert.equal(zedJson.context_servers.memoreal.command.path, 'cmd');
      assert.deepEqual(zedJson.context_servers.memoreal.command.args, ['/c', 'npx', '-y', '@kolivri/memoreal-mcp']);

      // 6. Continue: continue/mcpServers/memoreal.json
      const continuePath = path.join(continueDir, 'mcpServers', 'memoreal.json');
      assert.ok(fs.existsSync(continuePath));
      const continueJson = JSON.parse(fs.readFileSync(continuePath, 'utf8'));
      assert.equal(continueJson.mcpServers.memoreal.command, 'cmd');

      // 7. Trae: Trae/User/mcp.json HTTP
      const traePath = path.join(traeDir, 'mcp.json');
      assert.ok(fs.existsSync(traePath));
      const traeJson = JSON.parse(fs.readFileSync(traePath, 'utf8'));
      assert.equal(traeJson.mcpServers.memoreal.type, 'http');
    });

    it('configures simulated Linux harnesses with XDG_CONFIG_HOME, Goose config.yaml, Amp, Kiro, Amazon Q, and Gemini CLI', () => {
      const linuxHome = path.join(tmpDir, 'linux-user');
      const customXdg = path.join(linuxHome, '.custom-xdg');

      // Create directories for Goose, Amp, Kiro, Amazon Q, Gemini CLI, Zed
      const gooseDir = path.join(customXdg, 'goose');
      const ampDir = path.join(customXdg, 'amp');
      const kiroDir = path.join(linuxHome, '.kiro');
      const qDir = path.join(linuxHome, '.aws', 'amazonq');
      const geminiDir = path.join(linuxHome, '.gemini');
      const zedDir = path.join(customXdg, 'zed');

      fs.mkdirSync(gooseDir, { recursive: true });
      fs.mkdirSync(ampDir, { recursive: true });
      fs.mkdirSync(kiroDir, { recursive: true });
      fs.mkdirSync(qDir, { recursive: true });
      fs.mkdirSync(geminiDir, { recursive: true });
      fs.mkdirSync(zedDir, { recursive: true });

      // Pre-seed Goose config.yaml with existing settings
      const gooseConfigPath = path.join(gooseDir, 'config.yaml');
      fs.writeFileSync(
        gooseConfigPath,
        'GOOSE_PROVIDER: openai\nextensions:\n  developer:\n    cmd: goose-dev\n    args: []\n'
      );

      const env = {
        HOME: linuxHome,
        XDG_CONFIG_HOME: customXdg,
      };

      const result = configureDetectedIdes({
        apiKey: 'mem_dev_linux_key',
        apiUrl: 'https://memoreal.kolivri.com',
        homeDir: linuxHome,
        env,
        platform: 'linux',
      });

      // 1. Goose config.yaml idempotent upsert preserving existing developer extension
      assert.ok(fs.existsSync(gooseConfigPath));
      assert.ok(fs.existsSync(gooseConfigPath + '.bak'));
      const gooseYaml = fs.readFileSync(gooseConfigPath, 'utf8');
      assert.match(gooseYaml, /GOOSE_PROVIDER: openai/);
      assert.match(gooseYaml, /developer:/);
      assert.match(gooseYaml, /memoreal:/);
      assert.match(gooseYaml, /cmd: npx/);
      assert.match(gooseYaml, /MEMOREAL_API_URL: https:\/\/memoreal\.kolivri\.com/);
      assert.match(gooseYaml, /MEMOREAL_API_KEY: mem_dev_linux_key/);

      // 2. Amp settings.json: amp.mcpServers.memoreal
      const ampConfigPath = path.join(ampDir, 'settings.json');
      assert.ok(fs.existsSync(ampConfigPath));
      const ampJson = JSON.parse(fs.readFileSync(ampConfigPath, 'utf8'));
      assert.equal(ampJson['amp.mcpServers'].memoreal.url, 'https://memoreal.kolivri.com/v1/mcp');
      assert.equal(
        ampJson['amp.mcpServers'].memoreal.headers.Authorization,
        'Bearer mem_dev_linux_key'
      );

      // 3. Kiro mcp.json
      const kiroConfigPath = path.join(kiroDir, 'settings', 'mcp.json');
      assert.ok(fs.existsSync(kiroConfigPath));
      const kiroJson = JSON.parse(fs.readFileSync(kiroConfigPath, 'utf8'));
      assert.equal(kiroJson.mcpServers.memoreal.type, 'http');

      // 4. Amazon Q mcp.json
      const qConfigPath = path.join(qDir, 'mcp.json');
      assert.ok(fs.existsSync(qConfigPath));
      const qJson = JSON.parse(fs.readFileSync(qConfigPath, 'utf8'));
      assert.equal(qJson.mcpServers.memoreal.type, 'http');

      // 5. Gemini CLI settings.json
      const geminiConfigPath = path.join(geminiDir, 'settings.json');
      assert.ok(fs.existsSync(geminiConfigPath));
      const geminiJson = JSON.parse(fs.readFileSync(geminiConfigPath, 'utf8'));
      assert.equal(geminiJson.mcpServers.memoreal.type, 'http');

      // 6. Zed settings.json on Linux uses POSIX npx
      const zedConfigPath = path.join(zedDir, 'settings.json');
      assert.ok(fs.existsSync(zedConfigPath));
      const zedJson = JSON.parse(fs.readFileSync(zedConfigPath, 'utf8'));
      assert.equal(zedJson.context_servers.memoreal.command.path, 'npx');
      assert.deepEqual(zedJson.context_servers.memoreal.command.args, ['-y', '@kolivri/memoreal-mcp']);
    });
  });

  describe('provisionMemorealAgentAssets', () => {
    it('installs 0o755 memoreal-ns (stripping .worktrees/) and creates .bak on overwrite', () => {
      const res1 = provisionMemorealAgentAssets({ homeDir: tmpDir });
      const memorealNs = path.join(tmpDir, '.memoreal', 'bin', 'memoreal-ns');

      assert.ok(fs.existsSync(memorealNs));
      if (process.platform !== 'win32') {
        const mode = fs.statSync(memorealNs).mode & 0o777;
        assert.equal(mode, 0o755);

        // Verify it strips .worktrees/ path segments
        const output = execFileSync(memorealNs, ['/Users/alice/projects/app/.worktrees/feat-x/sub'], {
          encoding: 'utf8',
        }).trim();
        assert.equal(output, '-Users-alice-projects-app');
      }

      // Overwrite test: verify .bak is created
      fs.writeFileSync(memorealNs, '#!/bin/sh\n# custom pre-existing\n');
      const res2 = provisionMemorealAgentAssets({ homeDir: tmpDir });
      const memorealNsBak = memorealNs + '.bak';
      assert.ok(fs.existsSync(memorealNsBak));
      assert.match(fs.readFileSync(memorealNsBak, 'utf8'), /custom pre-existing/);
      assert.match(fs.readFileSync(memorealNs, 'utf8'), /\.worktrees/);
    });

    it('provisions OpenCode assets when .config/opencode exists or preferredTool is opencode with .bak backups', () => {
      const opencodeDir = path.join(tmpDir, '.config', 'opencode');
      fs.mkdirSync(opencodeDir, { recursive: true });

      const res = provisionMemorealAgentAssets({ homeDir: tmpDir });
      const pluginPath = path.join(opencodeDir, 'plugins', 'memoreal-hooks.js');
      const skillPath = path.join(opencodeDir, 'skills', 'memoreal-connect', 'SKILL.md');
      const agentsMdPath = path.join(opencodeDir, 'AGENTS.md');

      assert.ok(fs.existsSync(pluginPath));
      assert.ok(fs.existsSync(skillPath));
      assert.ok(fs.existsSync(agentsMdPath));
      assert.match(fs.readFileSync(agentsMdPath, 'utf8'), /<!-- memoreal:start -->/);
      assert.match(fs.readFileSync(agentsMdPath, 'utf8'), /<!-- memoreal:end -->/);

      // Overwrite test: create backups
      fs.writeFileSync(pluginPath, '// old plugin');
      fs.writeFileSync(skillPath, '# Old Skill');
      fs.writeFileSync(agentsMdPath, '# Old Agent Instructions');

      provisionMemorealAgentAssets({ homeDir: tmpDir, preferredTool: 'opencode' });

      assert.ok(fs.existsSync(pluginPath + '.bak'));
      assert.equal(fs.readFileSync(pluginPath + '.bak', 'utf8'), '// old plugin');
      assert.ok(fs.existsSync(skillPath + '.bak'));
      assert.equal(fs.readFileSync(skillPath + '.bak', 'utf8'), '# Old Skill');
      assert.ok(fs.existsSync(agentsMdPath + '.bak'));
      assert.equal(fs.readFileSync(agentsMdPath + '.bak', 'utf8'), '# Old Agent Instructions');
      assert.match(fs.readFileSync(agentsMdPath, 'utf8'), /<!-- memoreal:start -->/);
    });

    it('provisions Claude Code assets and deduplicates Claude hooks on repeat runs with settings.json.bak', () => {
      const claudeDir = path.join(tmpDir, '.claude');
      fs.mkdirSync(claudeDir, { recursive: true });

      const res1 = provisionMemorealAgentAssets({ homeDir: tmpDir });
      const settingsPath = path.join(claudeDir, 'settings.json');
      const skillPath = path.join(claudeDir, 'skills', 'memoreal-connect', 'SKILL.md');
      const claudeMdPath = path.join(claudeDir, 'CLAUDE.md');

      assert.ok(fs.existsSync(settingsPath));
      assert.ok(fs.existsSync(skillPath));
      assert.ok(fs.existsSync(claudeMdPath));
      assert.match(fs.readFileSync(claudeMdPath, 'utf8'), /<!-- memoreal:start -->/);

      const parsed1 = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      assert.ok(parsed1.hooks.SessionStart);
      assert.ok(parsed1.hooks.PreCompact);
      assert.ok(parsed1.hooks.PostCompact);
      assert.ok(parsed1.hooks.UserPromptSubmit);
      assert.ok(parsed1.hooks.PostToolUse);
      assert.ok(parsed1.hooks.TaskCompleted);
      assert.ok(parsed1.hooks.Stop);

      const sessionStartCount1 = parsed1.hooks.SessionStart.length;
      const postToolUseCount1 = parsed1.hooks.PostToolUse.length;
      assert.equal(sessionStartCount1, 1);
      assert.equal(postToolUseCount1, 4);

      // Verify cross-platform pure-Node hook command format with quoted marker
      assert.match(
        parsed1.hooks.SessionStart[0].hooks[0].command,
        /node ".*[\/\\]\.memoreal[\/\\]bin[\/\\]memoreal-hook\.mjs" SessionStart all "\[memoreal-session-start\]"/
      );
      assert.match(
        parsed1.hooks.PostToolUse[0].hooks[0].command,
        /node ".*[\/\\]\.memoreal[\/\\]bin[\/\\]memoreal-hook\.mjs" PostToolUse TaskCreate "\[memoreal-encode-task\]"/
      );

      // Add a custom user hook to verify it is preserved alongside Memoreal hooks
      parsed1.hooks.SessionStart.push({
        matcher: '',
        hooks: [{ type: 'command', command: 'echo "custom user hook"' }],
      });
      fs.writeFileSync(settingsPath, JSON.stringify(parsed1, null, 2) + '\n');

      // Second run: repeat run must deduplicate and not re-add Memoreal hooks
      const res2 = provisionMemorealAgentAssets({ homeDir: tmpDir, preferredTool: 'claude-code' });
      assert.ok(fs.existsSync(settingsPath + '.bak'));
      assert.ok(fs.existsSync(claudeMdPath + '.bak'));

      const parsed2 = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      // Exactly 2 SessionStart groups: 1 memoreal and 1 custom user hook
      assert.equal(parsed2.hooks.SessionStart.length, 2);
      assert.ok(
        parsed2.hooks.SessionStart.some((g) =>
          g.hooks.some((h) => h.command === 'echo "custom user hook"')
        )
      );
      // PostToolUse must still have exactly 4 groups
      assert.equal(parsed2.hooks.PostToolUse.length, 4);
    });

    it('skips malformed settings.json without modifying it or crashing', () => {
      const claudeDir = path.join(tmpDir, '.claude');
      fs.mkdirSync(claudeDir, { recursive: true });
      const settingsPath = path.join(claudeDir, 'settings.json');
      const malformedJson = '{ invalid: json "unclosed';
      fs.writeFileSync(settingsPath, malformedJson);

      const res = provisionMemorealAgentAssets({ homeDir: tmpDir, preferredTool: 'claude-code' });

      // File must be untouched and no .bak created
      assert.equal(fs.readFileSync(settingsPath, 'utf8'), malformedJson);
      assert.equal(fs.existsSync(settingsPath + '.bak'), false);

      // Reported as skipped_malformed_json
      const skippedEntry = res.skipped.find((s) => s.file === settingsPath);
      assert.ok(skippedEntry);
      assert.equal(skippedEntry.status, 'skipped_malformed_json');

      // CLAUDE.md and skills must still be provisioned
      assert.ok(fs.existsSync(path.join(claudeDir, 'CLAUDE.md')));
      assert.ok(fs.existsSync(path.join(claudeDir, 'skills', 'memoreal-connect', 'SKILL.md')));
    });

    it('provisions Cursor rules in user home and projectDir with .bak backups', () => {
      const userCursorDir = path.join(tmpDir, '.cursor');
      fs.mkdirSync(userCursorDir, { recursive: true });

      const projectDir = path.join(tmpDir, 'sample-project');
      const projectCursorDir = path.join(projectDir, '.cursor');
      fs.mkdirSync(projectCursorDir, { recursive: true });

      provisionMemorealAgentAssets({ homeDir: tmpDir, projectDir });

      const userRulePath = path.join(userCursorDir, 'rules', 'memoreal.mdc');
      const projectRulePath = path.join(projectCursorDir, 'rules', 'memoreal.mdc');

      assert.ok(fs.existsSync(userRulePath));
      assert.ok(fs.existsSync(projectRulePath));
      assert.match(fs.readFileSync(userRulePath, 'utf8'), /memoreal-workflow/);
      assert.match(fs.readFileSync(projectRulePath, 'utf8'), /memoreal-workflow/);

      // Overwrite test
      fs.writeFileSync(userRulePath, '--- old user rule ---');
      fs.writeFileSync(projectRulePath, '--- old project rule ---');

      provisionMemorealAgentAssets({ homeDir: tmpDir, projectDir, preferredTool: 'cursor' });

      assert.ok(fs.existsSync(userRulePath + '.bak'));
      assert.equal(fs.readFileSync(userRulePath + '.bak', 'utf8'), '--- old user rule ---');
      assert.ok(fs.existsSync(projectRulePath + '.bak'));
      assert.equal(fs.readFileSync(projectRulePath + '.bak', 'utf8'), '--- old project rule ---');
      assert.match(fs.readFileSync(userRulePath, 'utf8'), /memoreal-workflow/);

      // When projectDir does not have .cursor, it should not create rules in projectDir
      const cleanProjectDir = path.join(tmpDir, 'clean-project');
      fs.mkdirSync(cleanProjectDir, { recursive: true });
      provisionMemorealAgentAssets({ homeDir: tmpDir, projectDir: cleanProjectDir });
      assert.equal(fs.existsSync(path.join(cleanProjectDir, '.cursor')), false);
    });

    it('provisions Codex AGENTS.md and .codex/skills with .bak backup', () => {
      const codexDir = path.join(tmpDir, '.codex');
      fs.mkdirSync(codexDir, { recursive: true });

      provisionMemorealAgentAssets({ homeDir: tmpDir });
      const agentsMdPath = path.join(codexDir, 'AGENTS.md');
      const codexSkillPath = path.join(codexDir, 'skills', 'memoreal-connect', 'SKILL.md');

      assert.ok(fs.existsSync(agentsMdPath));
      assert.ok(fs.existsSync(codexSkillPath));
      assert.match(fs.readFileSync(agentsMdPath, 'utf8'), /<!-- memoreal:start -->/);

      // Overwrite test
      fs.writeFileSync(agentsMdPath, '# Previous Codex Instructions');
      provisionMemorealAgentAssets({ homeDir: tmpDir, preferredTool: 'codex' });

      assert.ok(fs.existsSync(agentsMdPath + '.bak'));
      assert.equal(fs.readFileSync(agentsMdPath + '.bak', 'utf8'), '# Previous Codex Instructions');
      assert.match(fs.readFileSync(agentsMdPath, 'utf8'), /<!-- memoreal:start -->/);
    });

    it('provisions Windsurf, Gemini CLI, Amp, Kiro, Aider, and project copilot/cline/roo rules when parent markers exist', () => {
      const windsurfDir = path.join(tmpDir, '.codeium', 'windsurf');
      const geminiDir = path.join(tmpDir, '.gemini');
      const ampDir = path.join(tmpDir, '.config', 'amp');
      const kiroDir = path.join(tmpDir, '.kiro');
      const aiderConf = path.join(tmpDir, '.aider.conf.yml');

      fs.mkdirSync(windsurfDir, { recursive: true });
      fs.mkdirSync(geminiDir, { recursive: true });
      fs.mkdirSync(ampDir, { recursive: true });
      fs.mkdirSync(kiroDir, { recursive: true });
      fs.writeFileSync(aiderConf, '# Aider conf');

      // Create project directory with parent markers (.github, .clinerules, .roorules)
      const projectDir = path.join(tmpDir, 'mock-project');
      const githubDir = path.join(projectDir, '.github');
      const clineRulesPath = path.join(projectDir, '.clinerules');
      const rooRulesPath = path.join(projectDir, '.roorules');
      fs.mkdirSync(githubDir, { recursive: true });
      fs.writeFileSync(clineRulesPath, '# Existing cline rules');
      fs.writeFileSync(rooRulesPath, '# Existing roo rules');

      const result = provisionMemorealAgentAssets({
        homeDir: tmpDir,
        projectDir,
        preferredTool: 'vscode',
      });

      // 1. Windsurf memories/global_rules.md
      const windsurfRules = path.join(windsurfDir, 'memories', 'global_rules.md');
      assert.ok(fs.existsSync(windsurfRules));
      assert.match(fs.readFileSync(windsurfRules, 'utf8'), /<!-- memoreal:start -->/);

      // 2. Gemini CLI .gemini/GEMINI.md
      const geminiMd = path.join(geminiDir, 'GEMINI.md');
      assert.ok(fs.existsSync(geminiMd));
      assert.match(fs.readFileSync(geminiMd, 'utf8'), /<!-- memoreal:start -->/);

      // 3. Amp amp/AGENTS.md
      const ampAgentsMd = path.join(ampDir, 'AGENTS.md');
      assert.ok(fs.existsSync(ampAgentsMd));
      assert.match(fs.readFileSync(ampAgentsMd, 'utf8'), /<!-- memoreal:start -->/);

      // 4. Kiro steering/memoreal.md
      const kiroSteering = path.join(kiroDir, 'steering', 'memoreal.md');
      assert.ok(fs.existsSync(kiroSteering));
      assert.match(fs.readFileSync(kiroSteering, 'utf8'), /<!-- memoreal:start -->/);

      // 5. Aider .memoreal/CONVENTIONS.md
      const aiderConventions = path.join(tmpDir, '.memoreal', 'CONVENTIONS.md');
      assert.ok(fs.existsSync(aiderConventions));
      assert.match(fs.readFileSync(aiderConventions, 'utf8'), /<!-- memoreal:start -->/);

      // 6. Project copilot-instructions.md (because .github exists and preferredTool is vscode)
      const copilotMd = path.join(githubDir, 'copilot-instructions.md');
      assert.ok(fs.existsSync(copilotMd));
      assert.match(fs.readFileSync(copilotMd, 'utf8'), /<!-- memoreal:start -->/);

      // 7. Project .clinerules and .roorules with .bak
      assert.ok(fs.existsSync(clineRulesPath + '.bak'));
      assert.match(fs.readFileSync(clineRulesPath, 'utf8'), /<!-- memoreal:start -->/);
      assert.ok(fs.existsSync(rooRulesPath + '.bak'));
      assert.match(fs.readFileSync(rooRulesPath, 'utf8'), /<!-- memoreal:start -->/);
    });

    it('provisions Claude Code assets in custom CLAUDE_CONFIG_DIR when specified', () => {
      const customClaudeDir = path.join(tmpDir, 'custom-claude-config');
      fs.mkdirSync(customClaudeDir, { recursive: true });

      const env = { CLAUDE_CONFIG_DIR: customClaudeDir };
      provisionMemorealAgentAssets({ homeDir: tmpDir, env });

      assert.ok(fs.existsSync(path.join(customClaudeDir, 'settings.json')));
      assert.ok(fs.existsSync(path.join(customClaudeDir, 'skills', 'memoreal-connect', 'SKILL.md')));
      assert.ok(fs.existsSync(path.join(customClaudeDir, 'CLAUDE.md')));
      assert.equal(fs.existsSync(path.join(tmpDir, '.claude')), false);
    });

    it('updates lowercase claude.md and agents.md in-place without creating duplicate uppercase files', () => {
      const claudeDir = path.join(tmpDir, '.claude');
      const codexDir = path.join(tmpDir, '.codex');
      fs.mkdirSync(claudeDir, { recursive: true });
      fs.mkdirSync(codexDir, { recursive: true });

      const lowerClaudePath = path.join(claudeDir, 'claude.md');
      const lowerAgentsPath = path.join(codexDir, 'agents.md');
      fs.writeFileSync(lowerClaudePath, '# Existing lowercase claude instructions\n');
      fs.writeFileSync(lowerAgentsPath, '# Existing lowercase agents instructions\n');

      provisionMemorealAgentAssets({ homeDir: tmpDir });

      // In-place update of lowercase files
      assert.ok(fs.existsSync(lowerClaudePath + '.bak'));
      assert.match(fs.readFileSync(lowerClaudePath, 'utf8'), /<!-- memoreal:start -->/);
      assert.ok(fs.existsSync(lowerAgentsPath + '.bak'));
      assert.match(fs.readFileSync(lowerAgentsPath, 'utf8'), /<!-- memoreal:start -->/);

      // On case-sensitive filesystems, verify no duplicate uppercase file was created
      const claudeEntries = fs.readdirSync(claudeDir);
      const mdClaudeFiles = claudeEntries.filter((f) => f.toLowerCase() === 'claude.md');
      assert.equal(mdClaudeFiles.length, 1, 'Must only have 1 claude.md file');
      assert.equal(mdClaudeFiles[0], 'claude.md');

      const codexEntries = fs.readdirSync(codexDir);
      const mdAgentsFiles = codexEntries.filter((f) => f.toLowerCase() === 'agents.md');
      assert.equal(mdAgentsFiles.length, 1, 'Must only have 1 agents.md file');
      assert.equal(mdAgentsFiles[0], 'agents.md');
    });

    it('preserves Windows CRLF (\\r\\n) line endings when upserting markdown', () => {
      const codexDir = path.join(tmpDir, '.codex');
      fs.mkdirSync(codexDir, { recursive: true });
      const crlfAgentsPath = path.join(codexDir, 'AGENTS.md');

      // Pre-seed file with CRLF line endings
      const initialCrlfContent = '# Windows Agents\r\n\r\nSome instructions\r\n';
      fs.writeFileSync(crlfAgentsPath, initialCrlfContent);

      provisionMemorealAgentAssets({ homeDir: tmpDir });

      const updated = fs.readFileSync(crlfAgentsPath, 'utf8');
      assert.ok(updated.includes('\r\n'), 'Must contain CRLF line endings');
      // Verify no bare \n (every \n must be preceded by \r)
      const bareLfMatch = updated.match(/[^\r]\n/);
      assert.equal(bareLfMatch, null, 'Must not contain any bare LF line endings');
      assert.match(updated, /<!-- memoreal:start -->/);
    });

    it('upserts existing project-level CLAUDE.md, .claude/CLAUDE.md, and AGENTS.md with .bak backup without dirtying clean projects', () => {
      const projectDir = path.join(tmpDir, 'existing-project');
      fs.mkdirSync(projectDir, { recursive: true });
      fs.mkdirSync(path.join(projectDir, '.claude'), { recursive: true });

      const rootClaude = path.join(projectDir, 'CLAUDE.md');
      const dotClaude = path.join(projectDir, '.claude', 'CLAUDE.md');
      const rootAgents = path.join(projectDir, 'AGENTS.md');

      fs.writeFileSync(rootClaude, '# Root Claude instructions\n');
      fs.writeFileSync(dotClaude, '# Dot Claude instructions\n');
      fs.writeFileSync(rootAgents, '# Root Agents instructions\n');

      provisionMemorealAgentAssets({ homeDir: tmpDir, projectDir });

      assert.ok(fs.existsSync(rootClaude + '.bak'));
      assert.match(fs.readFileSync(rootClaude, 'utf8'), /<!-- memoreal:start -->/);

      assert.ok(fs.existsSync(dotClaude + '.bak'));
      assert.match(fs.readFileSync(dotClaude, 'utf8'), /<!-- memoreal:start -->/);

      assert.ok(fs.existsSync(rootAgents + '.bak'));
      assert.match(fs.readFileSync(rootAgents, 'utf8'), /<!-- memoreal:start -->/);

      // Clean project with none of those files: should NOT create them
      const cleanProjectDir = path.join(tmpDir, 'empty-clean-project');
      fs.mkdirSync(cleanProjectDir, { recursive: true });

      provisionMemorealAgentAssets({ homeDir: tmpDir, projectDir: cleanProjectDir });
      assert.equal(fs.existsSync(path.join(cleanProjectDir, 'CLAUDE.md')), false);
      assert.equal(fs.existsSync(path.join(cleanProjectDir, 'AGENTS.md')), false);
      assert.equal(fs.existsSync(path.join(cleanProjectDir, '.claude')), false);
    });

    it('preserves [[skills.config]] and [model] # comments when updating [mcp_servers."memoreal"] in Codex config.toml', () => {
      const codexDir = path.join(tmpDir, '.codex');
      fs.mkdirSync(codexDir, { recursive: true });
      const configTomlPath = path.join(codexDir, 'config.toml');

      const initialToml = [
        '[mcp_servers."memoreal"]',
        'url = "https://old.url"',
        '',
        '[[skills.config]]',
        'path = "/foo"',
        '',
        '[model] # default',
        'name = "gpt-4"',
      ].join('\n') + '\n';

      fs.writeFileSync(configTomlPath, initialToml);

      configureDetectedIdes({
        homeDir: tmpDir,
        preferredTool: 'codex',
        apiKey: 'mem_dev_codex_regression',
        apiUrl: 'https://memoreal.kolivri.com',
      });

      const updated = fs.readFileSync(configTomlPath, 'utf8');
      assert.match(updated, /\[\[skills\.config\]\]\r?\npath = "\/foo"/);
      assert.match(updated, /\[model\] # default\r?\nname = "gpt-4"/);
      assert.match(updated, /\[mcp_servers\.memoreal\]/);
      assert.match(updated, /url = "https:\/\/memoreal\.kolivri\.com\/v1\/mcp"/);

      // Verify mcp_servers.memoreal appears only once
      const matches = updated.match(/\[mcp_servers\.memoreal\]/g);
      assert.equal(matches.length, 1);
    });

    it('upserts Goose config.yaml initialized with extensions: {} # empty without duplicate extensions: key', () => {
      const gooseDir = path.join(tmpDir, '.config', 'goose');
      fs.mkdirSync(gooseDir, { recursive: true });
      const gooseConfigPath = path.join(gooseDir, 'config.yaml');

      fs.writeFileSync(gooseConfigPath, 'extensions: {} # empty\n');

      configureDetectedIdes({
        homeDir: tmpDir,
        preferredTool: 'goose',
        apiKey: 'mem_dev_goose_key',
        apiUrl: 'https://memoreal.kolivri.com',
      });

      const updated = fs.readFileSync(gooseConfigPath, 'utf8');
      const extMatches = updated.match(/^extensions:/gm);
      assert.equal(extMatches.length, 1, 'Must only have 1 extensions: top-level key');
      assert.match(updated, /name: memoreal/);
      assert.match(updated, /type: stdio/);
      assert.match(updated, /enabled: true/);
      assert.match(updated, /MEMOREAL_API_KEY: mem_dev_goose_key/);
    });

    it('upgrades legacy [memoria-*] hook in-place with quoted marker and handles home paths with spaces', () => {
      const spaceHome = path.join(tmpDir, 'Jane Doe');
      const claudeDir = path.join(spaceHome, '.claude');
      fs.mkdirSync(claudeDir, { recursive: true });

      const settingsPath = path.join(claudeDir, 'settings.json');
      fs.writeFileSync(
        settingsPath,
        JSON.stringify({
          hooks: {
            SessionStart: [
              {
                matcher: '',
                hooks: [{ type: 'command', command: 'node "/old/path" SessionStart all [memoria-session-start]' }],
              },
            ],
          },
        })
      );

      provisionMemorealAgentAssets({ homeDir: spaceHome });

      const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      assert.equal(parsed.hooks.SessionStart.length, 1, 'Must upgrade in-place without duplicate hook group');
      const hookCmd = parsed.hooks.SessionStart[0].hooks[0].command;

      // Verify quoted marker and space in path
      assert.ok(hookCmd.includes('Jane Doe'));
      assert.ok(hookCmd.includes('"[memoreal-session-start]"'));

      // Verify executable via shell without syntax errors
      const shResult = execFileSync('sh', ['-c', `printf "%s" '${hookCmd}'`], { encoding: 'utf8' });
      assert.equal(shResult, hookCmd);

      if (fs.existsSync('/bin/zsh')) {
        const zshResult = execFileSync('/bin/zsh', ['-c', `printf "%s" '${hookCmd}'`], { encoding: 'utf8' });
        assert.equal(zshResult, hookCmd);
      }
    });

    it('preserves user custom properties in Cline settings and safely unlinks symlinked .bak', () => {
      const osPaths = resolveOsPaths({ homeDir: tmpDir });
      const vscodeStorage = osPaths.vscodeGlobalStorage;
      const clineDir = path.join(vscodeStorage, 'saoudrizwan.claude-dev', 'settings');
      fs.mkdirSync(clineDir, { recursive: true });

      const clinePath = path.join(clineDir, 'cline_mcp_settings.json');
      fs.writeFileSync(
        clinePath,
        JSON.stringify({
          mcpServers: {
            memoreal: {
              alwaysAllow: ['recall_memories'],
              disabled: false,
            },
          },
        })
      );

      // Create a victim file and point cline_mcp_settings.json.bak to it via symlink
      const victimFile = path.join(tmpDir, 'victim.txt');
      fs.writeFileSync(victimFile, 'DO_NOT_OVERWRITE');
      const bakSymlink = clinePath + '.bak';
      fs.symlinkSync(victimFile, bakSymlink);

      configureDetectedIdes({
        homeDir: tmpDir,
        preferredTool: 'cline',
        apiKey: 'mem_dev_cline_key',
        apiUrl: 'https://memoreal.kolivri.com',
      });

      const parsed = JSON.parse(fs.readFileSync(clinePath, 'utf8'));
      // Custom user properties preserved
      assert.deepEqual(parsed.mcpServers.memoreal.alwaysAllow, ['recall_memories']);
      assert.equal(parsed.mcpServers.memoreal.disabled, false);
      assert.equal(parsed.mcpServers.memoreal.env.MEMOREAL_API_KEY, 'mem_dev_cline_key');

      // Symlink was safely unlinked, victim file preserved
      assert.equal(fs.readFileSync(victimFile, 'utf8'), 'DO_NOT_OVERWRITE');
      assert.equal(fs.lstatSync(bakSymlink).isSymbolicLink(), false);
    });

    it('safely unlinks symlinked CLAUDE.md.bak without overwriting symlink target in provisionMemorealAgentAssets', () => {
      const claudeDir = path.join(tmpDir, '.claude');
      fs.mkdirSync(claudeDir, { recursive: true });

      const claudeMdPath = path.join(claudeDir, 'CLAUDE.md');
      fs.writeFileSync(claudeMdPath, '# Existing instructions\n');

      const victimFile = path.join(tmpDir, 'sensitive-victim.txt');
      fs.writeFileSync(victimFile, 'SENSITIVE_DATA_DO_NOT_CORRUPT');

      const bakSymlink = claudeMdPath + '.bak';
      fs.symlinkSync(victimFile, bakSymlink);

      provisionMemorealAgentAssets({ homeDir: tmpDir });

      // Victim file is not overwritten
      assert.equal(fs.readFileSync(victimFile, 'utf8'), 'SENSITIVE_DATA_DO_NOT_CORRUPT');

      // The .bak file is now a real file, not a symlink
      assert.equal(fs.lstatSync(bakSymlink).isSymbolicLink(), false);
      assert.match(fs.readFileSync(bakSymlink, 'utf8'), /# Existing instructions/);
    });

    it('never crashes when optional dirs are absent', () => {
      // Empty homeDir with no IDE directories
      const isolatedHome = path.join(tmpDir, 'empty-home');
      fs.mkdirSync(isolatedHome, { recursive: true });

      const result = provisionMemorealAgentAssets({ homeDir: isolatedHome });

      assert.ok(result);
      assert.ok(Array.isArray(result.provisioned));
      assert.ok(Array.isArray(result.updated));
      assert.ok(Array.isArray(result.skipped));

      // Only .memoreal/bin/memoreal-ns was installed
      assert.ok(fs.existsSync(path.join(isolatedHome, '.memoreal', 'bin', 'memoreal-ns')));

      // None of the optional IDE dirs were created
      assert.equal(fs.existsSync(path.join(isolatedHome, '.config', 'opencode')), false);
      assert.equal(fs.existsSync(path.join(isolatedHome, '.claude')), false);
      assert.equal(fs.existsSync(path.join(isolatedHome, '.cursor')), false);
      assert.equal(fs.existsSync(path.join(isolatedHome, '.codex')), false);
    });
  });
});
