import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Readable, Writable, PassThrough } from 'node:stream';

import {
  normalizeClientToolSlug,
  sanitizeClientName,
  sanitizeWorkspaceMetadata,
  openUrlInBrowser,
  createConnectWizardController,
  runCliSetupWizard,
  promptHidden,
  verifyApiKeyAuth,
  detectCliHostIde,
} from '../src/wizard.mjs';
import {
  shouldAutoLaunchCliWizard,
  shouldAutoStartDevicePair,
} from '../src/server.mjs';
import {
  deriveProjectNamespace,
  bootstrapProjectContext,
  hasProjectMarkers,
} from '../src/bootstrap.mjs';
import {
  detectHostIde,
  runConnectHelper,
} from '../bin/memoreal-connect-helper.mjs';

describe('wizard-unit', () => {
  let tmpHome;

  beforeEach(() => {
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-wizard-test-'));
  });

  afterEach(() => {
    if (tmpHome && fs.existsSync(tmpHome)) {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  describe('normalizeClientToolSlug', () => {
    it('normalizes common IDE and assistant names case-insensitively', () => {
      // OpenCode
      assert.equal(normalizeClientToolSlug('OpenCode'), 'opencode');
      assert.equal(normalizeClientToolSlug('opencode-ai'), 'opencode');
      // Cursor
      assert.equal(normalizeClientToolSlug('Cursor'), 'cursor');
      assert.equal(normalizeClientToolSlug('cursor-agent'), 'cursor');
      // Claude Code
      assert.equal(normalizeClientToolSlug('Claude Code'), 'claude-code');
      assert.equal(normalizeClientToolSlug('claude_code'), 'claude-code');
      assert.equal(normalizeClientToolSlug('claude-cli'), 'claude-code');
      assert.equal(normalizeClientToolSlug('claude'), 'claude-code');
      // Claude Desktop
      assert.equal(normalizeClientToolSlug('Claude Desktop'), 'claude-desktop');
      assert.equal(normalizeClientToolSlug('claude-desktop'), 'claude-desktop');
      // VS Code
      assert.equal(normalizeClientToolSlug('Visual Studio Code'), 'vscode');
      assert.equal(normalizeClientToolSlug('vscode'), 'vscode');
      assert.equal(normalizeClientToolSlug('VS Code'), 'vscode');
      assert.equal(normalizeClientToolSlug('copilot'), 'vscode');
      // Windsurf
      assert.equal(normalizeClientToolSlug('Windsurf'), 'windsurf');
      assert.equal(normalizeClientToolSlug('Codeium Windsurf'), 'windsurf');
      // Zed
      assert.equal(normalizeClientToolSlug('Zed'), 'zed');
      // Codex
      assert.equal(normalizeClientToolSlug('Codex'), 'codex');
      assert.equal(normalizeClientToolSlug('codex-cli'), 'codex');
      assert.equal(normalizeClientToolSlug('openai-codex'), 'codex');
      // Gemini
      assert.equal(normalizeClientToolSlug('Gemini'), 'gemini');
      assert.equal(normalizeClientToolSlug('gemini-cli'), 'gemini');
      // Roo Code
      assert.equal(normalizeClientToolSlug('Roo Code'), 'roo-code');
      assert.equal(normalizeClientToolSlug('roo-code'), 'roo-code');
      assert.equal(normalizeClientToolSlug('roo-cline'), 'roo-code');
      // Kilo Code
      assert.equal(normalizeClientToolSlug('Kilo Code'), 'kilo-code');
      assert.equal(normalizeClientToolSlug('kilo-code'), 'kilo-code');
      // Cline
      assert.equal(normalizeClientToolSlug('Cline'), 'cline');
      assert.equal(normalizeClientToolSlug('claude-dev'), 'cline');
      // Continue
      assert.equal(normalizeClientToolSlug('Continue'), 'continue');
      assert.equal(normalizeClientToolSlug('continue-dev'), 'continue');
      // Goose
      assert.equal(normalizeClientToolSlug('Goose'), 'goose');
      assert.equal(normalizeClientToolSlug('goose-cli'), 'goose');
      // Amp
      assert.equal(normalizeClientToolSlug('Amp'), 'amp');
      assert.equal(normalizeClientToolSlug('sourcegraph-amp'), 'amp');
      // Kiro
      assert.equal(normalizeClientToolSlug('Kiro'), 'kiro');
      // Amazon Q
      assert.equal(normalizeClientToolSlug('Amazon Q'), 'amazon-q');
      assert.equal(normalizeClientToolSlug('amazon-q'), 'amazon-q');
      assert.equal(normalizeClientToolSlug('q-cli'), 'amazon-q');
      assert.equal(normalizeClientToolSlug('q'), 'amazon-q');
      // Trae
      assert.equal(normalizeClientToolSlug('Trae'), 'trae');
      // Aider
      assert.equal(normalizeClientToolSlug('Aider'), 'aider');
    });

    it('returns empty string for unrecognized or invalid input', () => {
      assert.equal(normalizeClientToolSlug(''), '');
      assert.equal(normalizeClientToolSlug(null), '');
      assert.equal(normalizeClientToolSlug(undefined), '');
      assert.equal(normalizeClientToolSlug(123), '');
      assert.equal(normalizeClientToolSlug('custom-unknown-client'), '');
    });
  });

  describe('sanitizeClientName', () => {
    it('strips invalid characters, collapses spaces, and slices to 80 chars', () => {
      assert.equal(sanitizeClientName('OpenCode v1.0.0'), 'OpenCode v1.0.0');
      assert.equal(sanitizeClientName('  My   Cool   Client  +Test-1.0 '), 'My Cool Client +Test-1.0');
      assert.equal(sanitizeClientName('Cursor<script>alert(1)</script>'), 'Cursorscriptalert1script');
      assert.equal(sanitizeClientName('A'.repeat(120)).length, 80);
      assert.equal(sanitizeClientName(null), '');
      assert.equal(sanitizeClientName(undefined), '');
    });
  });

  describe('sanitizeWorkspaceMetadata', () => {
    it('returns undefined for null, undefined, non-string primitives, and empty/secret strings', () => {
      assert.equal(sanitizeWorkspaceMetadata(null), undefined);
      assert.equal(sanitizeWorkspaceMetadata(undefined), undefined);
      assert.equal(sanitizeWorkspaceMetadata(123), undefined);
      assert.equal(sanitizeWorkspaceMetadata(true), undefined);
      assert.equal(sanitizeWorkspaceMetadata(''), undefined);
      assert.equal(sanitizeWorkspaceMetadata('   '), undefined);
      assert.equal(sanitizeWorkspaceMetadata('mem_dev_secret123'), undefined);
      assert.equal(sanitizeWorkspaceMetadata('sk-1234567890'), undefined);
      assert.equal(sanitizeWorkspaceMetadata('Bearer token12345'), undefined);
    });

    it('supports string workspace slug while trimming whitespace and redacting secret patterns', () => {
      assert.equal(sanitizeWorkspaceMetadata('acme'), 'acme');
      assert.equal(sanitizeWorkspaceMetadata('  acme  '), 'acme');
      assert.equal(sanitizeWorkspaceMetadata(''), undefined);
      assert.equal(sanitizeWorkspaceMetadata('mem_dev_secret123'), undefined);
      assert.equal(sanitizeWorkspaceMetadata('sk-12345678'), undefined);
      assert.equal(sanitizeWorkspaceMetadata('Bearer secret'), undefined);
    });

    it('recursively strips secret properties and raw api_key string patterns', () => {
      const input = {
        id: 'ws_123',
        name: 'Engineering Team',
        tier: 'team',
        api_key: 'mem_dev_secret_key_123',
        apiKey: 'mem_live_another_secret',
        secret: 'super-secret-value',
        token: 'bearer-token-xyz',
        access_token: 'access-token-123',
        authorization: 'Bearer mem_live_test',
        nested: {
          allowed: 'visible-value',
          raw_key: 'raw-secret',
          customProperty: 'mem_dev_embedded_key_val',
        },
        items: [
          'regular-item',
          'mem_live_filtered_secret_item',
          {
            key: 'item-key',
            token: 'item-token',
            childVal: 'mem_start_filtered_child',
          },
        ],
      };

      const sanitized = sanitizeWorkspaceMetadata(input);

      assert.equal(sanitized.id, 'ws_123');
      assert.equal(sanitized.name, 'Engineering Team');
      assert.equal(sanitized.tier, 'team');
      assert.equal(sanitized.api_key, undefined);
      assert.equal(sanitized.apiKey, undefined);
      assert.equal(sanitized.secret, undefined);
      assert.equal(sanitized.token, undefined);
      assert.equal(sanitized.access_token, undefined);
      assert.equal(sanitized.authorization, undefined);

      assert.equal(sanitized.nested.allowed, 'visible-value');
      assert.equal(sanitized.nested.raw_key, undefined);
      assert.equal(sanitized.nested.customProperty, undefined);

      assert.equal(sanitized.items.length, 2);
      assert.equal(sanitized.items[0], 'regular-item');
      assert.equal(sanitized.items[1].key, 'item-key');
      assert.equal(sanitized.items[1].token, undefined);
      assert.equal(sanitized.items[1].childVal, undefined);

      // Verify no key matches secret regex and no value matches mem_* key prefix in the serialized json
      const json = JSON.stringify(sanitized);
      assert.equal(/mem_(dev|live|start|biz|prod|test)_/i.test(json), false);
      assert.equal(/(api_?key|raw_?key|secret|token|access_?token|authorization)/i.test(json), false);
    });
  });

  describe('openUrlInBrowser', () => {
    it('returns false when MEMOREAL_NO_BROWSER is "1"', () => {
      let spawned = false;
      const res = openUrlInBrowser('https://memoreal.kolivri.com/connect?code=ABCD-1234', {
        env: { MEMOREAL_NO_BROWSER: '1' },
        spawnImpl: () => {
          spawned = true;
          return { on: () => {}, unref: () => {} };
        },
      });
      assert.equal(res, false);
      assert.equal(spawned, false);
    });

    it('returns false for invalid or dangerous URLs', () => {
      let spawned = false;
      const invalidUrls = [
        '',
        '   ',
        'javascript:alert(1)',
        'file:///etc/passwd',
        'ftp://example.com',
        'https://example.com/foo"bar',
        'https://example.com/<script>',
        'https://example.com/foo\\bar',
        'https://example.com/foo`bar',
        'https://example.com/foo\nbar',
      ];
      for (const url of invalidUrls) {
        const res = openUrlInBrowser(url, {
          env: {},
          spawnImpl: () => {
            spawned = true;
            return { on: () => {}, unref: () => {} };
          },
        });
        assert.equal(res, false);
      }
      assert.equal(spawned, false);
    });

    it('spawns "open" on darwin, "rundll32" on win32, and "xdg-open" on linux', () => {
      const calls = [];
      const mockSpawn = (cmd, args, opts) => {
        calls.push({ cmd, args, opts });
        return {
          on: () => {},
          unref: () => {},
        };
      };

      const testUrl = 'https://memoreal.kolivri.com/connect?code=TEST-1234';

      // Darwin
      const resDarwin = openUrlInBrowser(testUrl, {
        platform: 'darwin',
        env: {},
        spawnImpl: mockSpawn,
      });
      assert.equal(resDarwin, true);
      assert.deepEqual(calls[0], {
        cmd: 'open',
        args: [testUrl],
        opts: { detached: true, stdio: 'ignore' },
      });

      // Win32
      const resWin32 = openUrlInBrowser(testUrl, {
        platform: 'win32',
        env: {},
        spawnImpl: mockSpawn,
      });
      assert.equal(resWin32, true);
      assert.deepEqual(calls[1], {
        cmd: 'rundll32',
        args: ['url.dll,FileProtocolHandler', testUrl],
        opts: { detached: true, stdio: 'ignore' },
      });

      // Linux
      const resLinux = openUrlInBrowser(testUrl, {
        platform: 'linux',
        env: {},
        spawnImpl: mockSpawn,
      });
      assert.equal(resLinux, true);
      assert.deepEqual(calls[2], {
        cmd: 'xdg-open',
        args: [testUrl],
        opts: { detached: true, stdio: 'ignore' },
      });
    });

    it('spawns "rundll32" on win32 preserving query strings with "&" without cmd.exe splitting', () => {
      const calls = [];
      const mockSpawn = (cmd, args, opts) => {
        calls.push({ cmd, args, opts });
        return { on: () => {}, unref: () => {} };
      };

      const multiQueryUrl = 'https://memoreal.kolivri.com/connect?code=ABCD-1234&tool=codex&client=terminal';
      const res = openUrlInBrowser(multiQueryUrl, {
        platform: 'win32',
        env: {},
        spawnImpl: mockSpawn,
      });

      assert.equal(res, true);
      assert.deepEqual(calls[0], {
        cmd: 'rundll32',
        args: ['url.dll,FileProtocolHandler', multiQueryUrl],
        opts: { detached: true, stdio: 'ignore' },
      });
    });

    it('spawns "rundll32.exe" on WSL Linux with WSL_DISTRO_NAME or WSL_INTEROP', () => {
      const calls = [];
      const mockSpawn = (cmd, args, opts) => {
        calls.push({ cmd, args, opts });
        return { on: () => {}, unref: () => {} };
      };

      const testUrl = 'https://memoreal.kolivri.com/connect?code=WSL-5678&tool=codex';

      // WSL with WSL_DISTRO_NAME
      const resDistro = openUrlInBrowser(testUrl, {
        platform: 'linux',
        env: { WSL_DISTRO_NAME: 'Ubuntu' },
        spawnImpl: mockSpawn,
      });
      assert.equal(resDistro, true);
      assert.deepEqual(calls[0], {
        cmd: 'rundll32.exe',
        args: ['url.dll,FileProtocolHandler', testUrl],
        opts: { detached: true, stdio: 'ignore' },
      });

      // WSL with WSL_INTEROP
      const resInterop = openUrlInBrowser(testUrl, {
        platform: 'linux',
        env: { WSL_INTEROP: '/run/WSL/1_interop' },
        spawnImpl: mockSpawn,
      });
      assert.equal(resInterop, true);
      assert.deepEqual(calls[1], {
        cmd: 'rundll32.exe',
        args: ['url.dll,FileProtocolHandler', testUrl],
        opts: { detached: true, stdio: 'ignore' },
      });
    });

    it('handles spawn errors gracefully and returns false without throwing', () => {
      const res = openUrlInBrowser('https://example.com', {
        env: {},
        spawnImpl: () => {
          throw new Error('spawn ENOENT');
        },
      });
      assert.equal(res, false);
    });
  });

  describe('createConnectWizardController', () => {
    it('returns already_connected when action is omitted and health check succeeds', async () => {
      let healthChecked = false;
      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/health')) {
          healthChecked = true;
          assert.equal(opts.headers.Authorization, 'Bearer mem_dev_existing_key');
          return {
            ok: true,
            status: 200,
            json: async () => ({ status: 'healthy' }),
          };
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => 'mem_dev_existing_key',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
      });

      const res = await controller.handleConnectAccount({});
      assert.equal(res.status, 'already_connected');
      assert.equal(res.api_url, 'https://mock.memoria.kolivri.com');
      assert.match(res.message, /already connected/i);
      assert.equal(healthChecked, true);

      controller.close();
    });

    it('handles action: "status" when not started with or without existing key', async () => {
      // 1. Without existing key
      const controller1 = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: async () => assert.fail('should not fetch'),
        homeDir: tmpHome,
      });

      const res1 = await controller1.handleConnectAccount({ action: 'status' });
      assert.equal(res1.status, 'not_started');
      assert.match(res1.message, /Step 1/);
      controller1.close();

      // 2. With existing key and healthy status
      const controller2 = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => 'mem_dev_valid_key',
        fetchImpl: async (url) => {
          if (url.endsWith('/v1/health')) {
            return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
          }
          throw new Error(`Unexpected fetch ${url}`);
        },
        homeDir: tmpHome,
      });

      const res2 = await controller2.handleConnectAccount({ action: 'status' });
      assert.equal(res2.status, 'connected');
      assert.match(res2.message, /Step 3/);
      controller2.close();
    });

    it('does not read config.env behind callback when getExistingApiKey returns empty string', async () => {
      const configDir = path.join(tmpHome, '.memoreal');
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(
        path.join(configDir, 'config.env'),
        'MEMOREAL_API_KEY="mem_dev_from_saved_file"\n'
      );

      let healthFetched = false;
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/health')) {
          healthFetched = true;
          return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
        }
        throw new Error(`Unexpected fetch: ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
      });

      const statusRes = await controller.handleConnectAccount({ action: 'status' });
      assert.equal(statusRes.status, 'not_started');
      assert.equal(healthFetched, false, 'Should not read config.env or call /v1/health');

      controller.close();
    });

    it('completes device flow: action: "start" -> background poll -> approval -> connected status', async () => {
      let pollCount = 0;
      let approvedCallbackCalled = false;
      let browserLaunched = false;

      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/auth/device/start')) {
          const body = JSON.parse(opts.body);
          assert.equal(body.client_name, 'OpenCode Test');
          assert.equal(body.tool, 'opencode');
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dev_code_123',
              user_code: 'ABCD-9999',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=ABCD-9999',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }

        if (url.endsWith('/v1/auth/device/poll')) {
          pollCount++;
          const body = JSON.parse(opts.body);
          assert.equal(body.device_code, 'dev_code_123');

          if (pollCount === 1) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ status: 'pending' }),
            };
          }

          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_newly_paired_key_456',
              workspace: {
                id: 'ws_789',
                name: 'Test Org',
                api_key: 'mem_dev_newly_paired_key_456',
              },
            }),
          };
        }

        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        getConnectedClientName: () => 'OpenCode Test',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
        spawnImpl: (cmd, args) => {
          browserLaunched = true;
          return { on: () => {}, unref: () => {} };
        },
        onApproved: ({ apiKey, apiUrl, workspace }) => {
          approvedCallbackCalled = true;
          assert.equal(apiKey, 'mem_dev_newly_paired_key_456');
          assert.equal(apiUrl, 'https://mock.memoria.kolivri.com');
          assert.equal(workspace.id, 'ws_789');
          assert.equal(workspace.api_key, undefined);
        },
      });

      // 1. Initiate start
      const startRes = await controller.handleConnectAccount({
        action: 'start',
        client_name: 'OpenCode Test',
      });

      assert.equal(startRes.status, 'waiting_for_browser');
      assert.equal(startRes.user_code, 'ABCD-9999');
      assert.equal(startRes.verification_uri_complete, 'https://memoreal.kolivri.com/connect?code=ABCD-9999');
      assert.equal(startRes.browser_opened, true);
      assert.equal(browserLaunched, true);
      assert.match(startRes.message, /I clicked Authorize — Verify/);

      // Verify immediate status check before polling completes
      const status1 = await controller.handleConnectAccount({ action: 'status' });
      assert.equal(status1.status, 'waiting_for_browser');

      // 2. Wait for background polling to finish (2 polls * 50ms = ~100-150ms)
      await new Promise((resolve) => setTimeout(resolve, 200));

      assert.equal(approvedCallbackCalled, true);
      assert.ok(pollCount >= 2, `Expected at least 2 polls, got ${pollCount}`);

      // 3. Status check after approval
      const status2 = await controller.handleConnectAccount({ action: 'status' });
      assert.equal(status2.status, 'connected');
      assert.match(status2.message, /Step 3/);
      assert.equal(status2.workspace.id, 'ws_789');
      assert.equal(status2.workspace.api_key, undefined);
      // Ensure raw api_key is NEVER returned on status response
      assert.equal('api_key' in status2, false);

      // Verify 0600 config file was persisted
      const savedConfigFile = path.join(tmpHome, '.memoreal', 'config.env');
      assert.ok(fs.existsSync(savedConfigFile), 'Config file must exist');
      const savedContent = fs.readFileSync(savedConfigFile, 'utf8');
      assert.match(savedContent, /MEMOREAL_API_KEY="mem_dev_newly_paired_key_456"/);

      controller.close();
    });

    it('handles device flow with string workspace (e.g. "acme") from /v1/auth/device/poll', async () => {
      let pollCount = 0;
      let approvedCallbackCalled = false;
      let approvedWorkspace = null;

      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dev_code_str_ws',
              user_code: 'ACME-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=ACME-1234',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }

        if (url.endsWith('/v1/auth/device/poll')) {
          pollCount++;
          if (pollCount === 1) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ status: 'pending' }),
            };
          }

          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_acme_paired_key',
              workspace: 'acme',
            }),
          };
        }

        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        getConnectedClientName: () => 'OpenCode Acme Test',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
        spawnImpl: () => ({ on: () => {}, unref: () => {} }),
        onApproved: ({ apiKey, apiUrl, workspace }) => {
          approvedCallbackCalled = true;
          approvedWorkspace = workspace;
          assert.equal(apiKey, 'mem_dev_acme_paired_key');
          assert.equal(apiUrl, 'https://mock.memoria.kolivri.com');
          assert.equal(workspace, 'acme');
        },
      });

      const startRes = await controller.handleConnectAccount({
        action: 'start',
        client_name: 'OpenCode Acme Test',
      });
      assert.equal(startRes.status, 'waiting_for_browser');

      await new Promise((resolve) => setTimeout(resolve, 200));

      assert.equal(approvedCallbackCalled, true);
      assert.equal(approvedWorkspace, 'acme');

      const status = await controller.handleConnectAccount({ action: 'status' });
      assert.equal(status.status, 'connected');
      assert.equal(status.workspace, 'acme');
      assert.equal('api_key' in status, false);

      controller.close();
    });

    it('handles denied and expired polling transitions', async () => {
      // Test Denied
      let pollCount = 0;
      const controllerDenied = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: async (url) => {
          if (url.endsWith('/v1/auth/device/start')) {
            return {
              ok: true,
              json: async () => ({
                device_code: 'dev_code_denied',
                user_code: 'DENY-0001',
                verification_uri: 'https://memoreal.kolivri.com/connect',
                expires_in: 300,
                interval: 0.05,
              }),
            };
          }
          if (url.endsWith('/v1/auth/device/poll')) {
            return {
              ok: true,
              json: async () => ({ status: 'denied' }),
            };
          }
        },
        homeDir: tmpHome,
        env: { MEMOREAL_NO_BROWSER: '1' },
      });

      await controllerDenied.handleConnectAccount({ action: 'start' });
      await new Promise((r) => setTimeout(r, 120));
      const statusDenied = await controllerDenied.handleConnectAccount({ action: 'status' });
      assert.equal(statusDenied.status, 'denied');
      assert.match(statusDenied.message, /denied/i);
      controllerDenied.close();

      // Test Expired
      const controllerExpired = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: async (url) => {
          if (url.endsWith('/v1/auth/device/start')) {
            return {
              ok: true,
              json: async () => ({
                device_code: 'dev_code_expired',
                user_code: 'EXPR-0001',
                verification_uri: 'https://memoreal.kolivri.com/connect',
                expires_in: 300,
                interval: 0.05,
              }),
            };
          }
          if (url.endsWith('/v1/auth/device/poll')) {
            return {
              ok: true,
              json: async () => ({ status: 'expired' }),
            };
          }
        },
        homeDir: tmpHome,
        env: { MEMOREAL_NO_BROWSER: '1' },
      });

      await controllerExpired.handleConnectAccount({ action: 'start' });
      await new Promise((r) => setTimeout(r, 120));
      const statusExpired = await controllerExpired.handleConnectAccount({ action: 'status' });
      assert.equal(statusExpired.status, 'expired');
      assert.match(statusExpired.message, /expired/i);
      controllerExpired.close();
    });

    it('action omitted: does NOT return already_connected when POST /v1/mcp returns 401 even if /v1/health returns 200', async () => {
      let startCalled = false;
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/mcp')) {
          return { ok: false, status: 401, json: async () => ({ error: 'Revoked' }) };
        }
        if (url.endsWith('/v1/health')) {
          return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
        }
        if (url.endsWith('/v1/auth/device/start')) {
          startCalled = true;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dev_code_fallback',
              user_code: 'FALL-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => 'mem_dev_revoked_key',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_NO_BROWSER: '1' },
      });

      const res = await controller.handleConnectAccount({});
      assert.notEqual(res.status, 'already_connected');
      assert.equal(res.status, 'waiting_for_browser');
      assert.equal(startCalled, true);
      controller.close();
    });

    it('action: "status" when not_started does NOT return connected when POST /v1/mcp returns 401', async () => {
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/mcp')) {
          return { ok: false, status: 401, json: async () => ({ error: 'Revoked' }) };
        }
        if (url.endsWith('/v1/health')) {
          return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => 'mem_dev_revoked_key',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
      });

      const res = await controller.handleConnectAccount({ action: 'status' });
      assert.equal(res.status, 'not_started');
      assert.match(res.message, /Step 1/);
      controller.close();
    });

    it('safeguards against superseded deviceCode: poll response from older start call is ignored', async () => {
      let firstPollResolve = null;
      const firstPollPromise = new Promise((resolve) => {
        firstPollResolve = resolve;
      });

      const approvedCalls = [];

      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/auth/device/start')) {
          const body = JSON.parse(opts.body);
          if (body.client_name === 'Client First') {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                device_code: 'first_device_code',
                user_code: 'FIRST-01',
                verification_uri: 'https://memoreal.kolivri.com/connect',
                expires_in: 300,
                interval: 0.05,
              }),
            };
          } else {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                device_code: 'second_device_code',
                user_code: 'SECOND-02',
                verification_uri: 'https://memoreal.kolivri.com/connect',
                expires_in: 300,
                interval: 0.05,
              }),
            };
          }
        }

        if (url.endsWith('/v1/auth/device/poll')) {
          const body = JSON.parse(opts.body);
          if (body.device_code === 'first_device_code') {
            await firstPollPromise;
            return {
              ok: true,
              status: 200,
              json: async () => ({
                status: 'approved',
                api_key: 'mem_dev_stale_old_key',
                workspace: 'stale_org',
              }),
            };
          }
          if (body.device_code === 'second_device_code') {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                status: 'approved',
                api_key: 'mem_dev_fresh_second_key',
                workspace: 'fresh_org',
              }),
            };
          }
        }

        throw new Error(`Unexpected URL: ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_NO_BROWSER: '1', MEMOREAL_HOME: tmpHome },
        onApproved: (data) => {
          approvedCalls.push(data);
        },
      });

      const res1 = await controller.handleConnectAccount({ action: 'start', client_name: 'Client First' });
      assert.equal(res1.user_code, 'FIRST-01');

      const res2 = await controller.handleConnectAccount({ action: 'start', client_name: 'Client Second' });
      assert.equal(res2.user_code, 'SECOND-02');

      firstPollResolve();

      await new Promise((resolve) => setTimeout(resolve, 200));

      assert.equal(approvedCalls.length, 1);
      assert.equal(approvedCalls[0].apiKey, 'mem_dev_fresh_second_key');
      assert.equal(approvedCalls[0].workspace, 'fresh_org');

      const status = await controller.handleConnectAccount({ action: 'status' });
      assert.equal(status.status, 'connected');
      assert.equal(status.workspace, 'fresh_org');

      controller.close();
    });
  });

  describe('runCliSetupWizard', () => {
    it('--help prints usage and exits cleanly', async () => {
      let outputText = '';
      const mockOutput = new Writable({
        write(chunk, enc, cb) {
          outputText += chunk.toString();
          cb();
        },
      });

      const res = await runCliSetupWizard({
        argv: ['--help'],
        output: mockOutput,
      });

      assert.equal(res.ok, true);
      assert.equal(res.help, true);
      assert.match(outputText, /Usage: memoreal-mcp setup/);
      assert.match(outputText, /--browser/);
      assert.match(outputText, /--key/);
      assert.match(outputText, /codex, claude-code, cursor/);
    });

    it('--key flow: saves 0600 config, updates IDEs, and verifies health without printing secret', async () => {
      let outputText = '';
      const mockOutput = new Writable({
        write(chunk, enc, cb) {
          outputText += chunk.toString();
          cb();
        },
      });

      let healthRequested = false;
      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/health')) {
          healthRequested = true;
          assert.equal(opts.headers.Authorization, 'Bearer mem_dev_cli_key_123');
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'healthy',
              workspace: {
                id: 'ws_cli_1',
                name: 'CLI Workspace',
                api_key: 'mem_dev_cli_key_123',
              },
            }),
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const res = await runCliSetupWizard({
        argv: ['setup', '--key', 'mem_dev_cli_key_123', '--tool', 'cursor', '--api-url', 'https://mock.memoria.kolivri.com'],
        output: mockOutput,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
        fetchImpl: mockFetch,
      });

      assert.equal(res.ok, true);
      assert.equal(res.apiUrl, 'https://mock.memoria.kolivri.com');
      assert.ok(fs.existsSync(res.configPath));
      assert.equal(healthRequested, true);
      assert.equal(res.workspace.id, 'ws_cli_1');
      assert.equal(res.workspace.api_key, undefined);

      // Verify mode 0600
      const stat = fs.statSync(res.configPath);
      assert.equal(stat.mode & 0o777, 0o600);

      // CRITICAL: Raw API key must NEVER be printed to terminal output!
      assert.equal(outputText.includes('mem_dev_cli_key_123'), false);
      assert.match(outputText, /Memoreal Connected Successfully!/);
      assert.match(outputText, /API URL:/);
      assert.match(outputText, /Config File:/);
    });

    it('--browser flow: performs OAuth device pairing, saves config, and prints secret-free summary', async () => {
      let outputText = '';
      const mockOutput = new Writable({
        write(chunk, enc, cb) {
          outputText += chunk.toString();
          cb();
        },
      });

      let pollCount = 0;
      let browserLaunched = false;

      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'cli_dev_code_abc',
              user_code: 'WIZD-5678',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=WIZD-5678',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }

        if (url.endsWith('/v1/auth/device/poll')) {
          pollCount++;
          if (pollCount === 1) {
            return {
              ok: true,
              json: async () => ({ status: 'pending' }),
            };
          }
          return {
            ok: true,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_paired_cli_key_999',
              workspace: {
                name: 'Browser Paired Org',
                secret: 'should-be-stripped',
              },
            }),
          };
        }

        if (url.endsWith('/v1/health')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ status: 'healthy' }),
          };
        }

        throw new Error(`Unexpected URL: ${url}`);
      };

      const res = await runCliSetupWizard({
        argv: ['--browser', '--tool', 'opencode'],
        output: mockOutput,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
        fetchImpl: mockFetch,
        spawnImpl: () => {
          browserLaunched = true;
          return { on: () => {}, unref: () => {} };
        },
      });

      assert.equal(res.ok, true);
      assert.equal(browserLaunched, true);
      assert.ok(pollCount >= 2);
      assert.equal(res.workspace.name, 'Browser Paired Org');
      assert.equal(res.workspace.secret, undefined);

      // Secret check
      assert.equal(outputText.includes('mem_dev_paired_cli_key_999'), false);
      assert.match(outputText, /Device pairing initialized/);
      assert.match(outputText, /User Code:\s+WIZD-5678/);
      assert.match(outputText, /Memoreal Connected Successfully!/);
    });

    it('--browser flow: handles string workspace (e.g. "acme") from /v1/auth/device/poll', async () => {
      let outputText = '';
      const mockOutput = new Writable({
        write(chunk, enc, cb) {
          outputText += chunk.toString();
          cb();
        },
      });

      let pollCount = 0;

      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'cli_dev_code_str_ws',
              user_code: 'ACME-5678',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=ACME-5678',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }

        if (url.endsWith('/v1/auth/device/poll')) {
          pollCount++;
          if (pollCount === 1) {
            return {
              ok: true,
              json: async () => ({ status: 'pending' }),
            };
          }
          return {
            ok: true,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_paired_cli_key_acme',
              workspace: 'acme',
            }),
          };
        }

        if (url.endsWith('/v1/health')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ status: 'healthy', workspace: 'acme' }),
          };
        }

        throw new Error(`Unexpected URL: ${url}`);
      };

      const res = await runCliSetupWizard({
        argv: ['--browser', '--tool', 'opencode'],
        output: mockOutput,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
        fetchImpl: mockFetch,
        spawnImpl: () => ({ on: () => {}, unref: () => {} }),
      });

      assert.equal(res.ok, true);
      assert.ok(pollCount >= 2);
      assert.equal(res.workspace, 'acme');
      assert.equal(outputText.includes('mem_dev_paired_cli_key_acme'), false);
      assert.match(outputText, /Memoreal Connected Successfully!/);
    });

    it('interactive flow: choice [2] allows entering API key via non-TTY stream input', async () => {
      let outputText = '';
      const mockOutput = new Writable({
        write(chunk, enc, cb) {
          outputText += chunk.toString();
          cb();
        },
      });

      // User selects '2' (Enter key), then enters key 'mem_dev_interactive_key_555\n'
      const mockInput = Readable.from(['2\n', 'mem_dev_interactive_key_555\n']);

      const mockFetch = async (url) => {
        if (url.endsWith('/v1/health')) {
          return {
            ok: true,
            json: async () => ({ status: 'healthy' }),
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const res = await runCliSetupWizard({
        argv: [],
        input: mockInput,
        output: mockOutput,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
        fetchImpl: mockFetch,
      });

      assert.equal(res.ok, true);
      assert.ok(fs.existsSync(res.configPath));
      assert.equal(outputText.includes('mem_dev_interactive_key_555'), false);
      assert.match(outputText, /Choose sign-in method:/);
    });

    it('interactive flow: choice [1] (or empty Enter) launches browser flow', async () => {
      let outputText = '';
      const mockOutput = new Writable({
        write(chunk, enc, cb) {
          outputText += chunk.toString();
          cb();
        },
      });

      const mockInput = Readable.from(['1\n']);

      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'code_choice_1',
              user_code: 'INT1-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_choice_1_key',
              workspace: { name: 'Interactive Org 1' },
            }),
          };
        }
        if (url.endsWith('/v1/health')) {
          return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const res = await runCliSetupWizard({
        argv: [],
        input: mockInput,
        output: mockOutput,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome, MEMOREAL_NO_BROWSER: '1' },
        fetchImpl: mockFetch,
      });

      assert.equal(res.ok, true);
      assert.ok(fs.existsSync(res.configPath));
      assert.equal(outputText.includes('mem_dev_choice_1_key'), false);
      assert.match(outputText, /Authorization confirmed!/);
    });

    it('--key flow: rejects 401 from POST /v1/mcp even when /v1/health returns 200 and does not save config', async () => {
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/mcp')) {
          return { ok: false, status: 401, json: async () => ({ error: 'Invalid key' }) };
        }
        if (url.endsWith('/v1/health')) {
          return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const mockOutput = new Writable({ write(c, e, cb) { cb(); } });

      await assert.rejects(
        async () => {
          await runCliSetupWizard({
            argv: ['setup', '--key', 'mem_dev_bad_key'],
            output: mockOutput,
            homeDir: tmpHome,
            env: { MEMOREAL_HOME: tmpHome },
            fetchImpl: mockFetch,
          });
        },
        /Invalid or revoked Memoreal API key \(HTTP 401\)/
      );

      const savedConfigFile = path.join(tmpHome, '.memoreal', 'config.env');
      assert.equal(fs.existsSync(savedConfigFile), false, 'Should not persist bad API key to config.env');
    });

    it('--key flow: falls back to /v1/health when POST /v1/mcp returns 404', async () => {
      let mcpCalled = false;
      let healthCalled = false;
      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/mcp')) {
          mcpCalled = true;
          return { ok: false, status: 404, json: async () => ({ error: 'Not Found' }) };
        }
        if (url.endsWith('/v1/health')) {
          healthCalled = true;
          assert.equal(opts.headers.Authorization, 'Bearer mem_dev_fallback_key');
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'healthy',
              workspace: 'fallback-org',
            }),
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const mockOutput = new Writable({ write(c, e, cb) { cb(); } });

      const res = await runCliSetupWizard({
        argv: ['setup', '--key', 'mem_dev_fallback_key'],
        output: mockOutput,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
        fetchImpl: mockFetch,
      });

      assert.equal(res.ok, true);
      assert.equal(mcpCalled, true);
      assert.equal(healthCalled, true);
      assert.equal(res.workspace, 'fallback-org');
      assert.ok(fs.existsSync(res.configPath));
    });

    it('connect_account approval triggers provisionMemorealAgentAssets and provisions agent assets', async () => {
      const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-project-test-'));
      const projectCursorDir = path.join(tmpProject, '.cursor');
      fs.mkdirSync(projectCursorDir, { recursive: true });

      try {
        const mockFetch = async (url) => {
          if (url.endsWith('/v1/auth/device/start')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                device_code: 'code_prov_test',
                user_code: 'PROV-1111',
                verification_uri: 'https://memoreal.kolivri.com/connect',
                expires_in: 300,
                interval: 0.05,
              }),
            };
          }
          if (url.endsWith('/v1/auth/device/poll')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                status: 'approved',
                api_key: 'mem_dev_provision_key_123',
                workspace: { id: 'ws_prov' },
              }),
            };
          }
          throw new Error(`Unexpected fetch ${url}`);
        };

        const controller = createConnectWizardController({
          getApiUrl: () => 'https://mock.memoria.kolivri.com',
          getExistingApiKey: () => '',
          fetchImpl: mockFetch,
          homeDir: tmpHome,
          projectDir: tmpProject,
          env: { MEMOREAL_HOME: tmpHome, MEMOREAL_NO_BROWSER: '1' },
        });

        await controller.handleConnectAccount({ action: 'start' });
        await new Promise((resolve) => setTimeout(resolve, 200));

        const binFile = path.join(tmpHome, '.memoreal', 'bin', 'memoreal-ns');
        assert.ok(fs.existsSync(binFile), 'memoreal-ns binary must be installed');
        const binStat = fs.statSync(binFile);
        assert.equal(binStat.mode & 0o777, 0o755, 'memoreal-ns must have 0755 permissions');

        const projectRule = path.join(projectCursorDir, 'rules', 'memoreal.mdc');
        assert.ok(fs.existsSync(projectRule), 'project .cursor/rules/memoreal.mdc must be provisioned');

        controller.close();
      } finally {
        fs.rmSync(tmpProject, { recursive: true, force: true });
      }
    });

    it('runCliSetupWizard (init): provisions agent assets and auto-bootstraps project repo via /v1/memories/import and /v1/memories/batch', async () => {
      const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-init-project-'));
      fs.writeFileSync(path.join(tmpProject, 'package.json'), JSON.stringify({ name: 'init-demo', version: '1.0.0' }));
      fs.writeFileSync(path.join(tmpProject, 'CLAUDE.md'), '# Demo Project\nInstructions for Claude');
      const srcDir = path.join(tmpProject, 'src');
      fs.mkdirSync(srcDir, { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'index.js'), 'export function executeWork() {\n  return 42;\n}\n');

      const importCalls = [];
      const batchCalls = [];

      try {
        const mockFetch = async (url, opts) => {
          if (url.endsWith('/v1/health')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ status: 'healthy', workspace: 'demo-init-ws' }),
            };
          }
          if (url.endsWith('/v1/memories/import')) {
            const body = JSON.parse(opts.body);
            importCalls.push({ url, body, headers: opts.headers });
            return { ok: true, status: 200, json: async () => ({ success: true }) };
          }
          if (url.endsWith('/v1/memories/batch')) {
            const body = JSON.parse(opts.body);
            batchCalls.push({ url, body, headers: opts.headers });
            return { ok: true, status: 200, json: async () => ({ success: true }) };
          }
          throw new Error(`Unexpected URL: ${url}`);
        };

        const mockOutput = new Writable({ write(c, e, cb) { cb(); } });

        const res = await runCliSetupWizard({
          argv: ['init', '--key', 'mem_dev_init_sample_key'],
          output: mockOutput,
          homeDir: tmpHome,
          projectDir: tmpProject,
          env: { MEMOREAL_HOME: tmpHome },
          fetchImpl: mockFetch,
        });

        assert.equal(res.ok, true);
        assert.ok(fs.existsSync(path.join(tmpHome, '.memoreal', 'bin', 'memoreal-ns')));

        assert.ok(res.bootstrap);
        assert.equal(res.bootstrap.success, true);
        assert.ok(res.bootstrap.importedCount >= 1);
        assert.ok(res.bootstrap.symbolsIndexed >= 1);

        assert.ok(importCalls.length >= 1, 'Should call /v1/memories/import for CLAUDE.md');
        assert.equal(importCalls[0].headers.Authorization, 'Bearer mem_dev_init_sample_key');
        assert.match(importCalls[0].body.content, /# Demo Project/);
        assert.equal(importCalls[0].body.type, 'semantic');

        assert.equal(batchCalls.length, 1, 'Should call /v1/memories/batch for symbols');
        assert.equal(batchCalls[0].headers.Authorization, 'Bearer mem_dev_init_sample_key');
        assert.ok(batchCalls[0].body.memories.some((m) => m.content.includes('executeWork')));
      } finally {
        fs.rmSync(tmpProject, { recursive: true, force: true });
      }
    });

    it('runCliSetupWizard (setup): auto-bootstraps project repository when project markers exist', async () => {
      const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-setup-project-'));
      fs.writeFileSync(path.join(tmpProject, 'README.md'), '# Setup Demo Repo');
      fs.writeFileSync(path.join(tmpProject, 'package.json'), '{"name":"setup-demo"}');

      let importCalled = false;
      let batchCalled = false;

      try {
        const mockFetch = async (url, opts) => {
          if (url.endsWith('/v1/health')) {
            return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
          }
          if (url.endsWith('/v1/memories/import')) {
            importCalled = true;
            return { ok: true, status: 200, json: async () => ({ success: true }) };
          }
          if (url.endsWith('/v1/memories/batch')) {
            batchCalled = true;
            return { ok: true, status: 200, json: async () => ({ success: true }) };
          }
          throw new Error(`Unexpected URL: ${url}`);
        };

        const mockOutput = new Writable({ write(c, e, cb) { cb(); } });

        const res = await runCliSetupWizard({
          argv: ['setup', '--key', 'mem_dev_setup_sample_key'],
          output: mockOutput,
          homeDir: tmpHome,
          projectDir: tmpProject,
          env: { MEMOREAL_HOME: tmpHome },
          fetchImpl: mockFetch,
        });

        assert.equal(res.ok, true);
        assert.equal(importCalled, true);
        assert.ok(res.bootstrap);
        assert.equal(res.bootstrap.success, true);
      } finally {
        fs.rmSync(tmpProject, { recursive: true, force: true });
      }
    });

    it('runCliSetupWizard: skips bootstrap when --no-bootstrap flag is passed', async () => {
      const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-noboot-project-'));
      fs.writeFileSync(path.join(tmpProject, 'CLAUDE.md'), '# Should Not Be Imported');
      fs.writeFileSync(path.join(tmpProject, 'package.json'), '{"name":"noboot"}');

      try {
        const mockFetch = async (url) => {
          if (url.endsWith('/v1/health')) {
            return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
          }
          // Must NEVER reach memory endpoints when --no-bootstrap is set
          if (url.includes('/v1/memories/')) {
            throw new Error(`Unexpected call to memory endpoint: ${url}`);
          }
          throw new Error(`Unexpected URL: ${url}`);
        };

        const mockOutput = new Writable({ write(c, e, cb) { cb(); } });

        const res = await runCliSetupWizard({
          argv: ['setup', '--key', 'mem_dev_noboot_key', '--no-bootstrap'],
          output: mockOutput,
          homeDir: tmpHome,
          projectDir: tmpProject,
          env: { MEMOREAL_HOME: tmpHome },
          fetchImpl: mockFetch,
        });

        assert.equal(res.ok, true);
        assert.equal(res.bootstrap, null);
        assert.ok(fs.existsSync(path.join(tmpHome, '.memoreal', 'bin', 'memoreal-ns')), 'memoreal-ns still provisioned');
      } finally {
        fs.rmSync(tmpProject, { recursive: true, force: true });
      }
    });

    it('runCliSetupWizard (--browser): auto-bootstraps project repo upon successful OAuth authorization', async () => {
      const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-browser-project-'));
      fs.writeFileSync(path.join(tmpProject, 'package.json'), '{"name":"browser-demo"}');
      fs.writeFileSync(path.join(tmpProject, 'AGENTS.md'), '# Agent Instructions');

      let importCount = 0;

      try {
        const mockFetch = async (url) => {
          if (url.endsWith('/v1/auth/device/start')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                device_code: 'code_browser_boot',
                user_code: 'BOOT-2222',
                verification_uri: 'https://memoreal.kolivri.com/connect',
                expires_in: 300,
                interval: 0.05,
              }),
            };
          }
          if (url.endsWith('/v1/auth/device/poll')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                status: 'approved',
                api_key: 'mem_dev_browser_boot_key',
                workspace: 'browser-boot-org',
              }),
            };
          }
          if (url.endsWith('/v1/health')) {
            return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
          }
          if (url.endsWith('/v1/memories/import')) {
            importCount++;
            return { ok: true, status: 200, json: async () => ({ success: true }) };
          }
          if (url.endsWith('/v1/memories/batch')) {
            return { ok: true, status: 200, json: async () => ({ success: true }) };
          }
          throw new Error(`Unexpected fetch ${url}`);
        };

        const mockOutput = new Writable({ write(c, e, cb) { cb(); } });

        const res = await runCliSetupWizard({
          argv: ['--browser'],
          output: mockOutput,
          homeDir: tmpHome,
          projectDir: tmpProject,
          env: { MEMOREAL_HOME: tmpHome, MEMOREAL_NO_BROWSER: '1' },
          fetchImpl: mockFetch,
        });

        assert.equal(res.ok, true);
        assert.ok(res.bootstrap);
        assert.equal(res.bootstrap.success, true);
        assert.ok(importCount >= 1);
        assert.ok(fs.existsSync(path.join(tmpHome, '.memoreal', 'bin', 'memoreal-ns')));
      } finally {
        fs.rmSync(tmpProject, { recursive: true, force: true });
      }
    });

    it('runCliSetupWizard on a custom PassThrough stream without end() calls input.pause()', async () => {
      let pauseCalled = false;
      const passThrough = new PassThrough();
      const origPause = passThrough.pause.bind(passThrough);
      passThrough.pause = () => {
        pauseCalled = true;
        return origPause();
      };

      const mockOutput = new Writable({ write(c, e, cb) { cb(); } });
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_pt_test',
              user_code: 'PT-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_pt_key_999',
              workspace: { name: 'PT Org' },
            }),
          };
        }
        if (url.endsWith('/v1/health')) {
          return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      passThrough.write('1\n');

      const res = await runCliSetupWizard({
        argv: [],
        input: passThrough,
        output: mockOutput,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome, MEMOREAL_NO_BROWSER: '1' },
        fetchImpl: mockFetch,
      });

      assert.equal(res.ok, true);
      assert.equal(pauseCalled, true, 'input.pause() must be called on stream');
      assert.equal(passThrough.isPaused(), true, 'PassThrough stream must be paused');
    });
  });

  describe('verifyApiKeyAuth', () => {
    it('rejects 401 from POST /v1/mcp without falling back to /v1/health', async () => {
      let healthCalled = false;
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/mcp')) {
          return {
            ok: false,
            status: 401,
            json: async () => ({ error: 'Unauthorized' }),
          };
        }
        if (url.endsWith('/v1/health')) {
          healthCalled = true;
          return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const res = await verifyApiKeyAuth('https://mock.memoria.kolivri.com', 'mem_dev_revoked_key', { fetchImpl: mockFetch });
      assert.equal(res.ok, false);
      assert.equal(res.status, 401);
      assert.equal(healthCalled, false, 'Must NOT fall back to /v1/health on 401');
    });

    it('falls back to /v1/health when POST /v1/mcp returns 404', async () => {
      let mcpCalled = false;
      let healthCalled = false;
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/mcp')) {
          mcpCalled = true;
          return {
            ok: false,
            status: 404,
            json: async () => ({ error: 'Not Found' }),
          };
        }
        if (url.endsWith('/v1/health')) {
          healthCalled = true;
          return { ok: true, status: 200, json: async () => ({ status: 'healthy', workspace: 'acme' }) };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const res = await verifyApiKeyAuth('https://mock.memoria.kolivri.com', 'mem_dev_valid_key', { fetchImpl: mockFetch });
      assert.equal(mcpCalled, true);
      assert.equal(healthCalled, true);
      assert.equal(res.ok, true);
      assert.equal(res.status, 200);
      assert.equal(res.data.workspace, 'acme');
    });
  });

  describe('promptHidden', () => {
    it('handles input.isTTY = true, strips ANSI escape sequences, and calls pause() on completion', async () => {
      let paused = false;
      let rawMode = null;
      let writtenOutput = '';

      const mockOutput = new Writable({
        write(chunk, enc, cb) {
          writtenOutput += chunk.toString();
          cb();
        },
      });

      const mockInput = new Readable({
        read() {},
      });
      mockInput.isTTY = true;
      mockInput.setRawMode = (mode) => {
        rawMode = mode;
      };
      mockInput.pause = () => {
        paused = true;
      };

      const promptPromise = promptHidden('Enter key: ', mockInput, mockOutput);

      mockInput.push(Buffer.from('\x1b[Amem_dev_tty_123\n'));

      const result = await promptPromise;
      assert.equal(result, 'mem_dev_tty_123');
      assert.equal(paused, true, 'input.pause() must be called to unref/pause PTY stdin');
      assert.equal(rawMode, false, 'rawMode must be restored to false');
      assert.match(writtenOutput, /Enter key: /);
      assert.match(writtenOutput, /\n/);
    });
  });

  describe('Windows and worktree namespace derivation', () => {
    it('strips /.codex/worktrees/* and converts Windows drive colons so namespaces have zero ":"', () => {
      const ns1 = deriveProjectNamespace('C:\\Users\\alice\\repo\\.codex\\worktrees\\feat');
      assert.equal(ns1, 'C-Users-alice-repo');
      assert.equal(ns1.includes(':'), false);

      const ns2 = deriveProjectNamespace('C:\\Users\\alice\\repo\\.codex\\worktrees\\feat-1\\sub');
      assert.equal(ns2, 'C-Users-alice-repo');
      assert.equal(ns2.includes(':'), false);

      const ns3 = deriveProjectNamespace(undefined, 'C:\\Users\\alice\\repo\\.codex\\worktrees\\feat');
      assert.equal(ns3, 'C-Users-alice-repo');
      assert.equal(ns3.includes(':'), false);

      const ns4 = deriveProjectNamespace('/home/alice/repo/.codex/worktrees/feat-branch');
      assert.equal(ns4, '-home-alice-repo');
      assert.equal(ns4.includes(':'), false);

      const ns5 = deriveProjectNamespace('C:\\Users\\alice\\repo\\');
      assert.equal(ns5, 'C-Users-alice-repo');
      assert.equal(ns5.endsWith('-'), false);
    });
  });

  describe('cross-OS project markers and doc importing', () => {
    let tmpProj;

    beforeEach(() => {
      tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-marker-test-'));
    });

    afterEach(() => {
      if (tmpProj && fs.existsSync(tmpProj)) {
        fs.rmSync(tmpProj, { recursive: true, force: true });
      }
    });

    it('hasProjectMarkers recognizes lowercase claude.md, agents.md, and .claude/CLAUDE.md', () => {
      // 1. claude.md
      const dir1 = path.join(tmpProj, 'p1');
      fs.mkdirSync(dir1, { recursive: true });
      fs.writeFileSync(path.join(dir1, 'claude.md'), '# Claude');
      assert.equal(hasProjectMarkers(dir1), true);

      // 2. agents.md
      const dir2 = path.join(tmpProj, 'p2');
      fs.mkdirSync(dir2, { recursive: true });
      fs.writeFileSync(path.join(dir2, 'agents.md'), '# Agents');
      assert.equal(hasProjectMarkers(dir2), true);

      // 3. .claude/CLAUDE.md
      const dir3 = path.join(tmpProj, 'p3');
      fs.mkdirSync(path.join(dir3, '.claude'), { recursive: true });
      fs.writeFileSync(path.join(dir3, '.claude', 'CLAUDE.md'), '# Claude Nested');
      assert.equal(hasProjectMarkers(dir3), true);

      // 4. Empty dir
      const dir4 = path.join(tmpProj, 'p4');
      fs.mkdirSync(dir4, { recursive: true });
      assert.equal(hasProjectMarkers(dir4), false);
    });

    it('bootstrapProjectContext imports .claude/CLAUDE.md and lowercase agents.md / claude.md without double-importing on case-insensitive filesystems', async () => {
      fs.mkdirSync(path.join(tmpProj, '.claude'), { recursive: true });
      fs.writeFileSync(path.join(tmpProj, '.claude', 'CLAUDE.md'), '# Nested Claude Instructions');
      fs.writeFileSync(path.join(tmpProj, 'agents.md'), '# Agent Instructions');
      fs.writeFileSync(path.join(tmpProj, 'CLAUDE.md'), '# Root Claude Instructions');

      const importCalls = [];
      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/memories/import')) {
          const body = JSON.parse(opts.body);
          importCalls.push({ url, body });
          return { ok: true, status: 200, json: async () => ({ success: true }) };
        }
        if (url.endsWith('/v1/memories/batch')) {
          return { ok: true, status: 200, json: async () => ({ success: true }) };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const res = await bootstrapProjectContext({
        projectDir: tmpProj,
        apiUrl: 'https://mock.memoria.kolivri.com',
        apiKey: 'mem_dev_sample_key',
        fetchImpl: mockFetch,
      });

      assert.equal(res.success, true);
      assert.ok(res.docsImported.includes('.claude/CLAUDE.md'));
      assert.ok(res.docsImported.includes('agents.md'));

      // Case-insensitivity check: root CLAUDE.md is imported exactly once (never duplicated as claude.md)
      const rootClaudeImports = res.docsImported.filter((d) => d.toLowerCase() === 'claude.md');
      assert.equal(rootClaudeImports.length, 1, 'Root CLAUDE.md must be imported exactly once without case-insensitive duplicates');
    });
  });

  describe('connect_account tool & wait support', () => {
    it('sends tool: "opencode" and client_name: "OpenCode" when tool: "opencode" is passed', async () => {
      let capturedPayload = null;

      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/auth/device/start')) {
          capturedPayload = JSON.parse(opts.body);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dev_code_tool_test',
              user_code: 'TOOL-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=TOOL-1234',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return { ok: true, status: 200, json: async () => ({ status: 'pending' }) };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
      });

      const res = await controller.handleConnectAccount({
        action: 'start',
        tool: 'opencode',
        open_browser: false,
      });

      assert.equal(res.status, 'waiting_for_browser');
      assert.ok(capturedPayload);
      assert.equal(capturedPayload.tool, 'opencode');
      assert.equal(capturedPayload.client_name, 'OpenCode');

      controller.close();
    });

    it('resolves immediately upon poll approval when action: "wait" is called', async () => {
      let pollCount = 0;

      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dev_code_wait_test',
              user_code: 'WAIT-5678',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=WAIT-5678',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          pollCount++;
          if (pollCount === 1) {
            return { ok: true, status: 200, json: async () => ({ status: 'pending' }) };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_wait_approved_key_999',
              workspace: 'wait-team',
            }),
          };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
      });

      await controller.handleConnectAccount({
        action: 'start',
        tool: 'opencode',
        open_browser: false,
      });

      const startTime = Date.now();
      const waitRes = await controller.handleConnectAccount({
        action: 'wait',
        wait_timeout_sec: 5,
      });
      const elapsed = Date.now() - startTime;

      assert.equal(waitRes.status, 'connected');
      assert.equal(waitRes.workspace, 'wait-team');
      assert.equal('api_key' in waitRes, false, 'Never expose api_key in wait response');
      assert.ok(elapsed < 2000, `Wait must resolve quickly on approval, elapsed: ${elapsed}ms`);

      controller.close();
    });

    it('connect_account({ action: "start" }) falls back to env.OPENCODE_SESSION_ID', async () => {
      let capturedPayload = null;
      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/auth/device/start')) {
          capturedPayload = JSON.parse(opts.body);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dev_code_env_test',
              user_code: 'ENV-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=ENV-1234',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome, OPENCODE_SESSION_ID: 'ses_open_code_123' },
      });

      const res = await controller.handleConnectAccount({
        action: 'start',
        open_browser: false,
      });

      assert.equal(res.status, 'waiting_for_browser');
      assert.ok(capturedPayload);
      assert.equal(capturedPayload.tool, 'opencode');
      assert.equal(capturedPayload.client_name, 'OpenCode');
      controller.close();
    });

    it('connect_account({ action: "wait" }) handles timeout returning waiting_for_browser', async () => {
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_timeout',
              user_code: 'TIME-0001',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=TIME-0001',
              expires_in: 300,
              interval: 10,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return { ok: true, status: 200, json: async () => ({ status: 'pending' }) };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
      });

      await controller.handleConnectAccount({ action: 'start', open_browser: false });
      const waitRes = await controller.handleConnectAccount({ action: 'wait', wait_timeout_sec: 0.2 });
      assert.equal(waitRes.status, 'waiting_for_browser');
      controller.close();
    });

    it('connect_account({ action: "wait" }) handles denied status immediately', async () => {
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_denied',
              user_code: 'DENY-0001',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=DENY-0001',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return { ok: true, status: 200, json: async () => ({ status: 'denied' }) };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
      });

      await controller.handleConnectAccount({ action: 'start', open_browser: false });
      const waitRes = await controller.handleConnectAccount({ action: 'wait', wait_timeout_sec: 5 });
      assert.equal(waitRes.status, 'denied');
      controller.close();
    });

    it('connect_account({ action: "wait" }) handles expired status immediately', async () => {
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_expired',
              user_code: 'EXPR-0001',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=EXPR-0001',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return { ok: true, status: 200, json: async () => ({ status: 'expired' }) };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
      });

      await controller.handleConnectAccount({ action: 'start', open_browser: false });
      const waitRes = await controller.handleConnectAccount({ action: 'wait', wait_timeout_sec: 5 });
      assert.equal(waitRes.status, 'expired');
      controller.close();
    });

    it('connect_account({ action: "wait" }) resolves cleanly when close() is called', async () => {
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_close',
              user_code: 'CLOS-0001',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=CLOS-0001',
              expires_in: 300,
              interval: 10,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return { ok: true, status: 200, json: async () => ({ status: 'pending' }) };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
      });

      await controller.handleConnectAccount({ action: 'start', open_browser: false });
      const waitPromise = controller.handleConnectAccount({ action: 'wait', wait_timeout_sec: 30 });
      setTimeout(() => controller.close(), 50);
      const waitRes = await waitPromise;
      assert.ok(waitRes);
    });
  });

  describe('detectHostIde', () => {
    it('checks explicitTool first, then environment variables in precedence order', () => {
      // 1. explicitTool
      assert.deepEqual(detectHostIde({}, 'opencode'), { tool: 'opencode', clientName: 'OpenCode' });
      assert.deepEqual(detectHostIde({ CURSOR_TRACE_ID: '1' }, 'vscode'), { tool: 'vscode', clientName: 'VS Code' });

      // 2. OPENCODE_SESSION_ID
      assert.deepEqual(detectHostIde({ OPENCODE_SESSION_ID: 'ses_123' }), { tool: 'opencode', clientName: 'OpenCode' });
      assert.deepEqual(detectHostIde({ OPENCODE: '1' }), { tool: 'opencode', clientName: 'OpenCode' });
      assert.deepEqual(detectHostIde({ OPENCODE_CONFIG_DIR: '/path' }), { tool: 'opencode', clientName: 'OpenCode' });

      // 3. CURSOR_TRACE_ID
      assert.deepEqual(detectHostIde({ CURSOR_TRACE_ID: 'tr_456' }), { tool: 'cursor', clientName: 'Cursor' });

      // 4. CODEX_SANDBOX or CODEX_HOME
      assert.deepEqual(detectHostIde({ CODEX_SANDBOX: '1' }), { tool: 'codex', clientName: 'Codex' });
      assert.deepEqual(detectHostIde({ CODEX_HOME: '/codex' }), { tool: 'codex', clientName: 'Codex' });

      // 5. Default
      assert.deepEqual(detectHostIde({}), { tool: 'claude-code', clientName: 'Claude Code' });
    });
  });

  describe('runConnectHelper', () => {
    it('start and wait auto-detects OPENCODE_SESSION_ID, updates opencode.json (preserving local memoria), writes 0600 config.env, and emits zero secrets', async () => {
      const configDir = path.join(tmpHome, '.config', 'opencode');
      fs.mkdirSync(configDir, { recursive: true });
      const opencodeJsonPath = path.join(configDir, 'opencode.json');
      fs.writeFileSync(
        opencodeJsonPath,
        JSON.stringify(
          {
            $schema: 'https://opencode.ai/config.json',
            mcp: {
              memoria: {
                type: 'remote',
                url: 'http://127.0.0.1:3000/v1/mcp',
              },
            },
          },
          null,
          2
        ) + '\n'
      );

      const mockFetch = async (url, opts) => {
        if (url.endsWith('/v1/auth/device/start')) {
          const body = JSON.parse(opts.body);
          assert.equal(body.tool, 'opencode');
          assert.equal(body.client_name, 'OpenCode');
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_helper_secret_test',
              user_code: 'HELP-9999',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=HELP-9999',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_helper_secret_val_123',
              workspace: 'helper-ws',
            }),
          };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const env = {
        OPENCODE_SESSION_ID: 'ses_auto_detect_99',
        XDG_CONFIG_HOME: path.join(tmpHome, '.config'),
      };

      // 1. Run start
      const startRes = await runConnectHelper(['start'], {
        homeDir: tmpHome,
        env,
        fetchImpl: mockFetch,
        openBrowser: false,
      });

      assert.equal(startRes.status, 'waiting_for_browser');
      assert.equal(startRes.tool, 'opencode');
      assert.equal(startRes.client_name, 'OpenCode');
      assert.equal(startRes.user_code, 'HELP-9999');
      assert.equal('device_code' in startRes, false, 'Never expose device_code in return value');
      assert.equal('api_key' in startRes, false, 'Never expose api_key in return value');

      // Verify .device_auth.json has 0600 mode
      const authPath = path.join(tmpHome, '.memoreal', '.device_auth.json');
      assert.ok(fs.existsSync(authPath));
      const authStat = fs.statSync(authPath);
      assert.equal(authStat.mode & 0o777, 0o600);

      // 2. Run wait
      const waitRes = await runConnectHelper(['wait', '--timeout', '5'], {
        homeDir: tmpHome,
        env,
        fetchImpl: mockFetch,
        pollIntervalMs: 25,
      });

      assert.equal(waitRes.status, 'connected');
      assert.equal(waitRes.tool, 'opencode');
      assert.equal(waitRes.workspace, 'helper-ws');
      assert.equal(waitRes.opencode_configured, true);
      assert.equal('api_key' in waitRes, false, 'Never expose api_key in wait result');

      // Verify .device_auth.json was cleaned up
      assert.equal(fs.existsSync(authPath), false, 'Auth file must be deleted upon approval');

      // Verify 0600 config.env in .memoreal and .memoria
      const memorealEnv = path.join(tmpHome, '.memoreal', 'config.env');
      assert.ok(fs.existsSync(memorealEnv));
      assert.equal(fs.statSync(memorealEnv).mode & 0o777, 0o600);
      const memorealContent = fs.readFileSync(memorealEnv, 'utf8');
      assert.match(memorealContent, /MEMOREAL_API_KEY="mem_dev_helper_secret_val_123"/);

      const memoriaEnv = path.join(tmpHome, '.memoria', 'config.env');
      assert.ok(fs.existsSync(memoriaEnv));
      assert.equal(fs.statSync(memoriaEnv).mode & 0o777, 0o600);

      // Verify opencode.json was updated with remote memoreal while preserving local memoria
      const updatedOpencode = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf8'));
      assert.ok(updatedOpencode.mcp.memoreal);
      assert.equal(updatedOpencode.mcp.memoreal.type, 'remote');
      assert.equal(
        updatedOpencode.mcp.memoreal.headers.Authorization,
        'Bearer mem_dev_helper_secret_val_123'
      );
      assert.ok(updatedOpencode.mcp.memoria);
      assert.equal(updatedOpencode.mcp.memoria.type, 'remote');
      assert.equal(updatedOpencode.mcp.memoria.url, 'http://127.0.0.1:3000/v1/mcp');
    });

    it('malformed opencode.json is NOT overwritten by standalone runConnectHelper wait', async () => {
      const configDir = path.join(tmpHome, '.config', 'opencode');
      fs.mkdirSync(configDir, { recursive: true });
      const opencodeJsonPath = path.join(configDir, 'opencode.json');
      const brokenContent = '{ broken json without closing brace';
      fs.writeFileSync(opencodeJsonPath, brokenContent);

      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_malformed_test',
              user_code: 'MALF-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=MALF-1234',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_malformed_test_key',
              workspace: 'test-org',
            }),
          };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const env = {
        OPENCODE_SESSION_ID: 'ses_1',
        XDG_CONFIG_HOME: path.join(tmpHome, '.config'),
      };

      await runConnectHelper(['start'], {
        homeDir: tmpHome,
        env,
        fetchImpl: mockFetch,
        openBrowser: false,
      });

      const waitRes = await runConnectHelper(['wait', '--timeout', '5'], {
        homeDir: tmpHome,
        env,
        fetchImpl: mockFetch,
        pollIntervalMs: 20,
        forceStandaloneFallback: true,
      });

      assert.equal(waitRes.status, 'connected');
      assert.equal(waitRes.opencode_configured, false);
      assert.equal(fs.readFileSync(opencodeJsonPath, 'utf8'), brokenContent);
    });

    it('standalone runConnectHelper creates opencode.json.bak and config.env.bak (0o600) and preserves type: "local" mcp.memoreal', async () => {
      const configDir = path.join(tmpHome, '.config', 'opencode');
      fs.mkdirSync(configDir, { recursive: true });
      const opencodeJsonPath = path.join(configDir, 'opencode.json');
      const initialOpencode = {
        $schema: 'https://opencode.ai/config.json',
        mcp: {
          memoreal: {
            type: 'local',
            command: ['node', 'dist/index.js'],
            environment: {
              OLD_VAR: 'preserved',
            },
          },
        },
      };
      fs.writeFileSync(opencodeJsonPath, JSON.stringify(initialOpencode, null, 2) + '\n', { mode: 0o600 });

      const memorealDir = path.join(tmpHome, '.memoreal');
      fs.mkdirSync(memorealDir, { recursive: true });
      const existingEnvPath = path.join(memorealDir, 'config.env');
      fs.writeFileSync(existingEnvPath, 'OLD_ENV=1\n', { mode: 0o600 });

      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_backup_test',
              user_code: 'BACK-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=BACK-1234',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_local_preserved_key',
              workspace: 'backup-org',
            }),
          };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const env = {
        OPENCODE_SESSION_ID: 'ses_backup',
        XDG_CONFIG_HOME: path.join(tmpHome, '.config'),
      };

      await runConnectHelper(['start'], {
        homeDir: tmpHome,
        env,
        fetchImpl: mockFetch,
        openBrowser: false,
      });

      const waitRes = await runConnectHelper(['wait', '--timeout', '5'], {
        homeDir: tmpHome,
        env,
        fetchImpl: mockFetch,
        pollIntervalMs: 20,
        forceStandaloneFallback: true,
      });

      assert.equal(waitRes.status, 'connected');

      const opencodeBakPath = `${opencodeJsonPath}.bak`;
      assert.ok(fs.existsSync(opencodeBakPath), 'opencode.json.bak must exist');
      assert.equal(fs.statSync(opencodeBakPath).mode & 0o777, 0o600);

      const envBakPath = `${existingEnvPath}.bak`;
      assert.ok(fs.existsSync(envBakPath), 'config.env.bak must exist');
      assert.equal(fs.statSync(envBakPath).mode & 0o777, 0o600);
      assert.equal(fs.readFileSync(envBakPath, 'utf8'), 'OLD_ENV=1\n');

      const updatedOpencode = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf8'));
      assert.equal(updatedOpencode.mcp.memoreal.type, 'local');
      assert.equal(updatedOpencode.mcp.memoreal.environment.OLD_VAR, 'preserved');
      assert.equal(updatedOpencode.mcp.memoreal.environment.MEMOREAL_API_KEY, 'mem_dev_local_preserved_key');
      assert.equal(updatedOpencode.mcp.memoreal.environment.MEMORIA_API_KEY, 'mem_dev_local_preserved_key');
    });

    it('runConnectHelper start rejects javascript: and file: URLs, uses rundll32 on win32, and survives spawnImpl error', async () => {
      const mockFetchBadUrl = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          device_code: 'dc_bad_url',
          user_code: 'BAD-1234',
          verification_uri: 'javascript:alert(1)',
          verification_uri_complete: 'javascript:alert(1)',
          expires_in: 300,
          interval: 2,
        }),
      });

      await assert.rejects(
        runConnectHelper(['start'], {
          homeDir: tmpHome,
          fetchImpl: mockFetchBadUrl,
          openBrowser: false,
        }),
        /unsafe or missing verification_uri/
      );

      const mockFetchFileUrl = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          device_code: 'dc_file_url',
          user_code: 'FILE-1234',
          verification_uri: 'file:///etc/passwd',
          verification_uri_complete: 'file:///etc/passwd',
          expires_in: 300,
          interval: 2,
        }),
      });

      await assert.rejects(
        runConnectHelper(['start'], {
          homeDir: tmpHome,
          fetchImpl: mockFetchFileUrl,
          openBrowser: false,
        }),
        /unsafe or missing verification_uri/
      );

      const mockFetchBadCompleteUrl = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          device_code: 'dc_bad_complete',
          user_code: 'BAD-5678',
          verification_uri: 'https://memoreal.kolivri.com/connect',
          verification_uri_complete: 'javascript:alert(1)',
          expires_in: 300,
          interval: 2,
        }),
      });

      await assert.rejects(
        runConnectHelper(['start'], {
          homeDir: tmpHome,
          fetchImpl: mockFetchBadCompleteUrl,
          openBrowser: false,
        }),
        /unsafe or missing verification_uri/
      );

      let spawnedCmd = null;
      let spawnedArgs = null;
      const mockSpawnWin = (cmd, args) => {
        spawnedCmd = cmd;
        spawnedArgs = args;
        return { unref() {}, on() {} };
      };

      const mockFetchGood = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          device_code: 'dc_win_good',
          user_code: 'WIN-1234',
          verification_uri: 'https://memoreal.kolivri.com/connect',
          verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=WIN-1234',
          expires_in: 300,
          interval: 2,
        }),
      });

      const winRes = await runConnectHelper(['start'], {
        homeDir: tmpHome,
        fetchImpl: mockFetchGood,
        openBrowser: true,
        platform: 'win32',
        spawnImpl: mockSpawnWin,
      });

      assert.equal(winRes.status, 'waiting_for_browser');
      assert.equal(spawnedCmd, 'rundll32');
      assert.deepEqual(spawnedArgs, ['url.dll,FileProtocolHandler', 'https://memoreal.kolivri.com/connect?code=WIN-1234']);

      const mockSpawnError = () => ({
        unref() {},
        on(evt, handler) {
          if (evt === 'error') {
            setImmediate(() => handler(new Error('spawn xdg-open ENOENT')));
          }
        },
      });

      const dockerRes = await runConnectHelper(['start'], {
        homeDir: tmpHome,
        fetchImpl: mockFetchGood,
        openBrowser: true,
        platform: 'linux',
        spawnImpl: mockSpawnError,
      });
      assert.equal(dockerRes.status, 'waiting_for_browser');
      assert.equal(dockerRes.browser_opened, true);
    });

    it('runConnectHelper wait rejects placeholder/newline api_key, strips secret workspace properties, and status ignores commented keys', async () => {
      const mockFetchPlaceholder = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_placeholder',
              user_code: 'PLCH-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=PLCH-1234',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_your_key_here',
            }),
          };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      await runConnectHelper(['start'], {
        homeDir: tmpHome,
        fetchImpl: mockFetchPlaceholder,
        openBrowser: false,
      });

      await assert.rejects(
        runConnectHelper(['wait', '--timeout', '5'], {
          homeDir: tmpHome,
          fetchImpl: mockFetchPlaceholder,
          pollIntervalMs: 20,
        }),
        /Device authorization returned empty or invalid API key/
      );

      const mockFetchSecretWs = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_secret_ws',
              user_code: 'SECR-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=SECR-1234',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_valid_key_12345',
              workspace: {
                id: 'ws_safe_id',
                name: 'Engineering Team',
                api_key: 'mem_dev_leaked_key_999',
                token: 'secret_token_val',
                auth: 'Bearer token',
                sub: {
                  password: 'pass',
                  safe_field: 'ok',
                  leaked: 'mem_live_leaked_inner_key',
                },
              },
            }),
          };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      await runConnectHelper(['start'], {
        homeDir: tmpHome,
        fetchImpl: mockFetchSecretWs,
        openBrowser: false,
      });

      const waitRes = await runConnectHelper(['wait', '--timeout', '5'], {
        homeDir: tmpHome,
        fetchImpl: mockFetchSecretWs,
        pollIntervalMs: 20,
      });

      assert.equal(waitRes.status, 'connected');
      assert.ok(waitRes.workspace);
      assert.equal(waitRes.workspace.id, 'ws_safe_id');
      assert.equal(waitRes.workspace.name, 'Engineering Team');
      assert.equal('api_key' in waitRes.workspace, false, 'api_key must be stripped from workspace');
      assert.equal('token' in waitRes.workspace, false, 'token must be stripped from workspace');
      assert.equal('auth' in waitRes.workspace, false, 'auth must be stripped from workspace');
      assert.equal(waitRes.workspace.sub.safe_field, 'ok');
      assert.equal('password' in waitRes.workspace.sub, false, 'password must be stripped from sub');
      assert.equal('leaked' in waitRes.workspace.sub, false, 'leaked mem_ key must be stripped from sub');

      const memorealDir = path.join(tmpHome, '.memoreal');
      const memoriaDir = path.join(tmpHome, '.memoria');
      fs.mkdirSync(memorealDir, { recursive: true });
      fs.mkdirSync(memoriaDir, { recursive: true });
      fs.writeFileSync(
        path.join(memorealDir, 'config.env'),
        '# MEMOREAL_API_KEY=mem_dev_your_key_here\n# export MEMORIA_API_KEY=mem_dev_your_key_here\n'
      );
      fs.writeFileSync(
        path.join(memoriaDir, 'config.env'),
        '# MEMOREAL_API_KEY=mem_dev_your_key_here\n# export MEMORIA_API_KEY=mem_dev_your_key_here\n'
      );

      const statusRes = await runConnectHelper(['status'], {
        homeDir: tmpHome,
      });
      assert.equal(statusRes.status, 'not_started', 'status must be not_started when config.env only contains comments/placeholders');
    });
  });

  describe('detectCliHostIde', () => {
    it('returns explicit tool with default label when provided', () => {
      assert.deepEqual(detectCliHostIde({}, 'opencode'), { slug: 'opencode', label: 'OpenCode' });
      assert.deepEqual(detectCliHostIde({}, 'Cursor'), { slug: 'cursor', label: 'Cursor' });
      assert.deepEqual(detectCliHostIde({}, 'Claude Code'), { slug: 'claude-code', label: 'Claude Code' });
      assert.deepEqual(detectCliHostIde({}, 'VS Code'), { slug: 'vscode', label: 'VS Code' });
      assert.deepEqual(detectCliHostIde({}, 'windsurf'), { slug: 'windsurf', label: 'Windsurf' });
      assert.deepEqual(detectCliHostIde({}, 'codex'), { slug: 'codex', label: 'Codex' });
      assert.deepEqual(detectCliHostIde({}, 'custom-agent'), { slug: '', label: 'Memoreal CLI' });
    });

    it('resolves label from HARNESS_REGISTRY for tools not in defaultLabelByTool', () => {
      assert.deepEqual(detectCliHostIde({}, 'gemini'), { slug: 'gemini', label: 'Gemini CLI' });
      assert.deepEqual(detectCliHostIde({}, 'cline'), { slug: 'cline', label: 'Cline' });
    });

    it('detects host IDE from environment in priority order', () => {
      assert.deepEqual(detectCliHostIde({ OPENCODE_SESSION_ID: 'ses_123' }), { slug: 'opencode', label: 'OpenCode' });
      assert.deepEqual(detectCliHostIde({ OPENCODE: '1' }), { slug: 'opencode', label: 'OpenCode' });
      assert.deepEqual(detectCliHostIde({ OPENCODE_CONFIG_DIR: '/dir' }), { slug: 'opencode', label: 'OpenCode' });
      assert.deepEqual(detectCliHostIde({ CURSOR_TRACE_ID: 'tr_123' }), { slug: 'cursor', label: 'Cursor' });
      assert.deepEqual(detectCliHostIde({ CODEX_SANDBOX: '1' }), { slug: 'codex', label: 'Codex' });
      assert.deepEqual(detectCliHostIde({ CODEX_HOME: '/codex' }), { slug: 'codex', label: 'Codex' });
      assert.deepEqual(detectCliHostIde({ CLAUDECODE: '1' }), { slug: 'claude-code', label: 'Claude Code' });
      assert.deepEqual(detectCliHostIde({ CLAUDE_CODE_ENTRYPOINT: '/path' }), { slug: 'claude-code', label: 'Claude Code' });
      assert.deepEqual(detectCliHostIde({ WINDSURF_PID: '1234' }), { slug: 'windsurf', label: 'Windsurf' });
      assert.deepEqual(detectCliHostIde({ CODEIUM_EDITOR_APP_ROOT: '/app' }), { slug: 'windsurf', label: 'Windsurf' });
      assert.deepEqual(detectCliHostIde({ TERM_PROGRAM: 'vscode' }), { slug: 'vscode', label: 'VS Code' });
      assert.deepEqual(detectCliHostIde({}), { slug: '', label: 'Memoreal CLI' });
    });
  });

  describe('ensurePendingConnect', () => {
    it('returns null if local-only mode or existing API key is present', async () => {
      const controllerLocal = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        isLocalOnly: true,
      });
      assert.equal(await controllerLocal.ensurePendingConnect(), null);
      controllerLocal.close();

      const controllerWithKey = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => 'mem_dev_already_present_key',
        isLocalOnly: false,
      });
      assert.equal(await controllerWithKey.ensurePendingConnect(), null);
      controllerWithKey.close();
    });

    it('single-flight deduplicates concurrent calls and returns cached pending connect', async () => {
      let startCalls = 0;
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          startCalls++;
          await new Promise((r) => setTimeout(r, 50));
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_single_flight_test',
              user_code: 'FLIGHT-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=FLIGHT-1234',
              expires_in: 300,
              interval: 0.1,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return { ok: true, status: 200, json: async () => ({ status: 'pending' }) };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome, MEMOREAL_NO_BROWSER: '1' },
      });

      // 3 concurrent calls
      const [res1, res2, res3] = await Promise.all([
        controller.ensurePendingConnect({ openBrowser: false }),
        controller.ensurePendingConnect({ openBrowser: false }),
        controller.ensurePendingConnect({ openBrowser: false }),
      ]);

      assert.equal(startCalls, 1, 'Exactly one start call must be dispatched');
      assert.ok(res1);
      assert.equal(res1.user_code, 'FLIGHT-1234');
      assert.equal(res2.user_code, 'FLIGHT-1234');
      assert.equal(res3.user_code, 'FLIGHT-1234');

      // Subsequent call while still waiting_for_browser returns reused: true with 0 new network calls
      const resSubsequent = await controller.ensurePendingConnect({ openBrowser: false });
      assert.equal(startCalls, 1, 'No new network call should be made');
      assert.equal(resSubsequent.user_code, 'FLIGHT-1234');
      assert.equal(resSubsequent.reused, true);

      controller.close();
    });

    it('gracefully returns null on start failure or network timeout', async () => {
      const mockFetchFail = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          return {
            ok: false,
            status: 503,
            statusText: 'Service Unavailable',
            text: async () => 'Outage',
          };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetchFail,
        homeDir: tmpHome,
        env: { MEMOREAL_HOME: tmpHome },
      });

      const res = await controller.ensurePendingConnect({ openBrowser: false });
      assert.equal(res, null);
      controller.close();
    });

    it('ensurePendingConnect followed by handleConnectAccount({ action: "start" }) reuses the single /v1/auth/device/start code and spawns browser once, while a 2nd explicit action: "start" starts a fresh code', async () => {
      let startCalls = 0;
      const spawnedBrowsers = [];
      const mockSpawn = (cmd, args) => {
        spawnedBrowsers.push({ cmd, args });
        return { on: () => {}, unref: () => {} };
      };
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          startCalls++;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: `dc_reuse_${startCalls}`,
              user_code: `CODE-${startCalls}`,
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: `https://memoreal.kolivri.com/connect?code=CODE-${startCalls}`,
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return { ok: true, status: 200, json: async () => ({ status: 'pending' }) };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        spawnImpl: mockSpawn,
        env: { MEMOREAL_HOME: tmpHome },
      });

      // 1. ensurePendingConnect auto-starts pairing
      const autoRes = await controller.ensurePendingConnect({ openBrowser: true });
      assert.ok(autoRes);
      assert.equal(autoRes.user_code, 'CODE-1');
      assert.equal(startCalls, 1);
      assert.equal(spawnedBrowsers.length, 1);

      // 2. handleConnectAccount({ action: 'start' }) reuses CODE-1 without a 2nd start request or 2nd browser tab
      const reuseRes = await controller.handleConnectAccount({ action: 'start', open_browser: true });
      assert.equal(reuseRes.status, 'waiting_for_browser');
      assert.equal(reuseRes.user_code, 'CODE-1');
      assert.equal(startCalls, 1, 'Must reuse the single /v1/auth/device/start code');
      assert.equal(spawnedBrowsers.length, 1, 'Must spawn browser only once');

      // 3. A 2nd explicit action: 'start' starts a fresh code
      const freshRes = await controller.handleConnectAccount({ action: 'start', open_browser: true });
      assert.equal(freshRes.status, 'waiting_for_browser');
      assert.equal(freshRes.user_code, 'CODE-2');
      assert.equal(startCalls, 2);
      assert.equal(spawnedBrowsers.length, 2);

      controller.close();
    });

    it('ensurePendingConnect: if already approved before the 1st explicit action: "start", returns connected', async () => {
      let startCalls = 0;
      let savedKey = '';
      const mockFetch = async (url) => {
        if (url.endsWith('/v1/auth/device/start')) {
          startCalls++;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              device_code: 'dc_approved_reuse',
              user_code: 'APPR-1234',
              verification_uri: 'https://memoreal.kolivri.com/connect',
              verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=APPR-1234',
              expires_in: 300,
              interval: 0.05,
            }),
          };
        }
        if (url.endsWith('/v1/auth/device/poll')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'approved',
              api_key: 'mem_dev_preapproved_key_777',
              workspace: 'preapproved-ws',
            }),
          };
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => savedKey,
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        onApproved: (data) => {
          savedKey = data.apiKey;
        },
        env: { MEMOREAL_HOME: tmpHome, MEMOREAL_NO_BROWSER: '1' },
      });

      await controller.ensurePendingConnect({ openBrowser: false });
      assert.equal(startCalls, 1);

      // Wait for poll approval
      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(savedKey, 'mem_dev_preapproved_key_777');

      // 1st explicit action: 'start' after approval returns connected
      const startRes = await controller.handleConnectAccount({ action: 'start' });
      assert.equal(startRes.status, 'connected');
      assert.equal(startRes.workspace, 'preapproved-ws');
      assert.match(startRes.message, /zero IDE restart/);
      assert.equal(startCalls, 1, 'Must not make extra /v1/auth/device/start call');

      controller.close();
    });

    it('ensurePendingConnect({ startTimeoutMs: 40 }) against slow 200ms start aborts via AbortSignal, returns null, leaves status: not_started, and spawns 0 browsers', async () => {
      let browserSpawned = false;
      const mockSpawn = () => {
        browserSpawned = true;
        return { on: () => {}, unref: () => {} };
      };
      let fetchStarted = false;
      let signalAborted = false;
      const mockFetch = async (url, init) => {
        if (url.endsWith('/v1/auth/device/start')) {
          fetchStarted = true;
          return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              resolve({
                ok: true,
                status: 200,
                json: async () => ({
                  device_code: 'dc_slow',
                  user_code: 'SLOW-1234',
                  verification_uri: 'https://memoreal.kolivri.com/connect',
                  verification_uri_complete: 'https://memoreal.kolivri.com/connect?code=SLOW-1234',
                  expires_in: 300,
                  interval: 0.05,
                }),
              });
            }, 200);
            if (init?.signal) {
              init.signal.addEventListener('abort', () => {
                signalAborted = true;
                clearTimeout(timer);
                const err = new Error('The operation was aborted');
                err.name = 'AbortError';
                reject(err);
              });
            }
          });
        }
        throw new Error(`Unexpected fetch ${url}`);
      };

      const controller = createConnectWizardController({
        getApiUrl: () => 'https://mock.memoria.kolivri.com',
        getExistingApiKey: () => '',
        fetchImpl: mockFetch,
        homeDir: tmpHome,
        spawnImpl: mockSpawn,
        env: { MEMOREAL_HOME: tmpHome },
      });

      const res = await controller.ensurePendingConnect({ openBrowser: true, startTimeoutMs: 40 });
      assert.equal(res, null);
      assert.equal(fetchStarted, true);

      // Wait 250ms for slow fetch to complete
      await new Promise((resolve) => setTimeout(resolve, 250));

      assert.equal(signalAborted, true, 'AbortSignal must have aborted the slow fetch');
      assert.equal(browserSpawned, false, 'Zero browsers should be spawned even after 250ms');

      const status = await controller.handleConnectAccount({ action: 'status' });
      assert.equal(status.status, 'not_started', 'State status must remain not_started');

      controller.close();
    });
  });

  describe('shouldAutoLaunchCliWizard', () => {
    it('returns true for setup subcommands', () => {
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['setup'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['login'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['init'] }), true);
    });

    it('returns false for audit, pr-guard, stdio, serve, help, and version subcommands', () => {
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['audit'] }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['pr-guard'] }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['stdio'] }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['serve'] }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--help'] }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['-h'] }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['help'] }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--version'] }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['-v'] }), false);
    });

    it('returns true for setup flags', () => {
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--browser'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--no-browser'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--no-bootstrap'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--bootstrap'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--local'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--cloud'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--key', 'mem_dev_123'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--tool', 'cursor'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--api-url', 'http://127.0.0.1:4000'] }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: ['--url=http://127.0.0.1:4000'] }), true);
    });

    it('returns true for empty argv only in interactive TTY and not in CI or forced stdio', () => {
      assert.equal(shouldAutoLaunchCliWizard({ argv: [], stdinIsTTY: true, stdoutIsTTY: true, env: {} }), true);
      assert.equal(shouldAutoLaunchCliWizard({ argv: [], stdinIsTTY: false, stdoutIsTTY: true, env: {} }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: [], stdinIsTTY: true, stdoutIsTTY: false, env: {} }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: [], stdinIsTTY: false, stdoutIsTTY: false, env: {} }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: [], stdinIsTTY: true, stdoutIsTTY: true, env: { CI: 'true' } }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: [], stdinIsTTY: true, stdoutIsTTY: true, env: { CI: '1' } }), false);
      assert.equal(shouldAutoLaunchCliWizard({ argv: [], stdinIsTTY: true, stdoutIsTTY: true, env: { MEMOREAL_FORCE_STDIO: '1' } }), false);
    });
  });

  describe('shouldAutoStartDevicePair', () => {
    it('honors MEMOREAL_AUTO_PAIR and MEMOREAL_DISABLE_AUTO_PAIR', () => {
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: 'cursor', env: { MEMOREAL_AUTO_PAIR: '0' } }), false);
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: 'cursor', env: { MEMOREAL_AUTO_PAIR: 'false' } }), false);
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: 'cursor', env: { MEMOREAL_DISABLE_AUTO_PAIR: '1' } }), false);
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: 'cursor', env: { MEMOREAL_AUTO_PAIR: '1' } }), true);
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: 'cursor', env: { MEMOREAL_AUTO_PAIR: 'true' } }), true);
    });

    it('returns false when connectedClientName is empty', () => {
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: '', env: {} }), false);
    });

    it('guards remote URLs in NODE_TEST_CONTEXT while allowing localhost and 127.0.0.1', () => {
      const testEnv = { NODE_TEST_CONTEXT: '1' };
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: 'cursor', apiUrl: 'https://memoreal.kolivri.com', env: testEnv }), false);
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: 'cursor', apiUrl: 'http://127.0.0.1:8080/v1/mcp', env: testEnv }), true);
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: 'cursor', apiUrl: 'http://localhost:3000', env: testEnv }), true);
    });

    it('returns true in non-test environment for any valid connected client', () => {
      assert.equal(shouldAutoStartDevicePair({ connectedClientName: 'cursor', apiUrl: 'https://memoreal.kolivri.com', env: {} }), true);
    });
  });
});
