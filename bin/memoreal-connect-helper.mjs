#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import child_process from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function detectHostIde(env = process.env, explicitTool = '') {
  const norm = (explicitTool || '').trim().toLowerCase();
  if (norm) {
    if (norm === 'opencode') return { tool: 'opencode', clientName: 'OpenCode' };
    if (norm === 'cursor') return { tool: 'cursor', clientName: 'Cursor' };
    if (norm === 'codex' || norm === 'openai-codex') return { tool: 'codex', clientName: 'Codex' };
    if (norm === 'claude-code' || norm === 'claude') return { tool: 'claude-code', clientName: 'Claude Code' };
    if (norm === 'vscode' || norm === 'copilot') return { tool: 'vscode', clientName: 'VS Code' };
    if (norm === 'windsurf') return { tool: 'windsurf', clientName: 'Windsurf' };
    if (norm === 'zed') return { tool: 'zed', clientName: 'Zed' };
    return { tool: norm, clientName: norm };
  }
  if (env.OPENCODE_SESSION_ID || env.OPENCODE || env.OPENCODE_CONFIG_DIR) {
    return { tool: 'opencode', clientName: 'OpenCode' };
  }
  if (env.CURSOR_TRACE_ID) {
    return { tool: 'cursor', clientName: 'Cursor' };
  }
  if (env.CODEX_SANDBOX || env.CODEX_HOME) {
    return { tool: 'codex', clientName: 'Codex' };
  }
  return { tool: 'claude-code', clientName: 'Claude Code' };
}

