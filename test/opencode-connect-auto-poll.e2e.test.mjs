import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import child_process from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function createRpcClient(child) {
  let seq = 1;
  const pending = new Map();
  const rl = readline.createInterface({ input: child.stdout });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      if (msg && msg.id !== undefined && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        } else {
          resolve(msg.result);
        }
      }
    } catch {}
  });

  return {
    send(method, params) {
      const id = seq++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    },
    close() {
      rl.close();
    },
  };
}

describe('OpenCode /memoreal-connect auto-poll & opencode.json hot-reload E2E', () => {
  let server;
  let serverUrl;
  let scenario1StartBody = null;
  let scenario1Approved = false;
  let scenario2StartBody = null;
  let scenario2Approved = false;
  let lastMcpAuthHeader = null;
  let lastMcpRpcBody = null;

  before(async () => {
    server = http.createServer((req, res) => {
      const parsedUrl = new URL(req.url, serverUrl || 'http://127.0.0.1');
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const bodyText = Buffer.concat(chunks).toString('utf8');
        let body = {};
        if (bodyText) {
          try {
            body = JSON.parse(bodyText);
          } catch {}
        }

        if (req.method === 'POST' && parsedUrl.pathname === '/v1/auth/device/start') {
          const isScenario2 =
            body.client_name === 'opencode' || (body.tool === 'opencode' && scenario1StartBody);
          if (!scenario1StartBody) {
            scenario1StartBody = body;
          } else {
            scenario2StartBody = body;
          }

          const deviceCode = isScenario2 ? 'dev_code_stdio_opencode' : 'dev_code_helper_opencode';
          const userCode = isScenario2 ? 'STDIO-9999' : 'OPEN-1234';
          const verifyUri = `${serverUrl}/verify`;
          const verifyComplete = `${serverUrl}/verify?tool=opencode&user_code=${userCode}`;

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              device_code: deviceCode,
              user_code: userCode,
              verification_uri: verifyUri,
              verification_uri_complete: verifyComplete,
              expires_in: 300,
              interval: 0.1,
            })
          );
          return;
        }

        if (req.method === 'POST' && parsedUrl.pathname === '/v1/auth/device/poll') {
          const isScenario2 = body.device_code === 'dev_code_stdio_opencode';
          const isApproved = isScenario2 ? scenario2Approved : scenario1Approved;

          if (isApproved) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                status: 'approved',
                api_key: 'mem_dev_opencode_paired_key',
                workspace: {
                  id: 'ws_opencode_test',
                  name: 'OpenCode Workspace',
                },
              })
            );
          } else {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'waiting_for_browser' }));
          }
          return;
        }

        if (req.method === 'POST' && parsedUrl.pathname === '/v1/mcp') {
          lastMcpAuthHeader = req.headers.authorization || null;
          lastMcpRpcBody = body;

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: body?.id ?? 1,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      id: 'mem_e2e_record_001',
                      content: body?.params?.arguments?.content || 'stored',
                      status: 'encoded',
                    }),
                  },
                ],
              },
            })
          );
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
      });
    });

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        serverUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(() => {
    if (server) {
      server.close();
    }
  });

  test('Scenario 1: OpenCode Remote HTTP Install -> Helper start + wait subprocesses', async () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-opencode-e2e-sc1-'));

    try {
      const opencodeDir = path.join(tmpHome, '.config', 'opencode');
      fs.mkdirSync(opencodeDir, { recursive: true });
      const opencodeJsonPath = path.join(opencodeDir, 'opencode.json');

      const initialOpencodeConfig = {
        $schema: 'https://opencode.ai/config.json',
        mcp: {
          memoria: {
            type: 'remote',
            url: 'http://localhost:3000/v1/mcp',
          },
        },
      };
      fs.writeFileSync(opencodeJsonPath, JSON.stringify(initialOpencodeConfig, null, 2) + '\n', {
        mode: 0o600,
      });

      const cleanBaseEnv = { ...process.env };
      delete cleanBaseEnv.HTTP_PROXY;
      delete cleanBaseEnv.HTTPS_PROXY;
      delete cleanBaseEnv.ALL_PROXY;
      delete cleanBaseEnv.http_proxy;
      delete cleanBaseEnv.https_proxy;
      delete cleanBaseEnv.all_proxy;
      cleanBaseEnv.NO_PROXY = '127.0.0.1,localhost';
      cleanBaseEnv.no_proxy = '127.0.0.1,localhost';

      const installEnv = {
        ...cleanBaseEnv,
        HOME: tmpHome,
        XDG_CONFIG_HOME: path.join(tmpHome, '.config'),
        OPENCODE_SESSION_ID: 'ses_opencode_e2e',
        MEMOREAL_API_URL: serverUrl,
        MEMORIA_API_URL: serverUrl,
        MEMOREAL_URL: `${serverUrl}/v1/mcp`,
        MEMORIA_URL: `${serverUrl}/v1/mcp`,
        MEMOREAL_NONINTERACTIVE: '1',
        MEMORIA_NONINTERACTIVE: '1',
        MEMOREAL_SKIP_CLAUDE_CLI: '1',
        MEMORIA_SKIP_CLAUDE_CLI: '1',
      };

      // Pre-seed stale legacy memoria-* commands and skills to verify active cleanup by install.sh
      const staleOpencodeCmd1 = path.join(tmpHome, '.config', 'opencode', 'commands', 'memoria-connect.md');
      const staleOpencodeCmd2 = path.join(tmpHome, '.config', 'opencode', 'commands', 'memoria-doctor.md');
      const staleClaudeCmd = path.join(tmpHome, '.claude', 'commands', 'memoria-connect.md');
      const staleAgentSkill = path.join(tmpHome, '.agents', 'skills', 'source-command-memoria-doctor', 'SKILL.md');

      fs.mkdirSync(path.dirname(staleOpencodeCmd1), { recursive: true });
      fs.writeFileSync(staleOpencodeCmd1, '# Stale memoria-connect\n');
      fs.writeFileSync(staleOpencodeCmd2, '# Stale memoria-doctor\n');

      fs.mkdirSync(path.dirname(staleClaudeCmd), { recursive: true });
      fs.writeFileSync(staleClaudeCmd, '# Stale claude memoria-connect\n');

      fs.mkdirSync(path.dirname(staleAgentSkill), { recursive: true });
      fs.writeFileSync(staleAgentSkill, '# Stale agent skill\n');

      assert.ok(fs.existsSync(staleOpencodeCmd1));
      assert.ok(fs.existsSync(staleOpencodeCmd2));
      assert.ok(fs.existsSync(staleClaudeCmd));
      assert.ok(fs.existsSync(staleAgentSkill));

      child_process.execFileSync('bash', ['install.sh'], {
        cwd: REPO_ROOT,
        env: installEnv,
        stdio: 'pipe',
      });

      // Assert all four stale memoria-* artifacts were actively cleaned up by install.sh
      assert.equal(fs.existsSync(staleOpencodeCmd1), false, 'stale memoria-connect.md in opencode commands must be removed');
      assert.equal(fs.existsSync(staleOpencodeCmd2), false, 'stale memoria-doctor.md in opencode commands must be removed');
      assert.equal(fs.existsSync(staleClaudeCmd), false, 'stale memoria-connect.md in claude commands must be removed');
      assert.equal(fs.existsSync(staleAgentSkill), false, 'stale source-command-memoria-doctor/SKILL.md must be removed');
      assert.equal(fs.existsSync(path.dirname(staleAgentSkill)), false, 'stale source-command-memoria-doctor dir must be removed');

      // Assert .config/opencode/commands/memoreal-connect.md exists and contains valid skill definition
      const memorealConnectCmd = path.join(tmpHome, '.config', 'opencode', 'commands', 'memoreal-connect.md');
      assert.ok(fs.existsSync(memorealConnectCmd), 'memoreal-connect.md must exist in opencode commands');
      const memorealConnectContent = fs.readFileSync(memorealConnectCmd, 'utf8');
      assert.match(memorealConnectContent, /connect_account/);
      assert.match(memorealConnectContent, /memoreal-connect/);

      const helperPath = path.join(opencodeDir, 'bin', 'memoreal-connect-helper.mjs');
      assert.ok(fs.existsSync(helperPath), 'memoreal-connect-helper.mjs must be installed in opencode/bin');

      const startChild = child_process.spawn(
        process.execPath,
        [helperPath, 'start', '--no-browser'],
        {
          env: installEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );

      let startStdout = '';
      let startStderr = '';
      startChild.stdout.on('data', (d) => {
        startStdout += d.toString('utf8');
      });
      startChild.stderr.on('data', (d) => {
        startStderr += d.toString('utf8');
      });

      const startExitCode = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          startChild.kill();
          reject(new Error(`helper start timed out after 5s; stdout: ${startStdout}, stderr: ${startStderr}`));
        }, 5000);
        startChild.on('close', (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });

      assert.equal(startExitCode, 0, `helper start must exit with 0; stderr: ${startStderr}`);

      const startJson = JSON.parse(startStdout);

      assert.equal(scenario1StartBody?.tool, 'opencode');
      assert.equal(scenario1StartBody?.client_name, 'OpenCode');
      assert.equal(startJson.status, 'waiting_for_browser');
      assert.equal(startJson.tool, 'opencode');
      assert.equal(startJson.client_name, 'OpenCode');
      assert.ok(
        startJson.verification_uri_complete.includes('tool=opencode'),
        'verification_uri_complete must include tool=opencode'
      );
      assert.equal(startJson.device_code, undefined, 'stdout JSON must not include device_code');
      assert.equal(
        startStdout.includes('device_code'),
        false,
        'stdout must contain zero device_code string'
      );

      const startTime = Date.now();
      scenario1Approved = false;

      const approveTimer = setTimeout(() => {
        scenario1Approved = true;
      }, 250);
      approveTimer.unref();

      const waitChild = child_process.spawn(
        process.execPath,
        [helperPath, 'wait', '--timeout', '15'],
        {
          env: installEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );

      let waitStdout = '';
      let waitStderr = '';
      waitChild.stdout.on('data', (d) => {
        waitStdout += d.toString('utf8');
      });
      waitChild.stderr.on('data', (d) => {
        waitStderr += d.toString('utf8');
      });

      const waitExitCode = await new Promise((resolve) => waitChild.on('close', resolve));
      const elapsed = Date.now() - startTime;

      assert.equal(waitExitCode, 0, `wait helper must exit with 0; stderr: ${waitStderr}`);
      assert.ok(elapsed < 3000, `wait helper must complete in < 3s, took ${elapsed}ms`);

      const waitJson = JSON.parse(waitStdout);
      assert.equal(waitJson.status, 'connected');
      assert.equal(waitJson.tool, 'opencode');
      assert.equal(waitJson.opencode_configured, true);

      const configEnvPath = path.join(tmpHome, '.memoreal', 'config.env');
      assert.ok(fs.existsSync(configEnvPath), 'config.env must exist in ~/.memoreal');
      const cfgStat = fs.statSync(configEnvPath);
      assert.equal(cfgStat.mode & 0o777, 0o600, 'config.env must have 0600 permissions');

      const updatedOpencode = JSON.parse(fs.readFileSync(opencodeJsonPath, 'utf8'));
      assert.equal(
        updatedOpencode.mcp?.memoreal?.headers?.Authorization,
        'Bearer mem_dev_opencode_paired_key',
        'mcp.memoreal Authorization header must be set to Bearer mem_dev_opencode_paired_key'
      );
      assert.equal(
        updatedOpencode.mcp?.memoria?.url,
        'http://localhost:3000/v1/mcp',
        'local mcp.memoria entry must be preserved untouched'
      );

      assert.equal(
        waitStdout.includes('mem_dev_'),
        false,
        'wait stdout must not contain secret mem_dev_ string'
      );
      assert.equal(
        waitStderr.includes('mem_dev_'),
        false,
        'wait stderr must not contain secret mem_dev_ string'
      );
    } finally {
      try {
        fs.rmSync(tmpHome, { recursive: true, force: true });
      } catch {}
    }
  });

  test('Scenario 2: Stdio MCP connect_account start -> wait E2E with runtime paired auth', async () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-opencode-e2e-sc2-'));

    let serverProc = null;
    let rpc = null;

    try {
      const serverScript = path.join(REPO_ROOT, 'src', 'server.mjs');
      const cleanBaseEnv = { ...process.env };
      delete cleanBaseEnv.HTTP_PROXY;
      delete cleanBaseEnv.HTTPS_PROXY;
      delete cleanBaseEnv.ALL_PROXY;
      delete cleanBaseEnv.http_proxy;
      delete cleanBaseEnv.https_proxy;
      delete cleanBaseEnv.all_proxy;
      cleanBaseEnv.NO_PROXY = '127.0.0.1,localhost';
      cleanBaseEnv.no_proxy = '127.0.0.1,localhost';

      const stdioEnv = {
        ...cleanBaseEnv,
        HOME: tmpHome,
        XDG_CONFIG_HOME: path.join(tmpHome, '.config'),
        OPENCODE_SESSION_ID: 'ses_opencode_stdio',
        MEMOREAL_API_URL: serverUrl,
        MEMORIA_API_URL: serverUrl,
        MEMOREAL_URL: `${serverUrl}/v1/mcp`,
        MEMORIA_URL: `${serverUrl}/v1/mcp`,
        MEMOREAL_LOCAL_ONLY: '0',
        MEMORIA_LOCAL_ONLY: '0',
        MEMOREAL_NO_BROWSER: '1',
      };

      serverProc = child_process.spawn(process.execPath, [serverScript], {
        env: stdioEnv,
        cwd: REPO_ROOT,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      rpc = createRpcClient(serverProc);

      const initResult = await rpc.send('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: {
          name: 'opencode',
          version: '2.4.4',
        },
      });
      assert.equal(initResult?.serverInfo?.name, '@kolivri/memoreal-mcp');

      const startCall = await rpc.send('tools/call', {
        name: 'connect_account',
        arguments: {
          action: 'start',
          open_browser: false,
        },
      });

      assert.equal(startCall?.isError, false);
      assert.equal(startCall?.structuredContent?.status, 'waiting_for_browser');
      assert.ok(scenario2StartBody, 'Cloud server must receive start request for Scenario 2');
      assert.equal(scenario2StartBody?.tool, 'opencode');
      assert.ok(/opencode/i.test(scenario2StartBody?.client_name));

      scenario2Approved = false;
      const approveTimer = setTimeout(() => {
        scenario2Approved = true;
      }, 200);
      approveTimer.unref();

      const waitCall = await rpc.send('tools/call', {
        name: 'connect_account',
        arguments: {
          action: 'wait',
          wait_timeout_sec: 10,
        },
      });

      assert.equal(waitCall?.isError, false);
      assert.equal(
        waitCall?.structuredContent?.status,
        'connected',
        `Expected status: connected, got: ${JSON.stringify(waitCall?.structuredContent)}`
      );

      lastMcpAuthHeader = null;
      lastMcpRpcBody = null;

      const encodeCall = await rpc.send('tools/call', {
        name: 'encode_memory',
        arguments: {
          content: 'OpenCode auto-poll paired memory record',
          namespace: 'opencode-e2e',
        },
      });

      assert.equal(encodeCall?.isError, false, `encode_memory returned error: ${JSON.stringify(encodeCall)}`);
      assert.equal(
        lastMcpAuthHeader,
        'Bearer mem_dev_opencode_paired_key',
        'subsequent encode_memory call must send Bearer mem_dev_opencode_paired_key auth header'
      );
      assert.equal(
        lastMcpRpcBody?.params?.arguments?.content,
        'OpenCode auto-poll paired memory record'
      );
    } finally {
      if (rpc) {
        rpc.close();
      }
      if (serverProc) {
        serverProc.stdin.end();
        serverProc.kill();
      }
      try {
        fs.rmSync(tmpHome, { recursive: true, force: true });
      } catch {}
    }
  });
});
