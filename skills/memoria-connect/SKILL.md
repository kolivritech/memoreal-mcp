---
name: memoria-connect
description: Connect this workspace to Memoreal Cloud via the 3-Click Interactive In-Chat Wizard (canonical: /memoreal-connect).
allowed-tools: Bash, AskUserQuestion
---

# /memoria-connect — 3-Click Interactive In-Chat Wizard

> **Note**: `/memoreal-connect` is the canonical command. `/memoria-connect` is maintained as a backward-compatible alias.

Authenticate and pair this IDE workspace with Memoreal Cloud (`https://memoreal.kolivri.com`) using RFC 8628 OAuth device pairing directly within chat.

**Security Invariant:** Never ask the user to paste raw API keys into chat or reveal secrets. All pairing occurs securely through the browser.

---

## 3-Click In-Chat Wizard Flow

Drive the onboarding flow using interactive questions via `AskUserQuestion` (in Claude Code) or `question` (in OpenCode & Cursor).

### Step 1: Connect Card

When unauthenticated or when the user invokes `/memoria-connect` (or `/memoreal-connect`), present the Step 1 card:

- **Prompt**: "Connect this workspace to Memoreal Cloud for deterministic long-term memory and code intelligence across sessions?"
- **Choices**:
  - `Connect in 1 Click via Google / Browser (Recommended)`
  - `Skip for this session`

If the user chooses `Skip for this session`, acknowledge politely and continue the session with local-only context.

---

### Step 2: Device Pairing & Verification Card

When the user chooses `Connect in 1 Click via Google / Browser (Recommended)`:

Auto-detect the current IDE environment:
- If running in OpenCode or `OPENCODE_SESSION_ID` is set: `tool: "opencode"`, `client_name: "OpenCode"`
- If running in Cursor: `tool: "cursor"`, `client_name: "Cursor"`
- If running in Claude Code: `tool: "claude-code"`, `client_name: "Claude Code"`
- Never hardcode "claude-code" when running in OpenCode.

#### Path A — `connect_account` MCP tool available (stdio MCP)

1. Call the `connect_account` MCP tool:
   ```json
   {
     "action": "start",
     "tool": "<detected-tool>",
     "client_name": "<Detected IDE>",
     "open_browser": true
   }
   ```
2. The tool starts background polling, attempts to open the default system browser, and returns `status: "waiting_for_browser"` with `user_code`, `verification_uri`, and `verification_uri_complete`.
3. Immediately output the clickable `verification_uri_complete` link and `user_code` in chat, noting that terminal/CLI IDEs (such as OpenCode CLI and Claude Code) complete automatically via device polling so no `opencode://` browser redirect is needed.
4. Immediately call `connect_account({ action: "wait", wait_timeout_sec: 120 })` in the next tool call (do NOT block on `"I clicked Authorize — Verify"` first; only show `"I clicked Authorize — Verify"` via `AskUserQuestion` / `question` if `wait` times out with `status: "waiting_for_browser"`).
5. If `connect_account` returns `status: "connected"`, the session credentials and IDE configs have been hot-reloaded automatically. Proceed directly to Step 3.
6. If `wait` times out with `status: "waiting_for_browser"`, present the Step 2 interactive verification card via `AskUserQuestion` (in Claude Code) or `question` (in OpenCode & Cursor):
   - **Prompt**: "Authorize Memoreal in your browser to complete pairing, then click below to verify."
   - **Choices**:
     - `I clicked Authorize — Verify`
   When the user confirms `I clicked Authorize — Verify`, call:
   ```json
   {
     "action": "status"
   }
   ```
   If `connect_account` returns `status: "connected"`, proceed to Step 3. If still waiting, offer verification once more.

#### Path B — OpenCode Remote HTTP MCP / Safe CLI Helper (when `connect_account` MCP tool is not loaded)

When using remote HTTP MCP in OpenCode or when the `connect_account` MCP tool is not loaded:

1. Run the safe helper via Bash:
   ```bash
   HELPER="${MEMOREAL_HOME:-$HOME}/.memoreal/bin/memoreal-connect-helper.mjs"; [ -f "$HELPER" ] || HELPER="${XDG_CONFIG_HOME:-$HOME/.config}/opencode/bin/memoreal-connect-helper.mjs"; node "$HELPER" start
   ```
2. Display `verification_uri_complete` and `user_code` in chat immediately, noting that terminal/CLI IDEs complete automatically via device polling so no `opencode://` browser redirect is needed.
3. Immediately run the helper `wait` command via Bash:
   ```bash
   HELPER="${MEMOREAL_HOME:-$HOME}/.memoreal/bin/memoreal-connect-helper.mjs"; [ -f "$HELPER" ] || HELPER="${XDG_CONFIG_HOME:-$HOME/.config}/opencode/bin/memoreal-connect-helper.mjs"; node "$HELPER" wait --timeout 180
   ```
   When it outputs `"status": "connected"`, `config.env` (`0600`) and `~/.config/opencode/opencode.json` (`headers.Authorization`) are already updated with zero secrets echoed to stdout — proceed directly to Step 3!

