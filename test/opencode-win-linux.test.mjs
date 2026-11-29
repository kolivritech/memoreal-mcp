import test, { describe, beforeEach, afterEach } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"

import {
  deriveNamespace,
  resolveCloudConfig,
  buildReadSuffix,
  buildWriteSuffix,
  buildEditSuffix,
  MemorealHooksPlugin,
  setup,
} from "../opencode/memoreal-hooks.js"

describe("WS-1: Windows Backslash & Linux XDG_CONFIG_HOME Support in OpenCode Hooks", () => {
  let tempDirs = []
  let envBackup

  beforeEach(() => {
    envBackup = { ...process.env }
  })

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) {
        delete process.env[key]
      }
    }
    Object.assign(process.env, envBackup)
    for (const d of tempDirs) {
      try {
        rmSync(d, { recursive: true, force: true })
      } catch {}
    }
    tempDirs = []
  })

  function makeTempDir(prefix = "memoreal-test-") {
    const dir = mkdtempSync(join(tmpdir(), prefix))
    tempDirs.push(dir)
    return dir
  }

  describe("Atomic Change 1: deriveNamespace Windows & Linux worktree normalization", () => {
    test("derives namespace from Windows path with .worktrees", () => {
      const ns1 = deriveNamespace("C:\\Users\\alice\\projects\\app\\.worktrees\\feat-1")
      assert.equal(ns1, "C-Users-alice-projects-app")

      const ns2 = deriveNamespace("C:\\Users\\alice\\repo\\.worktrees\\feat-1")
      assert.equal(ns2, "C-Users-alice-repo")
    })

    test("derives namespace from Windows path with .codex\\worktrees", () => {
      const ns = deriveNamespace("D:\\work\\repo\\.codex\\worktrees\\w1")
      assert.equal(ns, "D-work-repo")
    })

    test("derives namespace from Windows path with .claude\\worktrees and .opencode\\worktrees", () => {
      assert.equal(
        deriveNamespace("C:\\Users\\alice\\repo\\.claude\\worktrees\\feat-x"),
        "C-Users-alice-repo"
      )
      assert.equal(
        deriveNamespace("C:\\Users\\alice\\repo\\.opencode\\worktrees\\feat-y"),
        "C-Users-alice-repo"
      )
    })

    test("derives namespace from Linux path with .codex/worktrees", () => {
      const ns1 = deriveNamespace("/home/alice/app/.codex/worktrees/w1")
      assert.equal(ns1, "-home-alice-app")

      const ns2 = deriveNamespace("/home/alice/repo/.codex/worktrees/feat-1")
      assert.equal(ns2, "-home-alice-repo")
    })

    test("derives namespace from standard Windows and POSIX paths without worktrees", () => {
      assert.equal(deriveNamespace("C:\\Users\\alice\\repo"), "C-Users-alice-repo")
      assert.equal(deriveNamespace("C:/Users/alice/repo"), "C-Users-alice-repo")
      assert.equal(deriveNamespace("/home/alice/repo"), "-home-alice-repo")
      assert.equal(deriveNamespace("/Users/alice/repo/"), "-Users-alice-repo")
      assert.equal(deriveNamespace("C:\\Users\\alice\\repo\\"), "C-Users-alice-repo")
    })
  })

  describe("Atomic Change 1: Windows backslash detection in buildReadSuffix, buildWriteSuffix, buildEditSuffix", () => {
    let mockHome

    beforeEach(() => {
      mockHome = makeTempDir("memoreal-home-")
      const cfgDir = join(mockHome, ".memoreal")
      mkdirSync(cfgDir, { recursive: true })
      writeFileSync(
        join(cfgDir, "config.env"),
        "MEMOREAL_API_KEY=test_valid_api_key_12345\nMEMOREAL_API_URL=https://memoria.kolivri.com\n",
        "utf8"
      )
    })

    test("buildReadSuffix detects Windows backslash plan file paths", () => {
      const res = buildReadSuffix(
        "C:\\Users\\alice\\repo\\design-log\\001-plan.md",
        "test-ns",
        mockHome
      )
      assert.match(res, /\[memoreal-recall-doc\]/)
      assert.match(res, /Reading: C:\\Users\\alice\\repo\\design-log\\001-plan\.md/)
    })

    test("buildReadSuffix detects relative Windows backslash plan and doc files", () => {
      const planRes = buildReadSuffix("design-log\\001-plan.md", "test-ns", mockHome)
      assert.match(planRes, /\[memoreal-recall-doc\]/)
      assert.match(planRes, /Reading: design-log\\001-plan\.md/)

      const prdRes = buildReadSuffix("prd\\005-feature.md", "test-ns", mockHome)
      assert.match(prdRes, /\[memoreal-recall-doc\]/)

      const readmeRes = buildReadSuffix("README.md", "test-ns", mockHome)
      assert.match(readmeRes, /\[memoreal-recall-doc\]/)
      assert.match(readmeRes, /Reading: README\.md/)
    })

    test("buildReadSuffix detects Windows backslash README.md path", () => {
      const res = buildReadSuffix(
        "C:\\Users\\alice\\repo\\README.md",
        "test-ns",
        mockHome
      )
      assert.match(res, /\[memoreal-recall-doc\]/)
      assert.match(res, /Reading: C:\\Users\\alice\\repo\\README\.md/)
    })

    test("buildReadSuffix skips system skills with Windows backslashes", () => {
      const res1 = buildReadSuffix(
        "C:\\Users\\alice\\repo\\.claude\\skills\\foo\\SKILL.md",
        "test-ns",
        mockHome
      )
      assert.equal(res1, "")

      const res2 = buildReadSuffix(
        "C:\\Users\\alice\\AppData\\Roaming\\opencode\\skills\\bar\\SKILL.md",
        "test-ns",
        mockHome
      )
      assert.equal(res2, "")

      const res3 = buildReadSuffix(
        "/home/alice/.config/opencode/skills/baz/SKILL.md",
        "test-ns",
        mockHome
      )
      assert.equal(res3, "")
    })

    test("buildWriteSuffix emits encode-plan for Windows backslash plan paths", () => {
      const res = buildWriteSuffix(
        "C:\\Users\\alice\\repo\\design-log\\001-plan.md",
        "test-ns",
        mockHome
      )
      assert.match(res, /\[memoreal-encode-plan\]/)
      assert.match(res, /Plan file written: C:\\Users\\alice\\repo\\design-log\\001-plan\.md/)
    })

    test("buildWriteSuffix emits encode-doc for Windows backslash markdown files", () => {
      const res = buildWriteSuffix(
        "C:\\Users\\alice\\repo\\README.md",
        "test-ns",
        mockHome
      )
      assert.match(res, /\[memoreal-encode-doc\]/)
      assert.match(res, /Markdown document written: C:\\Users\\alice\\repo\\README\.md/)
    })

    test("buildWriteSuffix emits encode-code for Windows backslash code files", () => {
      const res = buildWriteSuffix(
        "C:\\Users\\alice\\repo\\src\\main.ts",
        "test-ns",
        mockHome
      )
      assert.match(res, /\[memoreal-encode-code\]/)
      assert.match(res, /Code file written: C:\\Users\\alice\\repo\\src\\main\.ts/)
    })

    test("buildEditSuffix emits encode-plan for Windows backslash plan paths", () => {
      const res = buildEditSuffix(
        "C:\\Users\\alice\\repo\\design-log\\001-plan.md",
        "test-ns",
        mockHome
      )
      assert.match(res, /\[memoreal-encode-plan\]/)
      assert.match(res, /Plan file updated: C:\\Users\\alice\\repo\\design-log\\001-plan\.md/)
    })

    test("buildEditSuffix emits encode-doc for Windows backslash markdown files", () => {
      const res = buildEditSuffix(
        "C:\\Users\\alice\\repo\\README.md",
        "test-ns",
        mockHome
      )
      assert.match(res, /\[memoreal-encode-doc\]/)
      assert.match(res, /Markdown document edited: C:\\Users\\alice\\repo\\README\.md/)
    })

    test("buildEditSuffix emits encode-code for Windows backslash code files", () => {
      const res = buildEditSuffix(
        "C:\\Users\\alice\\repo\\src\\main.ts",
        "test-ns",
        mockHome
      )
      assert.match(res, /\[memoreal-encode-code\]/)
      assert.match(res, /Code file edited: C:\\Users\\alice\\repo\\src\\main\.ts/)
    })
  })

  describe("Atomic Change 2: resolveCloudConfig with USERPROFILE and XDG_CONFIG_HOME", () => {
    test("resolves config when HOME is unset and USERPROFILE points to Windows user directory", () => {
      const winUserDir = makeTempDir("win-user-")
      const memDir = join(winUserDir, ".memoreal")
      mkdirSync(memDir, { recursive: true })
      writeFileSync(
        join(memDir, "config.env"),
        "MEMOREAL_API_KEY=win_user_api_key_777\nMEMOREAL_API_URL=https://custom-win.memoria.kolivri.com\n",
        "utf8"
      )

      delete process.env.MEMOREAL_HOME
      delete process.env.HOME
      delete process.env.MEMOREAL_API_KEY
      delete process.env.MEMORIA_API_KEY
      delete process.env.MEMOREAL_API_URL
      delete process.env.MEMORIA_API_URL
      delete process.env.XDG_CONFIG_HOME
      process.env.USERPROFILE = winUserDir

      const cfg = resolveCloudConfig()
      assert.equal(cfg.apiKey, "win_user_api_key_777")
      assert.equal(cfg.apiUrl, "https://custom-win.memoria.kolivri.com")
    })

    test("resolves config when XDG_CONFIG_HOME is set on Linux", () => {
      const xdgDir = makeTempDir("xdg-home-")
      const memDir = join(xdgDir, "memoreal")
      mkdirSync(memDir, { recursive: true })
      writeFileSync(
        join(memDir, "config.env"),
        "MEMOREAL_API_KEY=xdg_api_key_888\n",
        "utf8"
      )

      const emptyHome = makeTempDir("empty-home-")
      delete process.env.MEMOREAL_HOME
      delete process.env.MEMOREAL_API_KEY
      delete process.env.MEMORIA_API_KEY
      process.env.HOME = emptyHome
      delete process.env.USERPROFILE
      process.env.XDG_CONFIG_HOME = xdgDir

      const cfg = resolveCloudConfig()
      assert.equal(cfg.apiKey, "xdg_api_key_888")
    })

    test("resolves config with export prefix in config.env", () => {
      const customHome = makeTempDir("export-home-")
      const memDir = join(customHome, ".memoreal")
      mkdirSync(memDir, { recursive: true })
      writeFileSync(
        join(memDir, "config.env"),
        'export MEMOREAL_API_KEY="mem_dev_exported"\nexport MEMOREAL_API_URL="https://custom.memoria.kolivri.com"\n',
        "utf8"
      )

      delete process.env.MEMOREAL_HOME
      delete process.env.MEMOREAL_API_KEY
      delete process.env.MEMORIA_API_KEY
      delete process.env.MEMOREAL_API_URL
      delete process.env.MEMORIA_API_URL
      delete process.env.USERPROFILE
      delete process.env.XDG_CONFIG_HOME
      process.env.HOME = customHome

      const cfg = resolveCloudConfig()
      assert.equal(cfg.apiKey, "mem_dev_exported")
      assert.equal(cfg.apiUrl, "https://custom.memoria.kolivri.com")
    })
  })

  describe("Integration: OpenCode hooks with Windows backslash tool execution", () => {
    let mockHome

    beforeEach(() => {
      mockHome = makeTempDir("memoreal-plugin-home-")
      const cfgDir = join(mockHome, ".memoreal")
      mkdirSync(cfgDir, { recursive: true })
      writeFileSync(
        join(cfgDir, "config.env"),
        "MEMOREAL_API_KEY=test_plugin_key_999\n",
        "utf8"
      )
      process.env.MEMOREAL_HOME = mockHome
      delete process.env.PRD_FLASH_LEAF_WORKER
    })

    test("MemorealHooksPlugin tool hook handles Windows backslash file path", async () => {
      const plugin = await MemorealHooksPlugin({
        directory: "C:\\Users\\alice\\projects\\app\\.worktrees\\feat-1",
      })

      const readOutput = { output: "File content here" }
      await plugin["tool.execute.after"](
        {
          sessionID: "s-1",
          tool: "read",
          args: { path: "C:\\Users\\alice\\projects\\app\\design-log\\001-plan.md" },
        },
        readOutput
      )
      assert.match(readOutput.output, /\[memoreal-recall-doc\]/)
      assert.match(readOutput.output, /namespace: C-Users-alice-projects-app/)

      const writeOutput = { output: "Write completed" }
      await plugin["tool.execute.after"](
        {
          sessionID: "s-1",
          tool: "write",
          args: { path: "C:\\Users\\alice\\projects\\app\\README.md" },
        },
        writeOutput
      )
      assert.match(writeOutput.output, /\[memoreal-encode-doc\]/)
      assert.match(writeOutput.output, /namespace: C-Users-alice-projects-app/)
    })

    test("setup V2 tool hook handles Windows backslash file path", async () => {
      const hooks = {}
      const mockCtx = {
        location: { directory: "D:\\work\\repo\\.codex\\worktrees\\w1" },
        session: {
          hook: async () => {},
          get: async () => ({ id: "s-2" }),
        },
        tool: {
          hook: async (name, handler) => {
            hooks[name] = handler
          },
        },
        event: {
          subscribe: () => ({
            [Symbol.asyncIterator]: async function* () {},
          }),
        },
      }

      await setup(mockCtx)
      assert.ok(hooks["execute.after"])

      const readEvent = {
        sessionID: "s-2",
        status: "completed",
        tool: "read",
        input: { path: "D:\\work\\repo\\design-log\\001-plan.md" },
        result: { content: "Original read output" },
      }
      await hooks["execute.after"](readEvent)
      assert.match(readEvent.result.content, /\[memoreal-recall-doc\]/)
      assert.match(readEvent.result.content, /namespace: D-work-repo/)
    })
  })
})
