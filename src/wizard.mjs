import fs from 'node:fs';
import path from 'node:path';
import child_process from 'node:child_process';
import readline from 'node:readline';
import {
  sanitizeApiKey,
  resolveHomeDir,
  resolveEffectiveApiKey,
  resolveEffectiveApiUrl,
  saveMemorealConfig,
  configureDetectedIdes,
  provisionMemorealAgentAssets,
  isLocalOnlyMode,
  normalizeApiUrl,
  DEFAULT_LOCAL_API_URL,
  HARNESS_REGISTRY,
} from './config-store.mjs';
import {
  bootstrapProjectContext,
  hasProjectMarkers,
} from './bootstrap.mjs';

export function normalizeClientToolSlug(rawName) {
  if (typeof rawName !== 'string') return '';
  const trimmed = rawName.trim();
  if (/opencode/i.test(trimmed)) return 'opencode';
  if (/cursor/i.test(trimmed)) return 'cursor';
  if (/claude[-_\s]*desktop/i.test(trimmed)) return 'claude-desktop';
  if (/claude[-_\s]*code|claude[-_\s]*cli|^claude$/i.test(trimmed)) return 'claude-code';
  if (/visual\s*studio\s*code|\bvscode\b|vs[-_\s]*code|copilot/i.test(trimmed)) return 'vscode';
  if (/windsurf|codeium/i.test(trimmed)) return 'windsurf';
  if (/\bzed\b/i.test(trimmed)) return 'zed';
  if (/\b(?:openai[-_\s]*)?codex\b/i.test(trimmed)) return 'codex';
  if (/\bgemini(?:[-_\s]*cli)?\b/i.test(trimmed)) return 'gemini';
  if (/\broo(?:[-_\s]*(?:code|cline))?\b/i.test(trimmed)) return 'roo-code';
  if (/\bkilo(?:[-_\s]*code)?\b/i.test(trimmed)) return 'kilo-code';
  if (/\bcline\b|claude[-_\s]*dev/i.test(trimmed)) return 'cline';
  if (/\bcontinue(?:[-_\s]*dev)?\b/i.test(trimmed)) return 'continue';
  if (/\bgoose\b/i.test(trimmed)) return 'goose';
  if (/\b(?:sourcegraph[-_\s]*)?amp\b/i.test(trimmed)) return 'amp';
  if (/\bkiro\b/i.test(trimmed)) return 'kiro';
  if (/\bamazon[-_\s]*q\b|\bamazonq\b|^q[-_\s]*cli$|^q$/i.test(trimmed)) return 'amazon-q';
  if (/\btrae\b/i.test(trimmed)) return 'trae';
  if (/\baider\b/i.test(trimmed)) return 'aider';
  return '';
}

export function detectCliHostIde(env = process.env, explicitTool = '') {
  const explicitSlug = normalizeClientToolSlug(explicitTool);
  const defaultLabelByTool = {
    opencode: 'OpenCode',
    'claude-code': 'Claude Code',
    cursor: 'Cursor',
    vscode: 'VS Code',
    codex: 'Codex',
    windsurf: 'Windsurf',
    zed: 'Zed',
  };
  if (explicitSlug) {
    return {
      slug: explicitSlug,
      label: defaultLabelByTool[explicitSlug] || HARNESS_REGISTRY[explicitSlug]?.name || explicitSlug,
    };
  }

  const safeEnv = env || {};
  if (safeEnv.OPENCODE_SESSION_ID || safeEnv.OPENCODE || safeEnv.OPENCODE_CONFIG_DIR) {
    return { slug: 'opencode', label: 'OpenCode' };
  }
  if (safeEnv.CURSOR_TRACE_ID) {
    return { slug: 'cursor', label: 'Cursor' };
  }
  if (safeEnv.CODEX_SANDBOX || safeEnv.CODEX_HOME) {
    return { slug: 'codex', label: 'Codex' };
  }
  if (safeEnv.CLAUDECODE || safeEnv.CLAUDE_CODE_ENTRYPOINT) {
    return { slug: 'claude-code', label: 'Claude Code' };
  }
  if (safeEnv.WINDSURF_PID || safeEnv.CODEIUM_EDITOR_APP_ROOT) {
    return { slug: 'windsurf', label: 'Windsurf' };
  }
  if (safeEnv.TERM_PROGRAM === 'vscode') {
    return { slug: 'vscode', label: 'VS Code' };
  }
  return { slug: '', label: 'Memoreal CLI' };
}