---

### Step 3: Repo Code-Graph Indexing Card

Once connected, prompt the user to initialize code-graph intelligence:

- **Prompt**: "Memoreal Cloud is connected! Would you like to index this repository's code graph now for intelligent symbol and caller recall?"
- **Choices**:
  - `Yes — Index repo now (Recommended)`
  - `Later`

If the user chooses `Yes — Index repo now (Recommended)`, run `bootstrap_project` (or `/memoreal-sync-code`) to build the semantic code graph. If `Later`, confirm that `build_context`, `encode_memory`, and `recall_memories` are immediately available without restarting the IDE.

---

### Safe Bash Device-Pairing Fallback (When connect_account MCP Tool Is Unavailable)

If the `connect_account` MCP tool is not yet loaded in the current environment or returns a tool lookup error, execute this zero-stdout-secret fallback via `Bash`. It performs RFC 8628 device authorization using pure `node -e` and `curl --proto =https --tlsv1.2` (no `jq` required), opens the browser, polls until authorized, persists credentials to `0600` config files, and emits ONLY `CONNECTED=true` without leaking secrets to stdout:

```bash
#!/usr/bin/env bash
set -euo pipefail

API_URL="${MEMOREAL_API_URL:-${MEMORIA_API_URL:-https://memoreal.kolivri.com}}"
MEMOREAL_DIR="$HOME/.memoreal"
MEMORIA_DIR="$HOME/.memoria"
mkdir -p -m 0700 "$MEMOREAL_DIR" "$MEMORIA_DIR"
AUTH_FILE="$MEMOREAL_DIR/.device_auth.json"
touch "$AUTH_FILE" && chmod 0600 "$AUTH_FILE"

# 1. Start device authorization
DETECTED_TOOL="claude-code"
DETECTED_CLIENT="Claude Code"
if [ -n "${OPENCODE_SESSION_ID:-}${OPENCODE:-}${OPENCODE_CONFIG_DIR:-}" ]; then
  DETECTED_TOOL="opencode"
  DETECTED_CLIENT="OpenCode"
elif [ -n "${CURSOR_TRACE_ID:-}" ]; then
  DETECTED_TOOL="cursor"
  DETECTED_CLIENT="Cursor"
elif [ -n "${CODEX_SANDBOX:-}${CODEX_HOME:-}" ]; then
  DETECTED_TOOL="codex"
  DETECTED_CLIENT="Codex"
fi
START_PAYLOAD=$(curl -sS --proto =https --tlsv1.2 --max-time 15 -X POST "$API_URL/v1/auth/device/start" \
  -H "Content-Type: application/json" \
  -d "{\"client_name\":\"$DETECTED_CLIENT\",\"tool\":\"$DETECTED_TOOL\"}")

PARSED=$(node -e '
  const p = JSON.parse(process.argv[1]);
  if (!p.device_code || !p.verification_uri) {
    console.error("Device auth initialization failed:", p.error || "unknown response");
    process.exit(1);
  }
  if (!/^[A-Za-z0-9_.-]+$/.test(p.device_code)) {
    console.error("Invalid device_code format received");
    process.exit(1);
  }
  const rawUri = p.verification_uri_complete || (p.user_code ? (p.verification_uri + (p.verification_uri.includes("?") ? "&" : "?") + "user_code=" + encodeURIComponent(p.user_code)) : p.verification_uri);
  if (!rawUri || !/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:|\/|$))/i.test(rawUri) || /[\s"'\`;&|\\<>]/.test(rawUri)) {
    console.error("Invalid or unsafe verification URI received");
    process.exit(1);
  }
  const vComplete = rawUri;
  console.log([
    p.device_code,
    p.user_code || "",
    p.verification_uri,
    vComplete,
    p.interval || 5,
    p.expires_in || 900
  ].join("\t"));
' "$START_PAYLOAD")

IFS=$'\t' read -r DEVICE_CODE USER_CODE VERIFY_URI VERIFY_COMPLETE INTERVAL EXPIRES_IN <<< "$PARSED"

# Save temporary session metadata (mode 0600)
node -e '
  const fs = require("fs");
  const deviceCode = process.argv[2];
  const vComplete = process.argv[5];
  if (!/^[A-Za-z0-9_.-]+$/.test(deviceCode) || !/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:|\/|$))/i.test(vComplete) || /[\s"'\`;&|\\<>]/.test(vComplete)) {
    process.exit(1);
  }
  fs.writeFileSync(process.argv[1], JSON.stringify({
    device_code: deviceCode,
    user_code: process.argv[3],
    verification_uri: process.argv[4],
    verification_uri_complete: vComplete,
    started_at: Date.now()
  }), { mode: 0o600 });
' "$AUTH_FILE" "$DEVICE_CODE" "$USER_CODE" "$VERIFY_URI" "$VERIFY_COMPLETE"

echo "Open your browser to authorize:"
echo "$VERIFY_COMPLETE"
if [ -n "$USER_CODE" ]; then
  echo "Confirmation Code: $USER_CODE"
fi

# 2. Attempt to open system browser
if command -v open >/dev/null 2>&1; then
  open "$VERIFY_COMPLETE" >/dev/null 2>&1 || true
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$VERIFY_COMPLETE" >/dev/null 2>&1 || true
elif command -v rundll32 >/dev/null 2>&1; then
  rundll32 url.dll,FileProtocolHandler "$VERIFY_COMPLETE" >/dev/null 2>&1 || true
fi

# 3. Poll for authorization
START_TIME=$(date +%s)
EXPIRES_AT=$((START_TIME + EXPIRES_IN))
POLL_INTERVAL="${INTERVAL:-5}"
[ "$POLL_INTERVAL" -lt 2 ] && POLL_INTERVAL=2

while [ "$(date +%s)" -lt "$EXPIRES_AT" ]; do
  sleep "$POLL_INTERVAL"

  POLL_RES=$(curl -sS --proto =https --tlsv1.2 --max-time 15 -X POST "$API_URL/v1/auth/device/poll" \
    -H "Content-Type: application/json" \
    -d "{\"device_code\":\"$DEVICE_CODE\"}")

  STATUS=$(node -e '
    try {
      const p = JSON.parse(process.argv[1]);
      const key = p.api_key || p.key;
      const isPlaceholder = (k) => !k || /^mem_dev_your_key_here$|^mem_dev_\.\.\.$|^your_api_key/i.test(k) || /^<.*>$/.test(k);
      const isValidKey = (k) => typeof k === "string" && /^[A-Za-z0-9_.-]+$/.test(k) && !isPlaceholder(k);
      if ((p.status === "connected" || p.status === "authorized" || key) && isValidKey(key)) {
        process.stdout.write("SUCCESS");
      } else if (p.status === "slow_down") {
        process.stdout.write("SLOW_DOWN");
      } else if (p.status === "waiting_for_browser" || p.status === "authorization_pending") {
        process.stdout.write("PENDING");
      } else {
        process.stdout.write("ERROR:" + (p.error || p.status || "failed"));
      }
    } catch (e) {
      process.stdout.write("ERROR:" + e.message);
    }
  ' "$POLL_RES")

  if [ "$STATUS" = "SUCCESS" ]; then
    # Securely persist API key to config files (mode 0600) without stdout echo
    node -e '
      const fs = require("fs");
      const path = require("path");
      const p = JSON.parse(process.argv[1]);
      const key = p.api_key || p.key;
      const isPlaceholder = (k) => !k || /^mem_dev_your_key_here$|^mem_dev_\.\.\.$|^your_api_key/i.test(k) || /^<.*>$/.test(k);
      if (!key || typeof key !== "string" || !/^[A-Za-z0-9_.-]+$/.test(key) || isPlaceholder(key)) {
        console.error("Invalid or placeholder API key received");
        process.exit(1);
      }
      const apiUrl = process.argv[2];
      const memorealDir = process.argv[3];
      const memoriaDir = process.argv[4];

      const content = `MEMOREAL_API_URL=${apiUrl}\nMEMOREAL_API_KEY=${key}\nMEMORIA_API_URL=${apiUrl}\nMEMORIA_API_KEY=${key}\n`;

      for (const dir of [memorealDir, memoriaDir]) {
        try {
          fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
          const envPath = path.join(dir, "config.env");
          fs.writeFileSync(envPath, content, { mode: 0o600 });
          fs.chmodSync(envPath, 0o600);
        } catch (_) {}
      }
    ' "$POLL_RES" "$API_URL" "$MEMOREAL_DIR" "$MEMORIA_DIR"

    # Also register with MCP if npx is available
    node -e '
      const { execSync } = require("child_process");
      const p = JSON.parse(process.argv[1]);
      const key = p.api_key || p.key;
      const isPlaceholder = (k) => !k || /^mem_dev_your_key_here$|^mem_dev_\.\.\.$|^your_api_key/i.test(k) || /^<.*>$/.test(k);
      if (key && typeof key === "string" && /^[A-Za-z0-9_.-]+$/.test(key) && !isPlaceholder(key)) {
        try {
          execSync("npx -y @kolivri/memoreal-mcp setup --key " + JSON.stringify(key) + " --no-bootstrap", { stdio: "ignore" });
        } catch (_) {}
      }
    ' "$POLL_RES" >/dev/null 2>&1 || true

    rm -f "$AUTH_FILE"
    echo "CONNECTED=true"
    exit 0
  elif [ "$STATUS" = "SLOW_DOWN" ]; then
    POLL_INTERVAL=$((POLL_INTERVAL + 5))
  elif [[ "$STATUS" == ERROR:* ]]; then
    echo "Pairing failed: ${STATUS#ERROR:}" >&2
    rm -f "$AUTH_FILE"
    exit 1
  fi
done

echo "Pairing timed out." >&2
rm -f "$AUTH_FILE"
exit 1
```
