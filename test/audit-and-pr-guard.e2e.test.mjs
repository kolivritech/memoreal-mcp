import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SERVER_MJS = path.join(ROOT_DIR, 'src', 'server.mjs');
const PR_GUARD_BIN = path.join(ROOT_DIR, 'bin', 'memoreal-pr-guard.mjs');

function runPrGuardDirect(args = [], options = {}) {
  if (process.platform !== 'win32') {
    return execFileAsync(PR_GUARD_BIN, args, options);
  }
  return execFileAsync(process.execPath, [PR_GUARD_BIN, ...args], options);
}

test('CLI --help documents audit and pr-guard subcommands', () => {
  const res = spawnSync(process.execPath, [SERVER_MJS, '--help'], {
    encoding: 'utf8',
    cwd: ROOT_DIR,
  });
  assert.equal(res.status, 0);
  assert.ok(res.stdout.includes('audit [--json] [dir]'));
  assert.ok(res.stdout.includes('pr-guard'));
});

test('memoreal-mcp audit runs end-to-end against fixture directory', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-fixture-'));
  try {
    fs.writeFileSync(
      path.join(tempDir, 'CLAUDE.md'),
      '# Project Guidelines\nAlways use TypeScript.\nNever use any.\nPostgres 14 is required.\n'
    );
    fs.writeFileSync(
      path.join(tempDir, '.cursorrules'),
      '# Cursor Rules\nPostgres 16 is recommended.\nTODO: clean up old rules.\n'
    );

    // 1. JSON mode
    const jsonRes = spawnSync(
      process.execPath,
      [SERVER_MJS, 'audit', '--json', tempDir],
      { encoding: 'utf8', cwd: ROOT_DIR }
    );
    assert.equal(jsonRes.status, 0, `JSON audit failed: ${jsonRes.stderr}`);
    const report = JSON.parse(jsonRes.stdout);
    assert.equal(typeof report.compactionSurvivalScore, 'number');
    assert.equal(typeof report.grade, 'string');
    assert.equal(typeof report.totalTokensPerTurn, 'number');
    assert.equal(report.hasMemorealConfigured, false);
    assert.ok(Array.isArray(report.filesFound));
    assert.equal(report.filesFound.length, 2);
    assert.ok(Array.isArray(report.contradictions));
    assert.ok(
      report.contradictions.some(
        (c) => c.includes('Postgres') || c.includes('PostgreSQL')
      )
    );
    assert.ok(report.staleMarkers >= 1);

    // 2. Human terminal scorecard mode
    const textRes = spawnSync(
      process.execPath,
      [SERVER_MJS, 'audit', tempDir],
      { encoding: 'utf8', cwd: ROOT_DIR }
    );
    assert.equal(textRes.status, 0, `Text audit failed: ${textRes.stderr}`);
    assert.ok(textRes.stdout.includes('AGENT AMNESIA & RULE-ROT AUDIT SCORECARD'));
    assert.ok(textRes.stdout.includes('Compaction Survival Score'));
    assert.ok(textRes.stdout.includes('Contradictions'));
    assert.ok(textRes.stdout.includes('Fix in 15s -> npx -y @kolivri/memoreal-mcp setup'));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('memoreal-pr-guard subprocess creates comment on run 1 and updates on run 2 against mock server', async () => {
  const comments = [];
  let postCount = 0;
  let patchCount = 0;
  let mcpCallCount = 0;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);

    // Mock Memoreal MCP endpoint (/v1/mcp)
    if (url.pathname === '/v1/mcp' && req.method === 'POST') {
      let bodyStr = '';
      req.on('data', (c) => {
        bodyStr += c;
      });
      req.on('end', () => {
        mcpCallCount++;
        let parsed = {};
        try {
          parsed = JSON.parse(bodyStr);
        } catch {}

        const toolName = parsed?.params?.name;
        if (toolName === 'diff_risk') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed?.id ?? 1,
              result: {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      summary: 'Mock cloud risk analysis: acceptable blast radius',
                      riskScore: 20,
                    }),
                  },
                ],
              },
            })
          );
          return;
        }

        if (toolName === 'recall_memories') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: parsed?.id ?? 2,
              result: {
                results: [
                  {
                    memory: {
                      content: 'Architecture Rule: Validate boundary inputs',
                    },
                  },
                ],
              },
            })
          );
          return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: parsed?.id ?? 0,
            result: {},
          })
        );
      });
      return;
    }

    // Mock GitHub List comments: GET /repos/acme/demo/issues/42/comments
    if (
      url.pathname === '/repos/acme/demo/issues/42/comments' &&
      req.method === 'GET'
    ) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(comments));
      return;
    }

    // Mock GitHub Create comment: POST /repos/acme/demo/issues/42/comments
    if (
      url.pathname === '/repos/acme/demo/issues/42/comments' &&
      req.method === 'POST'
    ) {
      let bodyStr = '';
      req.on('data', (c) => {
        bodyStr += c;
      });
      req.on('end', () => {
        postCount++;
        const parsed = JSON.parse(bodyStr);
        const newComment = {
          id: 4201,
          body: parsed.body,
        };
        comments.push(newComment);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(newComment));
      });
      return;
    }

    // Mock GitHub Update comment: PATCH /repos/acme/demo/issues/comments/4201
    if (
      url.pathname === '/repos/acme/demo/issues/comments/4201' &&
      req.method === 'PATCH'
    ) {
      let bodyStr = '';
      req.on('data', (c) => {
        bodyStr += c;
      });
      req.on('end', () => {
        patchCount++;
        const parsed = JSON.parse(bodyStr);
        const existing = comments.find((c) => c.id === 4201);
        if (existing) {
          existing.body = parsed.body;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 4201, body: parsed.body }));
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Not found: ${req.method} ${url.pathname}` }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const mockBaseUrl = `http://127.0.0.1:${port}`;

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-guard-fixture-'));
  const eventFilePath = path.join(tempDir, 'event.json');
  fs.writeFileSync(
    eventFilePath,
    JSON.stringify({
      pull_request: { number: 42 },
      repository: { full_name: 'acme/demo' },
    })
  );

  const env = {
    ...process.env,
    GITHUB_REPOSITORY: 'acme/demo',
    GITHUB_TOKEN: 'gh-mock-token',
    MEMOREAL_API_KEY: 'mem-mock-key',
    MEMOREAL_API_URL: mockBaseUrl,
    GITHUB_API_URL: mockBaseUrl,
    GITHUB_EVENT_PATH: eventFilePath,
    INPUT_COMMENT_ON_PR: 'true',
  };

  try {
    // RUN 1: Direct binary execution on POSIX (verifying 100755 mode & shebang)
    const run1 = await runPrGuardDirect([], {
      encoding: 'utf8',
      cwd: ROOT_DIR,
      env,
      timeout: 15000,
    });
    assert.equal(postCount, 1, 'Expected exactly 1 POST to create comment');
    assert.equal(patchCount, 0, 'Expected 0 PATCH on run 1');
    assert.equal(comments.length, 1);
    assert.ok(comments[0].body.includes('<!-- memoreal-pr-guard -->'));
    assert.ok(comments[0].body.includes('Memoreal PR Blast-Radius & Memory Guard'));

    // RUN 2: Direct binary execution on POSIX
    const run2 = await runPrGuardDirect([], {
      encoding: 'utf8',
      cwd: ROOT_DIR,
      env,
      timeout: 15000,
    });
    assert.equal(postCount, 1, 'Expected postCount to remain 1 after run 2');
    assert.equal(patchCount, 1, 'Expected exactly 1 PATCH on run 2');
    assert.equal(comments.length, 1);
    assert.ok(comments[0].body.includes('<!-- memoreal-pr-guard -->'));

    // Also test invoking via src/server.mjs pr-guard
    const run3 = await execFileAsync(process.execPath, [SERVER_MJS, 'pr-guard'], {
      encoding: 'utf8',
      cwd: ROOT_DIR,
      env,
      timeout: 15000,
    });
    assert.equal(patchCount, 2, 'Expected server.mjs pr-guard to update existing comment');
  } finally {
    server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('pr-guard runs outside a PR without token, printing markdown report to stdout', async () => {
  const env = {
    ...process.env,
    GITHUB_REPOSITORY: '',
    GITHUB_TOKEN: '',
    INPUT_GITHUB_TOKEN: '',
    'INPUT_GITHUB-TOKEN': '',
    GITHUB_EVENT_PATH: '',
    INPUT_COMMENT_ON_PR: 'false',
  };

  // 1. Direct binary execution (verifying shebang & executable permission on POSIX)
  const binRes = await runPrGuardDirect([], {
    encoding: 'utf8',
    cwd: ROOT_DIR,
    env,
    timeout: 15000,
  });
  assert.ok(binRes.stdout.includes('<!-- memoreal-pr-guard -->'));
  assert.ok(binRes.stdout.includes('Memoreal PR Blast-Radius & Memory Guard'));

  // 2. Via src/server.mjs pr-guard
  const serverRes = await execFileAsync(process.execPath, [SERVER_MJS, 'pr-guard'], {
    encoding: 'utf8',
    cwd: ROOT_DIR,
    env,
    timeout: 15000,
  });
  assert.ok(serverRes.stdout.includes('<!-- memoreal-pr-guard -->'));
  assert.ok(serverRes.stdout.includes('Memoreal PR Blast-Radius & Memory Guard'));
});