export function sanitizeClientName(rawName) {
  if (typeof rawName !== 'string') return '';
  return rawName
    .replace(/[^\w\s.+-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

const WORKSPACE_SECRET_PATTERN =
  /^(?:mem_(?:dev|live|start|biz|prod|test)_|sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+)/i;

export function sanitizeWorkspaceMetadata(workspace) {
  if (!workspace) {
    return undefined;
  }

  if (typeof workspace === 'string') {
    const trimmed = workspace.trim();
    if (!trimmed || WORKSPACE_SECRET_PATTERN.test(trimmed)) {
      return undefined;
    }
    return trimmed;
  }

  if (typeof workspace !== 'object') {
    return undefined;
  }

  if (Array.isArray(workspace)) {
    return workspace
      .filter((item) => typeof item !== 'string' || !WORKSPACE_SECRET_PATTERN.test(item.trim()))
      .map((item) => (item && typeof item === 'object' ? sanitizeWorkspaceMetadata(item) : item));
  }

  const result = {};
  for (const [key, value] of Object.entries(workspace)) {
    if (/^(api_?key|raw_?key|secret|token|access_?token|authorization)$/i.test(key)) {
      continue;
    }
    if (typeof value === 'string' && WORKSPACE_SECRET_PATTERN.test(value.trim())) {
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

export function openUrlInBrowser(url, options = {}) {
  const env = options.env || process.env;
  if (env.MEMOREAL_NO_BROWSER === '1') {
    return false;
  }
  if (typeof url !== 'string' || !/^https?:\/\/[^\s"<>'\\`\x00-\x1f\x7f]+$/i.test(url.trim())) {
    return false;
  }

  const targetUrl = url.trim();
  const platform = options.platform || process.platform;
  const spawn = options.spawnImpl || child_process.spawn;

  let cmd;
  let args;
  if (platform === 'darwin') {
    cmd = 'open';
    args = [targetUrl];
  } else if (platform === 'win32') {
    cmd = 'rundll32';
    args = ['url.dll,FileProtocolHandler', targetUrl];
  } else if (platform === 'linux' && (env.WSL_DISTRO_NAME || env.WSL_INTEROP)) {
    cmd = 'rundll32.exe';
    args = ['url.dll,FileProtocolHandler', targetUrl];
  } else {
    cmd = 'xdg-open';
    args = [targetUrl];
  }

  try {
    const child = spawn(cmd, args, {
      detached: true,
      stdio: 'ignore',
    });
    if (child) {
      if (typeof child.on === 'function') {
        child.on('error', () => {});
      }
      if (typeof child.unref === 'function') {
        child.unref();
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function verifyApiKeyAuth(apiUrl, key, options = {}) {
  const fetchImpl = typeof options === 'function' ? options : (options?.fetchImpl || globalThis.fetch);
  const requestTimeoutMs = options?.requestTimeoutMs || 15000;
  const cleanKey = sanitizeApiKey(key);
  if (!cleanKey) {
    return { ok: false, status: 401, data: null };
  }

  const base = (apiUrl || '').trim().replace(/\/v1\/mcp\/?$/i, '').replace(/\/+$/, '');
  const mcpUrl = `${base}/v1/mcp`;
  const healthUrl = `${base}/v1/health`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs);
  if (typeof timeoutId?.unref === 'function') timeoutId.unref();

  try {
    let mcpRes = null;
    try {
      mcpRes = await fetchImpl(mcpUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cleanKey}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
        signal: options?.signal || controller.signal,
      });
    } catch (fetchErr) {
      if (fetchErr?.name === 'AbortError') throw fetchErr;
    }

    if (mcpRes && mcpRes.status !== 404) {
      const data = mcpRes.ok ? await mcpRes.json().catch(() => ({})) : null;
      return { ok: mcpRes.ok, status: mcpRes.status, data };
    }

    const healthRes = await fetchImpl(healthUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cleanKey}` },
      signal: options?.signal || controller.signal,
    });
    const healthData = healthRes.ok ? await healthRes.json().catch(() => ({})) : null;
    return { ok: healthRes.ok, status: healthRes.status, data: healthData };
  } catch {
    return { ok: false, status: 0, data: null };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function createConnectWizardController(options = {}) {
  const {
    getApiUrl,
    getExistingApiKey,
    getConnectedClientName,
    onApproved,
    fetchImpl = globalThis.fetch,
    requestTimeoutMs = 15000,
    homeDir,
    env = process.env,
    spawnImpl,
    platform,
    isLocalOnly,
  } = options;

  let state = {
    status: 'not_started',
    device_code: null,
    user_code: null,
    verification_uri: null,
    verification_uri_complete: null,
    expiresAtMs: 0,
    workspace: null,
    toolSlug: '',
    browserOpened: false,
  };

  let autoStarted = false;
  let activePollerTimer = null;
  let activeAbortController = null;
  const waitResolvers = new Set();
  let pollNow = null;
  let pendingStartPromise = null;

  function notifyWaiters() {
    for (const resolver of waitResolvers) {
      try {
        resolver();
      } catch {}
    }
    waitResolvers.clear();
    if (typeof activePollerTimer?.unref === 'function') {
      activePollerTimer.unref();
    }
  }

  function close() {
    autoStarted = false;
    if (activePollerTimer) {
      clearTimeout(activePollerTimer);
      activePollerTimer = null;
    }
    if (activeAbortController) {
      try {
        activeAbortController.abort();
      } catch {}
      activeAbortController = null;
    }
    pollNow = null;
    pendingStartPromise = null;
    notifyWaiters();
  }

  function resolveApiUrl() {
    const rawUrl = typeof getApiUrl === 'function' ? getApiUrl() : getApiUrl;
    return resolveEffectiveApiUrl(rawUrl, { homeDir, env });
  }

  function resolveApiKey() {
    if (typeof getExistingApiKey === 'function') {
      return sanitizeApiKey(getExistingApiKey());
    }
    return sanitizeApiKey(getExistingApiKey) || resolveEffectiveApiKey('', { homeDir, env });
  }

  async function fetchWithTimeout(url, init = {}) {
    if (init.signal?.aborted) {
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs);
    if (typeof timeoutId?.unref === 'function') {
      timeoutId.unref();
    }
    const onAbort = () => controller.abort();
    if (init.signal) {
      init.signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const res = await fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });
      return res;
    } finally {
      clearTimeout(timeoutId);
      if (init.signal) {
        init.signal.removeEventListener('abort', onAbort);
      }
    }
  }

  async function handleConnectAccount(args = {}, internalOpts = {}) {
    const action = args?.action;
    const apiUrl = resolveApiUrl();

    const localCheck =
      isLocalOnly !== undefined
        ? (typeof isLocalOnly === 'function' ? isLocalOnly() : Boolean(isLocalOnly))
        : isLocalOnlyMode({ homeDir, env });
    if (localCheck && args?.force_cloud !== true) {
      return {
        status: 'already_connected',
        local_only: true,
        api_url: apiUrl,
        message:
          'Memoreal is connected to your local engine (MEMOREAL_LOCAL_ONLY=1 — no Cloud sign-in required).',
      };
    }

    // 1. Status or Wait action
    if (action === 'status' || action === 'wait') {
      if (action === 'wait') {
        if (state.status === 'waiting_for_browser' && Date.now() >= state.expiresAtMs) {
          state.status = 'expired';
          notifyWaiters();
        }

        if (state.status === 'waiting_for_browser') {
          const timeoutMs = Math.min(300000, Math.max(200, (Number(args.wait_timeout_sec) || 120) * 1000));
          if (!activeAbortController && typeof pollNow === 'function') {
            pollNow();
          } else if (activePollerTimer && typeof activePollerTimer.ref === 'function') {
            activePollerTimer.ref();
          }
          await new Promise((resolve) => {
            const timer = setTimeout(() => {
              waitResolvers.delete(done);
              if (waitResolvers.size === 0 && typeof activePollerTimer?.unref === 'function') {
                activePollerTimer.unref();
              }
              resolve();
            }, timeoutMs);
            timer.unref?.();
            function done() {
              clearTimeout(timer);
              waitResolvers.delete(done);
              if (waitResolvers.size === 0 && typeof activePollerTimer?.unref === 'function') {
                activePollerTimer.unref();
              }
              resolve();
            }
            waitResolvers.add(done);
          });
        }
      }

      if (state.status === 'waiting_for_browser' && Date.now() >= state.expiresAtMs) {
        state.status = 'expired';
        notifyWaiters();
      }

      if (state.status === 'connected') {
        return {
          status: 'connected',
          ...(state.workspace ? { workspace: state.workspace } : {}),
          message:
            'Memoreal is connected and ready with zero IDE restart! Present Step 3 of the 3-Click Wizard via AskUserQuestion (Claude Code) or question (OpenCode & Cursor): "Yes — Index repo now (Recommended)" vs "Later".',
        };
      }

      if (state.status === 'waiting_for_browser') {
        return {
          status: 'waiting_for_browser',
          user_code: state.user_code,
          verification_uri: state.verification_uri,
          verification_uri_complete: state.verification_uri_complete,
          message:
            'Waiting for browser authorization. Share the clickable verification link and present the "I clicked Authorize — Verify" card via AskUserQuestion / question calling connect_account({ action: "status" }).',
        };
      }

      if (state.status === 'denied') {
        return {
          status: 'denied',
          message:
            'Device pairing was denied. Present Step 1 via AskUserQuestion / question ("Connect in 1 Click via Google / Browser (Recommended)" vs "Skip for this session") or call connect_account({ action: "start" }) to retry.',
        };
      }

      if (state.status === 'expired') {
        return {
          status: 'expired',
          message:
            'Device authorization expired. Call connect_account({ action: "start" }) or run npx -y @kolivri/memoreal-mcp setup to generate a fresh code.',
        };
      }

      if (state.status === 'not_started') {
        const existingKey = resolveApiKey();
        if (existingKey) {
          try {
            const authRes = await verifyApiKeyAuth(apiUrl, existingKey, { fetchImpl, requestTimeoutMs });
            if (authRes.ok) {
              return {
                status: 'connected',
                message:
                  'Memoreal is connected and ready. Offer Step 3 ("Yes — Index repo now (Recommended)" vs "Later") via AskUserQuestion / question if not yet indexed.',
              };
            }
          } catch {}
        }
        return {
          status: 'not_started',
          message:
            'Device pairing has not been started. Offer Step 1 ("Connect in 1 Click via Google / Browser (Recommended)" vs "Skip for this session") via AskUserQuestion / question.',
        };
      }
    }

    // 2. Action !== 'start' (action omitted or falsy): check already_connected
    if (action !== 'start') {
      const existingKey = resolveApiKey();
      if (existingKey) {
        try {
          const authRes = await verifyApiKeyAuth(apiUrl, existingKey, { fetchImpl, requestTimeoutMs });
          if (authRes.ok) {
            return {
              status: 'already_connected',
              api_url: apiUrl,
              message: 'Memoreal is already connected and ready.',
            };
          }
        } catch {}
      }
    }

    // 3. Start flow
    const explicitTool = normalizeClientToolSlug(args?.tool);
    const explicitClientSlug = normalizeClientToolSlug(args?.client_name);
    const requestedOverride = explicitTool || explicitClientSlug;
    const hasConflictingTool = Boolean(requestedOverride && state.toolSlug && requestedOverride !== state.toolSlug);

    if (autoStarted && !internalOpts.markAutoStarted && !hasConflictingTool) {
      if (state.status === 'connected' && resolveApiKey()) {
        autoStarted = false;
        return {
          status: 'connected',
          ...(state.workspace ? { workspace: state.workspace } : {}),
          message:
            'Memoreal is connected and ready with zero IDE restart! Present Step 3 of the 3-Click Wizard via AskUserQuestion (Claude Code) or question (OpenCode & Cursor): "Yes — Index repo now (Recommended)" vs "Later".',
        };
      }
      if (
        state.status === 'waiting_for_browser' &&
        Date.now() < state.expiresAtMs &&
        (state.verification_uri_complete || state.verification_uri)
      ) {
        autoStarted = false;
        return {
          status: 'waiting_for_browser',
          user_code: state.user_code,
          verification_uri: state.verification_uri,
          verification_uri_complete: state.verification_uri_complete,
          expires_in: Math.max(1, Math.round((state.expiresAtMs - Date.now()) / 1000)),
          browser_opened: Boolean(state.browserOpened),
          message:
            'Step 2: Share the clickable verification link in chat, then immediately call connect_account({ action: "wait", wait_timeout_sec: 120 }) to complete pairing automatically once the user clicks Authorize in their browser (1,000 free calls, zero copy-paste). If wait times out while still waiting_for_browser, show card "I clicked Authorize — Verify" via AskUserQuestion / question calling connect_account({ action: "status" }).',
        };
      }
    }

    close();

    const rawConnected = typeof getConnectedClientName === 'function' ? getConnectedClientName() : '';
    const connectedName = sanitizeClientName(rawConnected);
    const hostIde = detectCliHostIde(env);
    const envTool = hostIde.slug;
    const toolSlug = explicitTool || normalizeClientToolSlug(args?.client_name) || normalizeClientToolSlug(connectedName) || envTool;
    const defaultLabelByTool = { opencode: 'OpenCode', 'claude-code': 'Claude Code', cursor: 'Cursor', vscode: 'VS Code', codex: 'Codex', windsurf: 'Windsurf', zed: 'Zed' };
    const connectedMatchesExplicit = explicitTool && normalizeClientToolSlug(connectedName) === explicitTool;
    const clientName = sanitizeClientName(args?.client_name) || (explicitTool ? (connectedMatchesExplicit ? connectedName : defaultLabelByTool[explicitTool] || HARNESS_REGISTRY[explicitTool]?.name || explicitTool) : (connectedName || defaultLabelByTool[toolSlug] || HARNESS_REGISTRY[toolSlug]?.name || hostIde.label || 'Memoreal MCP'));

    const startPayload = {
      client_name: clientName,
      ...(toolSlug ? { tool: toolSlug } : {}),
    };

    const startRes = await fetchWithTimeout(`${apiUrl}/v1/auth/device/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(startPayload),
      signal: internalOpts.signal,
    });

    if (!startRes.ok) {
      const errorText = await startRes.text().catch(() => '');
      throw new Error(`Failed to start device authorization (${startRes.status}): ${errorText || startRes.statusText}`);
    }

    const startData = await startRes.json();
    if (internalOpts.signal?.aborted) {
      throw new Error('Device authorization start aborted');
    }

    const expiresIn = Number(startData.expires_in) || 600;
    const intervalSec = Number(startData.interval) || 2;
    const pollIntervalMs = Math.max(25, Math.round(intervalSec * 1000));
    const deviceCode = startData.device_code;

    let browserOpened = false;
    const shouldOpenBrowser = args?.open_browser !== false && env.MEMOREAL_NO_BROWSER !== '1';
    if (shouldOpenBrowser) {
      const targetBrowserUrl = startData.verification_uri_complete || startData.verification_uri;
      if (targetBrowserUrl) {
        browserOpened = openUrlInBrowser(targetBrowserUrl, { env, platform, spawnImpl });
      }
    }

    state = {
      status: 'waiting_for_browser',
      device_code: deviceCode,
      user_code: startData.user_code,
      verification_uri: startData.verification_uri,
      verification_uri_complete: startData.verification_uri_complete,
      expiresAtMs: Date.now() + expiresIn * 1000,
      workspace: null,
      toolSlug: toolSlug || '',
      browserOpened: Boolean(browserOpened),
    };
    autoStarted = Boolean(internalOpts.markAutoStarted);

    const scheduleNextPoll = () => {
      if (state.status !== 'waiting_for_browser' || state.device_code !== deviceCode) {
        return;
      }
      if (activePollerTimer) {
        clearTimeout(activePollerTimer);
      }
      activePollerTimer = setTimeout(async () => {
        activePollerTimer = null;
        await executePoll();
      }, pollIntervalMs);
      if (typeof activePollerTimer?.unref === 'function' && waitResolvers.size === 0) {
        activePollerTimer.unref();
      }
    };

    const executePoll = async () => {
      if (state.status !== 'waiting_for_browser' || state.device_code !== deviceCode) {
        return;
      }
      if (Date.now() >= state.expiresAtMs) {
        state.status = 'expired';
        notifyWaiters();
        return;
      }

      const controller = new AbortController();
      activeAbortController = controller;
      const pollSignal =
        typeof AbortSignal.any === 'function'
          ? AbortSignal.any([controller.signal, AbortSignal.timeout(requestTimeoutMs)])
          : controller.signal;
      const pollTimer =
        typeof AbortSignal.any === 'function'
          ? null
          : setTimeout(() => controller.abort(), requestTimeoutMs);
      pollTimer?.unref?.();

      try {
        const pollRes = await fetchImpl(`${apiUrl}/v1/auth/device/poll`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device_code: deviceCode }),
          signal: pollSignal,
        });

        if (state.status !== 'waiting_for_browser' || state.device_code !== deviceCode) {
          return;
        }

        if (!pollRes.ok) {
          const errData = await pollRes.json().catch(() => ({}));
          if (state.status !== 'waiting_for_browser' || state.device_code !== deviceCode) {
            return;
          }
          const errCode = (errData.status || errData.error || '').toLowerCase();
          if (errCode === 'expired' || errCode === 'expired_token') {
            state.status = 'expired';
            notifyWaiters();
            return;
          }
          if (errCode === 'denied' || errCode === 'access_denied') {
            state.status = 'denied';
            notifyWaiters();
            return;
          }
          if (state.status === 'waiting_for_browser' && state.device_code === deviceCode && Date.now() < state.expiresAtMs) {
            scheduleNextPoll();
          }
          return;
        }

        const pollData = await pollRes.json();
        if (state.status !== 'waiting_for_browser' || state.device_code !== deviceCode) {
          return;
        }

        const pollStatus = (pollData.status || '').toLowerCase();

        if (pollStatus === 'approved') {
          const freshKey = sanitizeApiKey(pollData.api_key || pollData.apiKey);
          if (freshKey) {
            saveMemorealConfig({ apiKey: freshKey, apiUrl, homeDir, env });
            configureDetectedIdes({
              apiKey: freshKey,
              apiUrl,
              homeDir,
              env,
              preferredTool: toolSlug,
              platform,
            });
            provisionMemorealAgentAssets({
              homeDir,
              projectDir: options.projectDir,
              env,
              preferredTool: toolSlug,
              platform,
            });
            const cleanWs = sanitizeWorkspaceMetadata(pollData.workspace);
            state.status = 'connected';
            state.workspace = cleanWs;
            notifyWaiters();
            try {
              onApproved?.({ apiKey: freshKey, apiUrl, workspace: cleanWs });
            } catch {}
          }
          return;
        }

        if (pollStatus === 'denied' || pollStatus === 'access_denied') {
          state.status = 'denied';
          notifyWaiters();
          return;
        }

        if (pollStatus === 'expired' || pollStatus === 'expired_token' || Date.now() >= state.expiresAtMs) {
          state.status = 'expired';
          notifyWaiters();
          return;
        }

        if (state.status === 'waiting_for_browser' && state.device_code === deviceCode && Date.now() < state.expiresAtMs) {
          scheduleNextPoll();
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        if (state.status === 'waiting_for_browser' && state.device_code === deviceCode && Date.now() < state.expiresAtMs) {
          scheduleNextPoll();
        }
      } finally {
        if (pollTimer) {
          clearTimeout(pollTimer);
        }
        if (activeAbortController === controller) {
          activeAbortController = null;
        }
      }
    };

    pollNow = () => {
      if (activePollerTimer) {
        clearTimeout(activePollerTimer);
        activePollerTimer = null;
      }
      return executePoll();
    };

    scheduleNextPoll();

    return {
      status: 'waiting_for_browser',
      user_code: startData.user_code,
      verification_uri: startData.verification_uri,
      verification_uri_complete: startData.verification_uri_complete,
      expires_in: expiresIn,
      browser_opened: Boolean(browserOpened),
      message:
        'Step 2: Share the clickable verification link in chat, then immediately call connect_account({ action: "wait", wait_timeout_sec: 120 }) to complete pairing automatically once the user clicks Authorize in their browser (1,000 free calls, zero copy-paste). If wait times out while still waiting_for_browser, show card "I clicked Authorize — Verify" via AskUserQuestion / question calling connect_account({ action: "status" }).',
    };
  }

  async function ensurePendingConnect({ openBrowser = true, startTimeoutMs = 3000 } = {}) {
    const localCheck =
      isLocalOnly !== undefined
        ? (typeof isLocalOnly === 'function' ? isLocalOnly() : Boolean(isLocalOnly))
        : isLocalOnlyMode({ homeDir, env });
    if (localCheck) {
      return null;
    }
    const existingKey = resolveApiKey();
    if (existingKey) {
      return null;
    }

    if (
      state.status === 'waiting_for_browser' &&
      Date.now() < state.expiresAtMs &&
      (state.verification_uri_complete || state.verification_uri)
    ) {
      return {
        user_code: state.user_code,
        verification_uri: state.verification_uri,
        verification_uri_complete: state.verification_uri_complete,
        reused: true,
      };
    }

    if (pendingStartPromise) {
      return pendingStartPromise;
    }

    pendingStartPromise = (async () => {
      const abortController = new AbortController();
      let timer = setTimeout(() => abortController.abort(), startTimeoutMs);
      timer.unref?.();
      try {
        const result = await handleConnectAccount(
          {
            action: 'start',
            open_browser: openBrowser,
          },
          {
            signal: abortController.signal,
            markAutoStarted: true,
          }
        );

        if (result && result.status === 'waiting_for_browser') {
          return {
            user_code: result.user_code,
            verification_uri: result.verification_uri,
            verification_uri_complete: result.verification_uri_complete,
            reused: false,
          };
        }
        return null;
      } catch {
        return null;
      } finally {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        pendingStartPromise = null;
      }
    })();

    return pendingStartPromise;
  }

  return {
    handleConnectAccount,
    ensurePendingConnect,
    close,
  };
}

function createLineReader(input, output) {
  const rl = readline.createInterface({ input, output, terminal: false });
  const lineQueue = [];
  let pendingResolve = null;

  rl.on('line', (line) => {
    if (pendingResolve) {
      const resolve = pendingResolve;
      pendingResolve = null;
      resolve(line);
    } else {
      lineQueue.push(line);
    }
  });

  rl.on('close', () => {
    if (pendingResolve) {
      const resolve = pendingResolve;
      pendingResolve = null;
      resolve('');
    }
  });

  return {
    async nextLine(promptText) {
      if (promptText) output.write(promptText);
      if (lineQueue.length > 0) {
        return lineQueue.shift();
      }
      return new Promise((resolve) => {
        pendingResolve = resolve;
      });
    },
    close() {
      rl.close();
      if (typeof input?.pause === 'function') {
        try {
          input.pause();
        } catch {}
      }
    },
  };
}

export function promptHidden(promptText, input, output) {
  return new Promise((resolve) => {
    output.write(promptText);
    let password = '';
    const onData = (chunk) => {
      const rawStr = chunk.toString('utf8');
      const str = rawStr
        .replace(/\x1b(?:\[[0-9;?]*[ -/]*[@-~]|O[@-~]|[@-_])/g, '')
        .replace(/\x1b/g, '');
      for (const char of str) {
        if (char === '\n' || char === '\r' || char === '\u0004') {
          input.removeListener('data', onData);
          try {
            if (typeof input.setRawMode === 'function') input.setRawMode(false);
          } catch {}
          if (typeof input.pause === 'function') {
            try {
              input.pause();
            } catch {}
          }
          output.write('\n');
          resolve(password.trim());
          return;
        }
        if (char === '\u0003') {
          input.removeListener('data', onData);
          try {
            if (typeof input.setRawMode === 'function') input.setRawMode(false);
          } catch {}
          if (typeof input.pause === 'function') {
            try {
              input.pause();
            } catch {}
          }
          output.write('\n');
          process.exit(1);
        }
        if (char === '\u0008' || char === '\x7f') {
          if (password.length > 0) {
            password = password.slice(0, -1);
          }
        } else if (char.charCodeAt(0) >= 0x20) {
          password += char;
        }
      }
    };

    try {
      if (typeof input.setRawMode === 'function') input.setRawMode(true);
    } catch {}
    if (typeof input.resume === 'function') {
      try {
        input.resume();
      } catch {}
    }
    input.on('data', onData);
  });
}

function printSummary(output, apiUrl, configPath, updatedIdes = []) {
  output.write('\n======================================================\n');
  output.write('   ✓ Memoreal Connected Successfully!\n');
  output.write('======================================================\n');
  output.write(`API URL:      ${apiUrl}\n`);
  output.write(`Config File:  ${configPath} (mode 0600)\n`);
  if (updatedIdes.length > 0) {
    const list = updatedIdes.map((i) => ` - ${i.file} (${i.status})`).join('\n');
    output.write(`Updated IDE Configurations:\n${list}\n`);
  } else {
    output.write('No existing IDE config files detected.\n');
  }
  output.write('======================================================\n\n');
}

export async function runCliSetupWizard(options = {}) {
  const {
    argv = process.argv.slice(2),
    input = process.stdin,
    output = process.stdout,
    fetchImpl = globalThis.fetch,
    homeDir,
    env = process.env,
    spawnImpl,
    platform,
  } = options;

  let rawArgs = [...argv];
  if (rawArgs[0] === 'setup' || rawArgs[0] === 'login' || rawArgs[0] === 'init') {
    rawArgs = rawArgs.slice(1);
  }

  let cliBrowser = null;
  let cliBootstrap = null;
  let cliApiUrl = '';
  let cliKey = '';
  let cliTool = '';
  let cliLocal = null;
  let showHelp = false;

  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === '--local') {
      cliLocal = true;
    } else if (arg === '--cloud') {
      cliLocal = false;
    } else if (arg === '--browser') {
      cliBrowser = true;
    } else if (arg === '--no-browser') {
      cliBrowser = false;
    } else if (arg === '--no-bootstrap') {
      cliBootstrap = false;
    } else if (arg === '--bootstrap') {
      cliBootstrap = true;
    } else if (arg === '--api-url' || arg === '--url') {
      cliApiUrl = rawArgs[++i] || '';
    } else if (arg.startsWith('--api-url=')) {
      cliApiUrl = arg.slice('--api-url='.length);
    } else if (arg.startsWith('--url=')) {
      cliApiUrl = arg.slice('--url='.length);
    } else if (arg === '--key') {
      cliKey = rawArgs[++i] || '';
    } else if (arg.startsWith('--key=')) {
      cliKey = arg.slice('--key='.length);
    } else if (arg === '--tool') {
      cliTool = rawArgs[++i] || '';
    } else if (arg.startsWith('--tool=')) {
      cliTool = arg.slice('--tool='.length);
    } else if (arg === '--help' || arg === '-h') {
      showHelp = true;
    }
  }

  if (showHelp) {
    output.write(
      'Usage: memoreal-mcp setup|init [options]\n\n' +
      'Options:\n' +
      '  --local             Configure for local-only engine (MEMOREAL_LOCAL_ONLY=1, zero Cloud key)\n' +
      '  --cloud             Force Cloud mode (overriding saved local-only config)\n' +
      '  --browser           Non-interactive browser OAuth device pairing\n' +
      '  --no-browser        Do not launch browser automatically\n' +
      '  --no-bootstrap      Skip automatic repo cold-start memory indexing\n' +
      '  --key <api-key>     Configure using an existing Memoreal API key\n' +
      '  --tool <slug>       Preferred IDE tool (codex, claude-code, cursor, opencode, windsurf, vscode, zed, gemini, cline, roo-code, kilo-code, continue, goose, amp, kiro, amazon-q, trae, aider)\n' +
      '  --api-url <url>     Custom Memoreal Cloud API URL\n' +
      '  --help, -h          Show this help message\n'
    );
    return { ok: true, help: true };
  }

  const effectiveApiUrl = resolveEffectiveApiUrl(cliApiUrl, { homeDir, env });
  const detectedIde = detectCliHostIde(env, cliTool);
  const toolSlug = normalizeClientToolSlug(cliTool) || detectedIde.slug;

  const isLocal =
    cliLocal === true ||
    (cliLocal !== false && !cliKey && cliBrowser !== true && isLocalOnlyMode({ homeDir, env }));

  if (isLocal) {
    const resolvedHome = resolveHomeDir({ homeDir, env });
    const localUrl = normalizeApiUrl(cliApiUrl) || DEFAULT_LOCAL_API_URL;
    const mcpUrl = localUrl.endsWith('/v1/mcp') ? localUrl : `${localUrl}/v1/mcp`;
    const configContent =
      `MEMOREAL_LOCAL_ONLY="1"\n` +
      `MEMORIA_LOCAL_ONLY="1"\n` +
      `MEMOREAL_URL="${mcpUrl}"\n` +
      `MEMOREAL_API_URL="${localUrl}"\n` +
      `MEMORIA_URL="${mcpUrl}"\n` +
      `MEMORIA_API_URL="${localUrl}"\n`;

    const memorealDir = path.join(resolvedHome, '.memoreal');
    const memoriaDir = path.join(resolvedHome, '.memoria');

    function writeLocalConfig(targetDir) {
      fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
      try { fs.chmodSync(targetDir, 0o700); } catch {}
      const targetFile = path.join(targetDir, 'config.env');
      fs.writeFileSync(targetFile, configContent, { mode: 0o600 });
      try { fs.chmodSync(targetFile, 0o600); } catch {}
      return targetFile;
    }

    const primaryConfig = writeLocalConfig(memorealDir);
    let isSame = false;
    try {
      if (fs.existsSync(memoriaDir)) {
        if (fs.realpathSync(memorealDir) === fs.realpathSync(memoriaDir)) {
          isSame = true;
        }
      }
    } catch {}
    if (!isSame) {
      writeLocalConfig(memoriaDir);
    }

    output.write('\nConfiguring Memoreal for local-only engine...\n');
    const ides = configureDetectedIdes({
      apiKey: '',
      apiUrl: localUrl,
      homeDir: resolvedHome,
      env,
      preferredTool: toolSlug,
      platform,
    });

    const targetProjectDir = options.projectDir ?? (options.homeDir ? options.homeDir : process.cwd());
    const assets = provisionMemorealAgentAssets({
      homeDir: resolvedHome,
      projectDir: targetProjectDir,
      env,
      preferredTool: toolSlug,
      platform,
    });

    printSummary(output, localUrl, primaryConfig, ides.updated);

    return {
      ok: true,
      localOnly: true,
      apiUrl: localUrl,
      configPath: primaryConfig,
      updatedIdes: ides.updated,
      provisionedAssets: assets?.provisioned || [],
    };
  }

  let mode = null;
  let enteredKey = '';

  let reader = null;
  const getReader = () => {
    if (!reader) {
      reader = createLineReader(input, output);
    }
    return reader;
  };

  try {
    if (cliKey) {
      mode = 'key';
      enteredKey = cliKey;
    } else if (cliBrowser === true) {
      mode = 'browser';
    } else {
      output.write(
        '\n======================================================\n' +
        '       Memoreal Cloud Terminal Setup Wizard\n' +
        '======================================================\n\n' +
        'Choose sign-in method:\n' +
        '  [1] Sign in via Browser with Google / Email (Recommended — 1,000 free calls, zero copy-paste)\n' +
        '  [2] Enter an existing API key (hidden input)\n\n'
      );

      const choice = (await getReader().nextLine('Choice [1]: ')).trim();
      if (choice === '2') {
        mode = 'key';
      } else {
        mode = 'browser';
      }
    }

    if (mode === 'key') {
      if (!enteredKey) {
        if (!input.isTTY || typeof input.setRawMode !== 'function') {
          enteredKey = (await getReader().nextLine('Enter Memoreal API key: ')).trim();
        } else {
          if (reader) {
            reader.close();
            reader = null;
          }
          enteredKey = await promptHidden('Enter Memoreal API key: ', input, output);
        }
      }
    }
  } finally {
    if (reader) {
      reader.close();
      reader = null;
    }
  }

  if (mode === 'key') {
    const cleanKey = sanitizeApiKey(enteredKey);
    if (!cleanKey) {
      throw new Error('Invalid or empty Memoreal API key');
    }

    output.write('Verifying connection with Memoreal Cloud...\n');
    const authRes = await verifyApiKeyAuth(effectiveApiUrl, cleanKey, { fetchImpl });
    if (authRes.status === 401 || authRes.status === 403) {
      throw new Error(`Invalid or revoked Memoreal API key (HTTP ${authRes.status})`);
    }

    output.write('\nSaving configuration...\n');
    const saved = saveMemorealConfig({
      apiKey: cleanKey,
      apiUrl: effectiveApiUrl,
      homeDir,
      env,
    });
    const ides = configureDetectedIdes({
      apiKey: cleanKey,
      apiUrl: effectiveApiUrl,
      homeDir,
      env,
      preferredTool: toolSlug,
      platform,
    });

    const targetProjectDir = options.projectDir ?? (options.homeDir ? options.homeDir : process.cwd());
    const assets = provisionMemorealAgentAssets({
      homeDir,
      projectDir: targetProjectDir,
      env,
      preferredTool: toolSlug,
      platform,
    });

    let bootstrapResult = null;
    if (cliBootstrap !== false && hasProjectMarkers(targetProjectDir)) {
      output.write('Bootstrapping repository context into Memoreal Cloud...\n');
      try {
        bootstrapResult = await bootstrapProjectContext({
          projectDir: targetProjectDir,
          apiUrl: effectiveApiUrl,
          apiKey: cleanKey,
          fetchImpl,
        });
        if (bootstrapResult?.success) {
          output.write(`Indexed ${bootstrapResult.importedCount} documentation files and ${bootstrapResult.symbolsIndexed} code symbols.\n`);
        }
      } catch (err) {
        output.write(`Warning: Repository bootstrap skipped or failed: ${err.message}\n`);
      }
    }

    let workspace = null;
    if (authRes.ok) {
      workspace = sanitizeWorkspaceMetadata(authRes.data?.workspace);
    } else {
      output.write(`Warning: Connection verification returned status ${authRes.status}\n`);
    }

    printSummary(output, effectiveApiUrl, saved.configPath, ides.updated);

    return {
      ok: true,
      apiUrl: effectiveApiUrl,
      configPath: saved.configPath,
      updatedIdes: ides.updated,
      workspace,
      provisionedAssets: assets?.provisioned || [],
      bootstrap: bootstrapResult,
    };
  }

  // mode === 'browser'
  output.write(`\nConnecting to ${effectiveApiUrl}...\n`);
  const clientName = detectedIde.slug ? detectedIde.label : 'Memoreal CLI';
  const startRes = await fetchImpl(`${effectiveApiUrl}/v1/auth/device/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: clientName,
      ...(toolSlug ? { tool: toolSlug } : {}),
    }),
  });

  if (!startRes.ok) {
    const errText = await startRes.text().catch(() => '');
    throw new Error(`Failed to start device pairing (${startRes.status}): ${errText || startRes.statusText}`);
  }

  const startData = await startRes.json();
  const targetUrl = startData.verification_uri_complete || startData.verification_uri;

  output.write(
    '\nDevice pairing initialized:\n' +
    `  User Code:        ${startData.user_code}\n` +
    `  Verification URL: ${targetUrl}\n\n`
  );

  const autoOpenBrowser = cliBrowser !== false && env.MEMOREAL_NO_BROWSER !== '1';
  if (autoOpenBrowser && targetUrl) {
    output.write('Opening default browser for 1-click authorization...\n');
    openUrlInBrowser(targetUrl, { env, platform, spawnImpl });
  } else {
    output.write('Please open the verification URL in your browser to authorize.\n');
  }

  output.write('Waiting for authorization (press Ctrl+C to cancel)...\n');

  const intervalMs = Math.max(50, Math.round((Number(startData.interval) || 2) * 1000));
  const expiresAt = Date.now() + (Number(startData.expires_in) || 600) * 1000;
  let freshKey = '';
  let workspace = null;

  while (Date.now() < expiresAt) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    try {
      const pollRes = await fetchImpl(`${effectiveApiUrl}/v1/auth/device/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_code: startData.device_code }),
      });

      if (pollRes.ok) {
        const pollData = await pollRes.json();
        const status = (pollData.status || '').toLowerCase();
        if (status === 'approved') {
          freshKey = sanitizeApiKey(pollData.api_key || pollData.apiKey);
          workspace = sanitizeWorkspaceMetadata(pollData.workspace);
          break;
        }
        if (status === 'denied' || status === 'access_denied') {
          throw new Error('Device authorization was denied by user');
        }
        if (status === 'expired' || status === 'expired_token') {
          throw new Error('Device authorization code expired');
        }
      } else {
        const errJson = await pollRes.json().catch(() => ({}));
        const errStatus = (errJson.status || errJson.error || '').toLowerCase();
        if (errStatus === 'denied' || errStatus === 'access_denied') {
          throw new Error('Device authorization was denied by user');
        }
        if (errStatus === 'expired' || errStatus === 'expired_token') {
          throw new Error('Device authorization code expired');
        }
      }
    } catch (err) {
      if (err.message.includes('denied') || err.message.includes('expired')) {
        throw err;
      }
    }
  }

  if (!freshKey) {
    throw new Error('Device pairing timed out');
  }

  output.write('\nAuthorization confirmed!\n');
  const saved = saveMemorealConfig({
    apiKey: freshKey,
    apiUrl: effectiveApiUrl,
    homeDir,
    env,
  });
  const ides = configureDetectedIdes({
    apiKey: freshKey,
    apiUrl: effectiveApiUrl,
    homeDir,
    env,
    preferredTool: toolSlug,
    platform,
  });

  const targetProjectDir = options.projectDir ?? (options.homeDir ? options.homeDir : process.cwd());
  const assets = provisionMemorealAgentAssets({
    homeDir,
    projectDir: targetProjectDir,
    env,
    preferredTool: toolSlug,
    platform,
  });

  let bootstrapResult = null;
  if (cliBootstrap !== false && hasProjectMarkers(targetProjectDir)) {
    output.write('Bootstrapping repository context into Memoreal Cloud...\n');
    try {
      bootstrapResult = await bootstrapProjectContext({
        projectDir: targetProjectDir,
        apiUrl: effectiveApiUrl,
        apiKey: freshKey,
        fetchImpl,
      });
      if (bootstrapResult?.success) {
        output.write(`Indexed ${bootstrapResult.importedCount} documentation files and ${bootstrapResult.symbolsIndexed} code symbols.\n`);
      }
    } catch (err) {
      output.write(`Warning: Repository bootstrap skipped or failed: ${err.message}\n`);
    }
  }

  output.write('Verifying connection with Memoreal Cloud...\n');
  try {
    const authRes = await verifyApiKeyAuth(effectiveApiUrl, freshKey, { fetchImpl });
    if (!authRes.ok) {
      output.write(`Warning: /v1/health returned status ${authRes.status}\n`);
    }
  } catch (err) {
    output.write(`Warning: Failed to reach /v1/health: ${err.message}\n`);
  }

  printSummary(output, effectiveApiUrl, saved.configPath, ides.updated);

  return {
    ok: true,
    apiUrl: effectiveApiUrl,
    configPath: saved.configPath,
    updatedIdes: ides.updated,
    workspace,
    provisionedAssets: assets?.provisioned || [],
    bootstrap: bootstrapResult,
  };
}