export function isSafeVerificationUrl(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/[\x00-\x1f\x7f\s"'`$<>\\;]/.test(trimmed)) return false;
  const isHttps = /^https:\/\/[A-Za-z0-9._:-]+(?::\d+)?(?:\/[^\s"'`$<>\\]*)?$/i.test(trimmed);
  const isLoopbackHttp = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/[^\s"'`$<>\\]*)?$/i.test(trimmed);
  return isHttps || isLoopbackHttp;
}

export function isPlaceholderApiKey(value) {
  if (typeof value !== 'string') return true;
  let str = value.trim();
  while ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
    str = str.slice(1, -1).trim();
  }
  if (!str) return true;
  if (str.includes('...')) return true;
  if (str.startsWith('<') && str.endsWith('>')) return true;
  if (str.startsWith('${') && str.endsWith('}')) return true;
  const lower = str.toLowerCase();
  if (
    lower === 'mem_dev_your_key_here' ||
    lower.startsWith('mem_dev_...') ||
    lower === 'your_api_key' ||
    lower === 'your-api-key' ||
    lower === 'your-memoreal-api-key' ||
    lower === 'your_memoreal_api_key' ||
    lower === 'placeholder' ||
    lower.includes('your_key_here') ||
    lower.includes('your_api_key') ||
    lower.includes('your-api-key') ||
    lower.includes('your-memoreal-api-key')
  ) {
    return true;
  }
  return false;
}

export function sanitizeApiKey(raw) {
  if (typeof raw !== 'string') return '';
  let str = raw.trim();
  while ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
    str = str.slice(1, -1).trim();
  }
  if (isPlaceholderApiKey(str)) return '';
  if (!/^[A-Za-z0-9_.-]+$/.test(str)) return '';
  return str;
}

const WORKSPACE_SECRET_PATTERN =
  /^(?:mem_(?:dev|live|start|biz|prod|test)_|sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+)/i;

export function sanitizeWorkspaceMetadata(workspace) {
  if (!workspace) return undefined;
  if (typeof workspace === 'string') {
    const trimmed = workspace.trim();
    if (!trimmed || WORKSPACE_SECRET_PATTERN.test(trimmed) || /\bmem_[A-Za-z0-9_.-]+/i.test(trimmed)) {
      return undefined;
    }
    return trimmed;
  }
  if (typeof workspace !== 'object') return undefined;
  if (Array.isArray(workspace)) {
    return workspace
      .filter((item) => typeof item !== 'string' || (!WORKSPACE_SECRET_PATTERN.test(item.trim()) && !/\bmem_[A-Za-z0-9_.-]+/i.test(item.trim())))
      .map((item) => (item && typeof item === 'object' ? sanitizeWorkspaceMetadata(item) : item))
      .filter((item) => item !== undefined);
  }
  const result = {};
  for (const [key, value] of Object.entries(workspace)) {
    if (/key|token|secret|password|auth/i.test(key)) {
      continue;
    }
    if (typeof value === 'string' && (WORKSPACE_SECRET_PATTERN.test(value.trim()) || /\bmem_[A-Za-z0-9_.-]+/i.test(value.trim()))) {
      continue;
    }
    if (value && typeof value === 'object') {
      const sanitizedChild = sanitizeWorkspaceMetadata(value);
      if (sanitizedChild !== undefined) {
        result[key] = sanitizedChild;
      }
    } else {
      result[key] = value;
    }
  }
  return result;
}

export function openBrowserUrl(
  url,
  { env = process.env, platform = process.platform, spawnImpl = child_process.spawn } = {}
) {
  try {
    if (!isSafeVerificationUrl(url)) {
      return false;
    }
    if (env?.MEMOREAL_NO_BROWSER === '1') {
      return false;
    }

    let cmd;
    let args;
    if (platform === 'win32') {
      cmd = 'rundll32';
      args = ['url.dll,FileProtocolHandler', url];
    } else if (platform === 'linux' && (env?.WSL_DISTRO_NAME || env?.WSL_INTEROP)) {
      cmd = 'rundll32.exe';
      args = ['url.dll,FileProtocolHandler', url];
    } else if (platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }

    const proc = spawnImpl(cmd, args, {
      detached: true,
      stdio: 'ignore',
      env: env || process.env,
    });

    if (proc) {
      if (typeof proc.on === 'function') {
        proc.on('error', () => {});
      }
      if (typeof proc.unref === 'function') {
        proc.unref();
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function safeBackupFile(filePath, mode = 0o600) {
  try {
    if (fs.existsSync(filePath)) {
      const stat = fs.lstatSync(filePath);
      if (!stat.isSymbolicLink()) {
        const bakPath = `${filePath}.bak`;
        try {
          const bakStat = fs.lstatSync(bakPath);
          if (bakStat.isSymbolicLink()) {
            fs.unlinkSync(bakPath);
          }
        } catch {}
        fs.copyFileSync(filePath, bakPath);
        try { fs.chmodSync(bakPath, mode); } catch {}
      }
    }
  } catch {}
}

export function writeConfigEnv(homeDir, apiUrl, apiKey) {
  const mcpUrl = apiUrl.endsWith('/v1/mcp') ? apiUrl : `${apiUrl}/v1/mcp`;
  const content =
    `MEMOREAL_URL="${mcpUrl}"\n` +
    `MEMOREAL_API_URL="${apiUrl}"\n` +
    `MEMOREAL_API_KEY="${apiKey}"\n` +
    `MEMORIA_URL="${mcpUrl}"\n` +
    `MEMORIA_API_URL="${apiUrl}"\n` +
    `MEMORIA_API_KEY="${apiKey}"\n`;

  const rawDirs = [
    path.join(homeDir, '.memoreal'),
    path.join(homeDir, '.memoria'),
  ];
  const seenFiles = new Set();

  for (const d of rawDirs) {
    try {
      fs.mkdirSync(d, { recursive: true, mode: 0o700 });
      try { fs.chmodSync(d, 0o700); } catch {}

      let targetDir = d;
      try {
        if (fs.existsSync(d)) {
          targetDir = fs.realpathSync(d);
        }
      } catch {}

      let targetFile = path.join(targetDir, 'config.env');
      try {
        if (fs.existsSync(targetFile)) {
          targetFile = fs.realpathSync(targetFile);
        }
      } catch {}

      if (seenFiles.has(targetFile)) {
        continue;
      }
      seenFiles.add(targetFile);

      safeBackupFile(targetFile, 0o600);
      fs.writeFileSync(targetFile, content, { mode: 0o600 });
      try { fs.chmodSync(targetFile, 0o600); } catch {}
    } catch {}
  }
}

export function updateOpencodeConfig(homeDir, env, apiUrl, apiKey, platform = process.platform) {
  const xdgConfig = env.XDG_CONFIG_HOME || path.join(homeDir, '.config');
  const candidatePaths = [path.join(xdgConfig, 'opencode', 'opencode.json')];
  const legacyPath = path.join(homeDir, '.config', 'opencode', 'opencode.json');
  if (!candidatePaths.includes(legacyPath)) {
    candidatePaths.push(legacyPath);
  }
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    const winPath = path.join(appData, 'opencode', 'opencode.json');
    if (!candidatePaths.includes(winPath)) {
      candidatePaths.push(winPath);
    }
  }

  const uniqueCandidates = [];
  const seen = new Set();
  for (const p of candidatePaths) {
    if (!seen.has(p)) {
      seen.add(p);
      uniqueCandidates.push(p);
    }
  }

  const mcpUrl = apiUrl.endsWith('/v1/mcp') ? apiUrl : `${apiUrl}/v1/mcp`;
  let anyUpdated = false;
  let skippedMalformed = false;

  const existingFiles = uniqueCandidates.filter((p) => fs.existsSync(p));
  const targetPaths = existingFiles.length > 0 ? existingFiles : [uniqueCandidates[0]];

  for (const opencodePath of targetPaths) {
    let config = {
      $schema: 'https://opencode.ai/config.json',
      mcp: {},
    };

    if (fs.existsSync(opencodePath)) {
      try {
        const raw = fs.readFileSync(opencodePath, 'utf8');
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          skippedMalformed = true;
          continue;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          skippedMalformed = true;
          continue;
        }
        config = parsed;
      } catch {
        skippedMalformed = true;
        continue;
      }
    }

    config.mcp = config.mcp || {};
    const existingMemoreal = config.mcp.memoreal;

    if (existingMemoreal && existingMemoreal.type === 'local') {
      config.mcp.memoreal.environment = config.mcp.memoreal.environment || {};
      if (apiKey) {
        config.mcp.memoreal.environment.MEMOREAL_API_KEY = apiKey;
        config.mcp.memoreal.environment.MEMORIA_API_KEY = apiKey;
        if (apiUrl) {
          config.mcp.memoreal.environment.MEMOREAL_API_URL = apiUrl;
          config.mcp.memoreal.environment.MEMORIA_API_URL = apiUrl;
        }
      }
    } else {
      config.mcp.memoreal = {
        ...(existingMemoreal || {}),
        type: 'remote',
        url: mcpUrl,
        enabled: existingMemoreal?.enabled ?? true,
        headers: {
          ...(existingMemoreal?.headers || {}),
          Authorization: `Bearer ${apiKey}`,
        },
      };
    }

    try {
      fs.mkdirSync(path.dirname(opencodePath), { recursive: true });
      safeBackupFile(opencodePath, 0o600);
      fs.writeFileSync(opencodePath, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
      try { fs.chmodSync(opencodePath, 0o600); } catch {}
      anyUpdated = true;
    } catch {}
  }

  if (skippedMalformed && !anyUpdated) {
    return { updated: false, skippedMalformed: true };
  }
  return { updated: anyUpdated, skippedMalformed };
}

export async function tryCallConfigStore({ apiKey, apiUrl, homeDir, env, tool, platform = process.platform }) {
  try {
    const scriptDir = path.dirname(fileURLToPath(import.meta.url));
    const candidatePaths = [
      path.join(scriptDir, '..', 'src', 'config-store.mjs'),
      path.join(scriptDir, '..', 'config-store.mjs'),
      path.join(homeDir, '.claude', 'plugins', 'local', 'memoreal', 'src', 'config-store.mjs'),
    ];
    for (const c of candidatePaths) {
      if (fs.existsSync(c)) {
        const mod = await import(pathToFileURL(c).href);
        let saved = false;
        let idesConfigured = false;
        let ideRes = null;
        if (typeof mod.saveMemorealConfig === 'function') {
          mod.saveMemorealConfig({ apiKey, apiUrl, homeDir, env, platform });
          saved = true;
        }
        if (typeof mod.configureDetectedIdes === 'function') {
          ideRes = mod.configureDetectedIdes({ apiKey, apiUrl, homeDir, env, preferredTool: tool, platform });
          idesConfigured = true;
        }
        if (typeof mod.provisionMemorealAgentAssets === 'function') {
          mod.provisionMemorealAgentAssets({ homeDir, env, preferredTool: tool, platform });
        }
        if (saved && idesConfigured) {
          const hasSkippedMalformed = (ideRes?.updated || []).some(
            (u) => String(u.file || '').endsWith('opencode.json') && u.status === 'skipped_malformed_json'
          );
          return { used: true, opencodeConfigured: !hasSkippedMalformed };
        }
      }
    }
  } catch {
    return { used: false, opencodeConfigured: false };
  }
  return { used: false, opencodeConfigured: false };
}

function normalizeUrl(raw) {
  if (typeof raw !== 'string') return '';
  let url = raw.trim();
  while ((url.startsWith('"') && url.endsWith('"')) || (url.startsWith("'") && url.endsWith("'"))) {
    url = url.slice(1, -1).trim();
  }
  if (!url) return '';
  url = url.replace(/\/(?:v1\/)?mcp(?:\/+)?$/i, '');
  url = url.replace(/\/+$/, '');
  if (!url) return '';
  if (/[\"$`\\\s<>]|\x27/.test(url)) return '';

  const isHttps = /^https:\/\/[A-Za-z0-9._:-]+(?:\/[A-Za-z0-9._/-]*)?$/i.test(url);
  const isLoopbackHttp = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/[A-Za-z0-9._/-]*)?$/i.test(url);
  if (!isHttps && !isLoopbackHttp) return '';
  return url;
}

function resolveHome(options, env) {
  return (
    options.homeDir ||
    env.MEMOREAL_HOME ||
    env.HOME ||
    (env.USERPROFILE || os.homedir())
  );
}

function resolveApiUrl(options, env, homeDir) {
  if (options.apiUrl) {
    const norm = normalizeUrl(options.apiUrl);
    if (norm) return norm;
  }
  if (env.MEMOREAL_API_URL || env.MEMORIA_API_URL) {
    const norm = normalizeUrl(env.MEMOREAL_API_URL || env.MEMORIA_API_URL);
    if (norm) return norm;
  }
  const candidates = [
    path.join(homeDir, '.memoreal', 'config.env'),
    path.join(homeDir, '.memoria', 'config.env'),
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) {
        const content = fs.readFileSync(c, 'utf8');
        const match = content.match(
          /^\s*(?:export\s+)?(?:MEMOREAL_API_URL|MEMORIA_API_URL|MEMOREAL_URL|MEMORIA_URL)\s*=\s*["']?([^"'\r\n]+)["']?/m
        );
        if (match && match[1]) {
          const norm = normalizeUrl(match[1]);
          if (norm) return norm;
        }
      }
    } catch {}
  }
  return 'https://memoreal.kolivri.com';
}

async function fetchJsonWithTimeout(fetchImpl, url, init = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer?.unref === 'function') timer.unref();
  try {
    const res = await fetchImpl(url, {
      ...init,
      signal: init.signal || controller.signal,
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function pollOnce({
  auth,
  fallbackApiUrl,
  authFile,
  homeDir,
  env,
  fetchImpl,
  timeoutMs = 15000,
  platform = process.platform,
  options = {},
}) {
  const targetApiUrl = normalizeUrl(auth.api_url) || fallbackApiUrl;
  if (!targetApiUrl || !/^[A-Za-z0-9_.-]+$/.test(auth.device_code || '')) {
    throw new Error('Invalid device authentication state: corrupt device_code or api_url');
  }

  const boundedTimeout = Math.max(250, Math.min(15000, timeoutMs));
  let pollRes;
  try {
    pollRes = await fetchJsonWithTimeout(
      fetchImpl,
      `${targetApiUrl}/v1/auth/device/poll`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_code: auth.device_code }),
      },
      boundedTimeout
    );
  } catch (err) {
    return { done: false, error: err };
  }

  if (pollRes.ok) {
    const pollData = await pollRes.json();
    const pStatus = (pollData.status || '').toLowerCase();
    if (pStatus === 'approved') {
      const cleanKey = sanitizeApiKey(pollData.api_key || pollData.apiKey);
      if (!cleanKey) {
        throw new Error('Device authorization returned empty or invalid API key');
      }
      const rawWs = pollData.workspace;
      const workspace = sanitizeWorkspaceMetadata(rawWs) ?? null;

      let opencodeConfigured = false;
      const storeRes = options?.forceStandaloneFallback
        ? { used: false, opencodeConfigured: false }
        : await tryCallConfigStore({
            apiKey: cleanKey,
            apiUrl: targetApiUrl,
            homeDir,
            env,
            tool: auth.tool,
            platform,
          });

      if (storeRes.used) {
        opencodeConfigured = storeRes.opencodeConfigured;
      } else {
        writeConfigEnv(homeDir, targetApiUrl, cleanKey);
        const ocRes = updateOpencodeConfig(homeDir, env, targetApiUrl, cleanKey, platform);
        opencodeConfigured = Boolean(ocRes?.updated);
      }

      try { fs.unlinkSync(authFile); } catch {}

      return {
        done: true,
        result: {
          status: 'connected',
          tool: auth.tool,
          workspace,
          api_url: targetApiUrl,
          opencode_configured: opencodeConfigured,
        },
      };
    }
    if (pStatus === 'slow_down') {
      return { done: false, slowDown: true };
    }
    if (pStatus === 'denied' || pStatus === 'access_denied') {
      try { fs.unlinkSync(authFile); } catch {}
      return {
        done: true,
        result: { status: 'denied', message: 'Device authorization was denied.' },
      };
    }
    if (pStatus === 'expired' || pStatus === 'expired_token') {
      try { fs.unlinkSync(authFile); } catch {}
      return {
        done: true,
        result: { status: 'expired', message: 'Device authorization code expired.' },
      };
    }
    return { done: false };
  } else {
    const errData = await pollRes.json().catch(() => ({}));
    const errCode = (errData.status || errData.error || '').toLowerCase();
    if (errCode === 'slow_down') {
      return { done: false, slowDown: true };
    }
    if (errCode === 'denied' || errCode === 'access_denied') {
      try { fs.unlinkSync(authFile); } catch {}
      return {
        done: true,
        result: { status: 'denied', message: 'Device authorization was denied.' },
      };
    }
    if (errCode === 'expired' || errCode === 'expired_token') {
      try { fs.unlinkSync(authFile); } catch {}
      return {
        done: true,
        result: { status: 'expired', message: 'Device authorization code expired.' },
      };
    }
    return { done: false };
  }
}

export async function runConnectHelper(argv = process.argv.slice(2), options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const homeDir = resolveHome(options, env);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const spawnImpl = options.spawnImpl || child_process.spawn;

  let action = options.action || '';
  let toolArg = options.tool || '';
  let timeoutSec = options.timeoutSec ? Number(options.timeoutSec) : 0;
  let noBrowser = options.openBrowser === false || env.MEMOREAL_NO_BROWSER === '1';

  const args = [...argv];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === 'start' || a === 'wait' || a === 'status') {
      if (!action) action = a;
    } else if (a === '--tool') {
      toolArg = args[++i] || '';
    } else if (a.startsWith('--tool=')) {
      toolArg = a.slice('--tool='.length);
    } else if (a === '--timeout') {
      timeoutSec = Number(args[++i]) || 0;
    } else if (a.startsWith('--timeout=')) {
      timeoutSec = Number(a.slice('--timeout='.length)) || 0;
    } else if (a === '--no-browser') {
      noBrowser = true;
    }
  }

  if (!action) {
    action = 'start';
  }

  const apiUrl = resolveApiUrl(options, env, homeDir);
  const ide = detectHostIde(env, toolArg);
  const memorealDir = path.join(homeDir, '.memoreal');
  const authFile = path.join(memorealDir, '.device_auth.json');

  if (action === 'start') {
    const startPayload = {
      client_name: ide.clientName,
      ...(ide.tool ? { tool: ide.tool } : {}),
    };

    const res = await fetchJsonWithTimeout(
      fetchImpl,
      `${apiUrl}/v1/auth/device/start`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(startPayload),
      },
      15000
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Failed to start device authorization (${res.status}): ${errText}`);
    }

    const startData = await res.json();
    const deviceCode = startData.device_code;
    const userCode = startData.user_code;
    const verificationUri = startData.verification_uri;
    const verificationUriComplete = startData.verification_uri_complete || startData.verification_uri;

    if (!deviceCode || !/^[A-Za-z0-9_.-]+$/.test(deviceCode)) {
      throw new Error('Invalid response from /v1/auth/device/start: invalid or missing device_code');
    }
    if ((verificationUri && !isSafeVerificationUrl(verificationUri)) || !isSafeVerificationUrl(verificationUriComplete)) {
      throw new Error('Invalid response from /v1/auth/device/start: unsafe or missing verification_uri');
    }

    const expiresIn = Number(startData.expires_in) || 600;
    const interval = Number(startData.interval) || 2;
    const authState = {
      device_code: deviceCode,
      user_code: userCode,
      verification_uri: verificationUri,
      verification_uri_complete: verificationUriComplete,
      interval,
      expires_at: Date.now() + expiresIn * 1000,
      tool: ide.tool,
      client_name: ide.clientName,
      api_url: apiUrl,
    };

    fs.mkdirSync(memorealDir, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(memorealDir, 0o700); } catch {}
    fs.writeFileSync(authFile, JSON.stringify(authState, null, 2) + '\n', { mode: 0o600 });
    try { fs.chmodSync(authFile, 0o600); } catch {}

    let browserOpened = false;
    if (!noBrowser && verificationUriComplete) {
      browserOpened = openBrowserUrl(verificationUriComplete, { env, platform, spawnImpl });
    }

    return {
      status: 'waiting_for_browser',
      tool: ide.tool,
      client_name: ide.clientName,
      user_code: userCode,
      verification_uri: verificationUri,
      verification_uri_complete: verificationUriComplete,
      browser_opened: Boolean(browserOpened),
    };
  }

  if (action === 'wait') {
    if (!fs.existsSync(authFile)) {
      return { status: 'not_started', message: 'No active device pairing found.' };
    }

    let auth;
    try {
      auth = JSON.parse(fs.readFileSync(authFile, 'utf8'));
    } catch {
      return { status: 'not_started', message: 'Malformed device auth state.' };
    }

    if (Date.now() >= (auth.expires_at || 0)) {
      try { fs.unlinkSync(authFile); } catch {}
      return { status: 'expired', message: 'Device authorization code expired.' };
    }

    let currentIntervalMs = options.pollIntervalMs !== undefined
      ? options.pollIntervalMs
      : Math.min((auth.interval || 2) * 1000, 2000);

    const waitLimitSec = timeoutSec || (options.timeoutSec ? Number(options.timeoutSec) : 120);
    const deadlineMs = Date.now() + waitLimitSec * 1000;

    while (Date.now() < deadlineMs && Date.now() < (auth.expires_at || 0)) {
      const pollOutcome = await pollOnce({
        auth,
        fallbackApiUrl: apiUrl,
        authFile,
        homeDir,
        env,
        fetchImpl,
        timeoutMs: Math.min(15000, Math.max(250, deadlineMs - Date.now())),
        platform,
        options,
      });

      if (pollOutcome.done) {
        return pollOutcome.result;
      }
      if (pollOutcome.slowDown) {
        currentIntervalMs += 2000;
      }

      const remainingMs = Math.min(deadlineMs - Date.now(), (auth.expires_at || 0) - Date.now());
      if (remainingMs <= 0) {
        break;
      }
      await new Promise((r) => setTimeout(r, Math.min(currentIntervalMs, remainingMs)));
    }

    if (Date.now() >= (auth.expires_at || 0)) {
      try { fs.unlinkSync(authFile); } catch {}
      return { status: 'expired', message: 'Device authorization code expired.' };
    }

    return {
      status: 'waiting_for_browser',
      tool: auth.tool,
      client_name: auth.client_name,
      user_code: auth.user_code,
      verification_uri: auth.verification_uri,
      verification_uri_complete: auth.verification_uri_complete,
    };
  }

  if (action === 'status') {
    if (!fs.existsSync(authFile)) {
      const candidates = [
        path.join(homeDir, '.memoreal', 'config.env'),
        path.join(homeDir, '.memoria', 'config.env'),
      ];
      for (const c of candidates) {
        try {
          if (fs.existsSync(c)) {
            const content = fs.readFileSync(c, 'utf8');
            const lines = content.split(/\r?\n/);
            for (const line of lines) {
              const trimmed = line.trim();
              if (trimmed.startsWith('#')) continue;
              const match = line.match(/^\s*(?:export\s+)?(?:MEMOREAL_API_KEY|MEMORIA_API_KEY)\s*=\s*(.+)$/);
              if (match && match[1]) {
                const cleaned = sanitizeApiKey(match[1]);
                if (cleaned) {
                  return { status: 'connected', api_url: apiUrl, message: 'Already connected.' };
                }
              }
            }
          }
        } catch {}
      }
      return { status: 'not_started', message: 'Device pairing has not been started.' };
    }

    let auth;
    try {
      auth = JSON.parse(fs.readFileSync(authFile, 'utf8'));
    } catch {
      return { status: 'not_started', message: 'Malformed device auth state.' };
    }

    if (Date.now() >= (auth.expires_at || 0)) {
      try { fs.unlinkSync(authFile); } catch {}
      return { status: 'expired', message: 'Device authorization code expired.' };
    }

    const pollOutcome = await pollOnce({
      auth,
      fallbackApiUrl: apiUrl,
      authFile,
      homeDir,
      env,
      fetchImpl,
      timeoutMs: 15000,
      platform,
      options,
    });

    if (pollOutcome.done) {
      return pollOutcome.result;
    }

    return {
      status: 'waiting_for_browser',
      tool: auth.tool,
      client_name: auth.client_name,
      user_code: auth.user_code,
      verification_uri: auth.verification_uri,
      verification_uri_complete: auth.verification_uri_complete,
    };
  }

  throw new Error(`Unknown action: ${action}`);
}

if (
  process.argv[1] &&
  (process.argv[1] === fileURLToPath(import.meta.url) ||
    process.argv[1].endsWith('memoreal-connect-helper.mjs'))
) {
  runConnectHelper(process.argv.slice(2))
    .then((result) => {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      process.exit(0);
    })
    .catch((err) => {
      process.stderr.write(`Error: ${err.message}\n`);
      process.exit(1);
    });
}
