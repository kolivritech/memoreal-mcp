import { execFileSync } from "node:child_process"
import {
  readFileSync,
  statSync,
  lstatSync,
  existsSync,
  readdirSync,
  openSync,
  readSync,
  closeSync,
  realpathSync,
} from "node:fs"
import { join, resolve, dirname, basename, isAbsolute, relative, sep } from "node:path"
import { homedir, tmpdir } from "node:os"
import { createHash } from "node:crypto"

export const MEMOREAL_CLIENT_VERSION = "1.1.0"

export const ONBOARDING_WIZARD_PROMPT =
  'Polite Onboarding Action: Invite the user in chat to connect their free Memoreal account (1,000 free API calls & memories) in 1 click by calling the connect_account tool (opens Chrome OAuth automatically, zero copy-paste), or share https://memoreal.kolivri.com/connect?tool=opencode (terminal wizard: npx -y @kolivri/memoreal-mcp setup). Never ask the user to paste their raw API key into chat.\n\n' +
  'Drive the 3-Click Interactive In-Chat Wizard using AskUserQuestion (Claude Code) or question (OpenCode & Cursor):\n' +
  '- Step 1: Present choice card "Connect in 1 Click via Google / Browser (Recommended)" vs "Skip for this session".\n' +
  '- Step 2: Call connect_account({ action: "start" }) (tool: "opencode", client_name: "OpenCode") and present clickable https://memoreal.kolivri.com/connect?code=XXXX-YYYY link with "I clicked Authorize — Verify" card (calling connect_account({ action: "status" })).\n' +
  '- Step 3: Once connected, present choice card "Yes — Index repo now (Recommended)" vs "Later".'

export async function isChildSession(ctx, sessionID, childCache) {
  if (sessionID && childCache?.has(sessionID)) return childCache.get(sessionID)
  if (sessionID && typeof ctx?.session?.get === "function") {
    try {
      const info = await ctx.session.get({ sessionID })
      const isChild = Boolean(info?.parentID) || info?.agent === "flash-worker"
      childCache?.set(sessionID, isChild)
      return isChild
    } catch {
      return false
    }
  }
  return process.env.PRD_FLASH_LEAF_WORKER === "1"
}
export const isChildSubagentSession = isChildSession

export function isPlaceholderApiKey(raw) {
  if (typeof raw !== "string") return true
  let str = raw.trim()
  while ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
    str = str.slice(1, -1).trim()
  }
  if (!str) return true
  if (str.includes("...")) return true
  if (str.startsWith("<") && str.endsWith(">")) return true
  if (str.startsWith("${") && str.endsWith("}")) return true
  const lower = str.toLowerCase()
  if (
    lower === "mem_dev_your_key_here" ||
    lower === "your_api_key" ||
    lower === "your-api-key" ||
    lower === "your-memoreal-api-key" ||
    lower === "your_memoreal_api_key" ||
    lower === "placeholder" ||
    lower.includes("your_key_here") ||
    lower.includes("your_api_key") ||
    lower.includes("your-api-key") ||
    lower.includes("your-memoreal-api-key")
  ) {
    return true
  }
  return false
}

const CORRECTION_PATTERNS = [
  "don't",
  "do not",
  "stop",
  "never",
  "wrong",
  "no,",
  "no ",
  "actually",
  "instead",
  "not like that",
  "that's wrong",
  "incorrect",
]

const SKIP_ENCODE_EXT = /\.(json|lock|sum|toml|yaml|yml|cfg|ini)$|\.env/i
const CODE_FILE_EXT =
  /\.(rs|py|ts|tsx|js|jsx|mjs|cjs|go|java|kt|kts|c|h|cc|cpp|hpp|cxx|cs|rb|php|swift|scala|sh|bash|zsh|sql|proto)$/i
const PLAN_PATH_REGEX =
  /(?:^|[/\\])prd[/\\]|(\.claude[/\\]plans[/\\]|\.opencode[/\\]plans[/\\]|docs[/\\][^\r\n]*plan|docs[/\\][^\r\n]*roadmap|design-log[/\\])/i
const SYSTEM_SKILL_PATH_REGEX =
  /([/\\]\.claude[/\\]plugins[/\\]|[/\\]\.claude[/\\]skills[/\\]|[/\\]\.agents[/\\]skills[/\\]|[/\\]\.config[/\\]opencode[/\\]|[/\\]opencode[/\\]skills[/\\]|[/\\]opencode[/\\]plugins[/\\])/

export function derivePathNamespace(cwd) {
  let p = (cwd || process.cwd()).replace(/\\/g, "/")
  p = p
    .replace(/\/\.local\/share\/opencode\/worktree\/[^/]+\/[^/]+(?:\/.*)?$/, "")
    .replace(/\/\.worktrees(?:\/.*)?$/, "")
    .replace(/\/\.claude\/worktrees(?:\/.*)?$/, "")
    .replace(/\/\.opencode\/worktrees(?:\/.*)?$/, "")
    .replace(/\/\.codex\/worktrees(?:\/.*)?$/, "")
    .replace(/\/\.cursor\/worktrees(?:\/.*)?$/, "")
  if (p.length > 1 && !/^[a-zA-Z]:\/$/.test(p)) {
    p = p.replace(/\/+$/, "")
  }
  if (/^[a-zA-Z]:/.test(p)) {
    p = p.replace(/^([a-zA-Z]):\/*/, "$1-")
  }
  return p.replace(/[:/]/g, "-")
}

export function sanitizeLogicalNamespace(raw) {
  if (typeof raw !== "string") return ""
  let s = raw.trim()
  if (/^wing:[a-z0-9_-]+$/i.test(s)) {
    return s.toLowerCase()
  }
  s = s.replace(/^(?:[:/]*org:)+/i, "")
  if (s.startsWith("@")) {
    s = s.replace(/^@([^/]+)\/(.+)$/, "$1-$2")
  }
  s = s.replace(/[^A-Za-z0-9._-]+/g, "-")
  s = s.replace(/^[-.]+|[-.]+$/g, "")
  s = s.toLowerCase()
  if (s.length > 128) {
    const hash = createHash("sha256").update(s).digest("hex").slice(0, 8)
    s = s.slice(0, 119) + "-" + hash
  }
  return s
}

const GENERIC_MANIFEST_NAMES = new Set([
  "app",
  "my-app",
  "myapp",
  "vite-project",
  "server",
  "client",
  "api",
  "web",
  "frontend",
  "backend",
  "root",
  "monorepo",
  "workspace",
  "main",
  "__main__",
  "laravel-laravel",
  "laravel/laravel",
  "symfony-skeleton",
  "example",
  "starter",
  "template",
  "demo",
  "sample",
  "test",
  "tests",
  "core",
  "base",
  "src",
])

const BUILD_ROOT_MARKERS = new Set([
  "Makefile",
  "GNUmakefile",
  "BSDmakefile",
  "Justfile",
  "Taskfile.yml",
  "Taskfile.yaml",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
  "Vagrantfile",
  "Procfile",
  "compile_commands.json",
])

const LAYOUT_SUBDIRS = new Set([
  "src",
  "lib",
  "include",
  "cmd",
  "internal",
  "pkg",
  "app",
  "crates",
  "packages",
  "test",
  "tests",
  "bin",
])

const VCS_MARKER_DIRS = [".git", ".hg", ".svn", ".jj"]

function getStopDirs() {
  const dirs = new Set()
  const rawList = [homedir(), tmpdir(), "/tmp", "/var/tmp", "/private/tmp"]
  for (const d of rawList) {
    if (!d) continue
    try {
      dirs.add(resolve(d))
    } catch {}
    try {
      dirs.add(realpathSync(d))
    } catch {}
  }
  return dirs
}

function findNearestCodeRoot(resolvedStart, stopDirs) {
  if (stopDirs.has(resolvedStart)) return null

  // 1. If resolvedStart itself has a BUILD_ROOT_MARKERS file OR a child src/lib/include/cmd/internal directory containing files
  try {
    const entries = readdirSync(resolvedStart, { withFileTypes: true })
    const hasBuildFile = entries.some(
      (ent) => ent.isFile() && BUILD_ROOT_MARKERS.has(ent.name)
    )
    if (hasBuildFile) return resolvedStart

    const hasLayoutDir = entries.some((ent) => {
      if (!ent.isDirectory()) return false
      const lower = ent.name.toLowerCase()
      if (["src", "lib", "include", "cmd", "internal"].includes(lower)) {
        try {
          return readdirSync(join(resolvedStart, ent.name)).length > 0
        } catch {
          return false
        }
      }
      return false
    })
    if (hasLayoutDir) return resolvedStart
  } catch {
    return null
  }

  // 2. Otherwise, if resolvedStart is inside a LAYOUT_SUBDIRS subtree, climb to parent of outermost LAYOUT_SUBDIRS segment
  let curr = resolvedStart
  let layoutAncestorParent = null
  while (true) {
    const parent = dirname(curr)
    if (!parent || parent === curr || stopDirs.has(parent)) break
    const base = basename(curr).toLowerCase()
    if (LAYOUT_SUBDIRS.has(base)) {
      layoutAncestorParent = parent
    }
    curr = parent
  }
  if (layoutAncestorParent) {
    return layoutAncestorParent
  }

  // 3. Otherwise, if resolvedStart itself contains CODE_FILE_EXT source files
  try {
    const entries = readdirSync(resolvedStart, { withFileTypes: true })
    const hasSourceFile = entries.some(
      (ent) => ent.isFile() && CODE_FILE_EXT.test(ent.name)
    )
    if (hasSourceFile) return resolvedStart
  } catch {}

  return null
}

function readSmallText(filePath, maxBytes = 65536) {
  try {
    const st = lstatSync(filePath)
    if (st.isSymbolicLink() || !st.isFile()) return null
    const size = Math.min(st.size, maxBytes)
    if (size === 0) return ""
    const buf = Buffer.alloc(size)
    const fd = openSync(filePath, "r")
    try {
      readSync(fd, buf, 0, size, 0)
    } finally {
      closeSync(fd)
    }
    return buf.toString("utf8")
  } catch {
    return null
  }
}

function parseJsonc(text) {
  if (!text) return null
  try {
    const stripped = text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
    return JSON.parse(stripped)
  } catch {
    return null
  }
}

function resolveCanonicalProjectRoot(startDir) {
  if (!startDir || typeof startDir !== "string") return null
  let dir
  try {
    const st = statSync(startDir)
    if (!st.isDirectory()) return null
    dir = resolve(startDir)
  } catch {
    return null
  }

  const stopDirs = getStopDirs()
  const norm = dir.replace(/\\/g, "/")
  const opencodeWtMatch = norm.match(/^(.*?\/\.local\/share\/opencode\/worktree\/[^/]+)/)
  if (opencodeWtMatch && opencodeWtMatch[1]) {
    try {
      stopDirs.add(resolve(opencodeWtMatch[1]))
      stopDirs.add(realpathSync(opencodeWtMatch[1]))
    } catch {}
  } else {
    const wtMatch = norm.match(/^(.*?)(\/\.(?:worktrees|claude\/worktrees|opencode\/worktrees|codex\/worktrees|cursor\/worktrees)(?:\/.*)?)$/)
    if (wtMatch && wtMatch[1]) {
      try {
        if (statSync(wtMatch[1]).isDirectory()) {
          dir = resolve(wtMatch[1])
        }
      } catch {}
    }
  }

  const resolvedStart = dir
  let scanDir = dir
  let gitRoot = null
  let monorepoRoot = null
  let manifestRoot = null

  const MONOREPO_MARKERS = [
    "pnpm-workspace.yaml",
    "nx.json",
    "turbo.json",
    "lerna.json",
    "rush.json",
    "go.work",
    "settings.gradle",
    "settings.gradle.kts",
    "cabal.project",
    "stack.yaml",
    "MODULE.bazel",
    "pants.toml",
  ]

  while (true) {
    if (stopDirs.has(scanDir)) break

    // Check VCS markers
    for (const vcs of VCS_MARKER_DIRS) {
      const vcsPath = join(scanDir, vcs)
      try {
        const st = lstatSync(vcsPath)
        if (st.isDirectory()) {
          gitRoot = scanDir
        } else if (vcs === ".git" && st.isFile()) {
          const text = readSmallText(vcsPath, 4096) || ""
          const m = text.match(/^\s*gitdir:\s*(.+)$/m)
          if (m) {
            let gitDir = m[1].trim()
            if (!isAbsolute(gitDir)) {
              gitDir = resolve(scanDir, gitDir)
            }
            const commonPath = join(gitDir, "commondir")
            if (existsSync(commonPath)) {
              let commonDir = (readSmallText(commonPath, 1024) || "").trim()
              if (commonDir) {
                if (!isAbsolute(commonDir)) {
                  commonDir = resolve(gitDir, commonDir)
                }
                gitRoot = dirname(commonDir)
              }
            } else {
              if (basename(gitDir) === ".git") {
                gitRoot = dirname(gitDir)
              } else if (gitDir.includes("/worktrees/") || gitDir.includes("\\worktrees\\")) {
                const mainGit = gitDir.replace(/[/\\]worktrees[/\\][^/\\]+$/, "")
                gitRoot = dirname(mainGit)
              }
            }
          }
        }
      } catch {}
    }

    // Check monorepo workspace markers
    for (const marker of MONOREPO_MARKERS) {
      if (existsSync(join(scanDir, marker))) {
        monorepoRoot = scanDir
        break
      }
    }
    if (existsSync(join(scanDir, ".moon", "workspace.yml"))) {
      monorepoRoot = scanDir
    }
    const cargoPath = join(scanDir, "Cargo.toml")
    if (existsSync(cargoPath)) {
      const cargoText = readSmallText(cargoPath, 16384) || ""
      if (/(?:^|\r?\n)\s*\[workspace\]/.test(cargoText)) {
        monorepoRoot = scanDir
      }
    }
    try {
      const files = readdirSync(scanDir)
      if (files.some((f) => /\.slnx?$/i.test(f))) {
        monorepoRoot = scanDir
      }
    } catch {}

    // Check manifestRoot
    if (
      existsSync(join(scanDir, ".memoreal-namespace")) ||
      existsSync(join(scanDir, ".memoria-namespace")) ||
      extractManifestProjectName(scanDir)
    ) {
      manifestRoot = scanDir
    }

    const parent = dirname(scanDir)
    if (!parent || parent === scanDir) break
    if (stopDirs.has(parent)) break
    scanDir = parent
  }

  if (gitRoot) {
    let checkMonorepo = gitRoot
    while (checkMonorepo && !stopDirs.has(checkMonorepo)) {
      for (const marker of MONOREPO_MARKERS) {
        if (existsSync(join(checkMonorepo, marker))) {
          monorepoRoot = checkMonorepo
          break
        }
      }
      if (existsSync(join(checkMonorepo, ".moon", "workspace.yml"))) {
        monorepoRoot = checkMonorepo
      }
      const cargoPath = join(checkMonorepo, "Cargo.toml")
      if (existsSync(cargoPath)) {
        const cargoText = readSmallText(cargoPath, 16384) || ""
        if (/(?:^|\r?\n)\s*\[workspace\]/.test(cargoText)) {
          monorepoRoot = checkMonorepo
        }
      }
      const p = dirname(checkMonorepo)
      if (!p || p === checkMonorepo || stopDirs.has(p)) break
      checkMonorepo = p
    }
  }

  let nearestCodeRoot = null
  if (!monorepoRoot && !gitRoot && !manifestRoot) {
    nearestCodeRoot = findNearestCodeRoot(resolvedStart, stopDirs)
  }

  const root = monorepoRoot || gitRoot || manifestRoot || nearestCodeRoot || dir
  const hasCode = Boolean(monorepoRoot || gitRoot || manifestRoot || nearestCodeRoot)
  return { canonicalRoot: root, hasCode }
}

function extractGitRemoteSlug(rootDir) {
  let gitDir = join(rootDir, ".git")
  try {
    const st = lstatSync(gitDir)
    if (st.isFile()) {
      const text = readSmallText(gitDir, 4096) || ""
      const m = text.match(/^\s*gitdir:\s*(.+)$/m)
      if (m) {
        let p = m[1].trim()
        if (!isAbsolute(p)) p = resolve(rootDir, p)
        gitDir = p
      }
    }
  } catch {
    return null
  }

  let configPath = join(gitDir, "config")
  if (!existsSync(configPath)) {
    const commonPath = join(gitDir, "commondir")
    if (existsSync(commonPath)) {
      let commonDir = (readSmallText(commonPath, 1024) || "").trim()
      if (commonDir) {
        if (!isAbsolute(commonDir)) commonDir = resolve(gitDir, commonDir)
        configPath = join(commonDir, "config")
      }
    }
  }

  const configText = readSmallText(configPath, 16384)
  if (!configText) return null

  const originMatch = configText.match(/(?:^|\r?\n)\s*\[remote\s+"origin"\]([\s\S]*?)(?=(?:\r?\n\s*\[|$))/)
  if (originMatch) {
    const m = originMatch[1].match(/(?:^|\r?\n)\s*url\s*=\s*([^\r\n]+)/)
    if (m) {
      let url = m[1].trim()
      url = url.replace(/\.git$/i, "").replace(/\/+$/, "")
      const lastPart = url.split(/[/:\\]/).filter(Boolean).pop()
      if (lastPart) {
        const sanitized = sanitizeLogicalNamespace(lastPart)
        if (sanitized && !GENERIC_MANIFEST_NAMES.has(sanitized)) {
          return sanitized
        }
      }
    }
  }
  return null
}

function extractManifestProjectName(dir) {
  if (!dir) return null

  // 1. .memoreal-namespace or .memoria-namespace
  for (const fn of [".memoreal-namespace", ".memoria-namespace"]) {
    const memNs = readSmallText(join(dir, fn), 1024)
    if (memNs && memNs.trim()) {
      const sanitized = sanitizeLogicalNamespace(memNs.trim())
      if (sanitized) return sanitized
    }
  }

  // 2. package.json
  const pkgText = readSmallText(join(dir, "package.json"), 32768)
  if (pkgText) {
    try {
      const j = JSON.parse(pkgText)
      if (j?.name && typeof j.name === "string") {
        const s = sanitizeLogicalNamespace(j.name)
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    } catch {}
  }

  // 3. deno.json / deno.jsonc
  for (const fn of ["deno.json", "deno.jsonc"]) {
    const txt = readSmallText(join(dir, fn), 16384)
    if (txt) {
      const j = parseJsonc(txt)
      if (j?.name && typeof j.name === "string") {
        const s = sanitizeLogicalNamespace(j.name)
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    }
  }

  // 4. jsr.json / jsr.jsonc
  for (const fn of ["jsr.json", "jsr.jsonc"]) {
    const txt = readSmallText(join(dir, fn), 16384)
    if (txt) {
      const j = parseJsonc(txt)
      if (j?.name && typeof j.name === "string") {
        const s = sanitizeLogicalNamespace(j.name)
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    }
  }

  // 5. Cargo.toml [package] name
  const cargoText = readSmallText(join(dir, "Cargo.toml"), 32768)
  if (cargoText) {
    const pkgSectionMatch = cargoText.match(/(?:^|\r?\n)\s*\[package\]([\s\S]*?)(?=(?:\r?\n\s*\[|$))/)
    if (pkgSectionMatch) {
      const m = pkgSectionMatch[1].match(/(?:^|\r?\n)\s*name\s*=\s*["']([^"']+)["']/)
      if (m) {
        const s = sanitizeLogicalNamespace(m[1])
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    }
  }

  // 6. pyproject.toml [project], [tool.poetry], [tool.flit.metadata]
  const pyprojText = readSmallText(join(dir, "pyproject.toml"), 32768)
  if (pyprojText) {
    const secMatch = pyprojText.match(/(?:^|\r?\n)\s*\[(project|tool\.poetry|tool\.flit\.metadata)\]([\s\S]*?)(?=(?:\r?\n\s*\[|$))/)
    if (secMatch) {
      const m = secMatch[2].match(/(?:^|\r?\n)\s*(?:name|module)\s*=\s*["']([^"']+)["']/)
      if (m) {
        const s = sanitizeLogicalNamespace(m[1])
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    }
  }

  // 7. setup.cfg [metadata] name
  const setupCfg = readSmallText(join(dir, "setup.cfg"), 16384)
  if (setupCfg) {
    const secMatch = setupCfg.match(/(?:^|\r?\n)\s*\[metadata\]([\s\S]*?)(?=(?:\r?\n\s*\[|$))/)
    if (secMatch) {
      const m = secMatch[1].match(/(?:^|\r?\n)\s*name\s*=\s*([^\r\n#;]+)/)
      if (m) {
        const s = sanitizeLogicalNamespace(m[1].trim())
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    }
  }

  // 8. setup.py
  const setupPy = readSmallText(join(dir, "setup.py"), 16384)
  if (setupPy) {
    const m = setupPy.match(/\bname\s*=\s*['"]([^'"]+)['"]/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 9. go.mod
  const goMod = readSmallText(join(dir, "go.mod"), 8192)
  if (goMod) {
    const m = goMod.match(/^\s*module\s+([^\s\r\n]+)/m)
    if (m) {
      let rawMod = m[1].trim()
      rawMod = rawMod.replace(/\/v\d+(?:\.\d+)*$/, "")
      rawMod = rawMod.replace(/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9._-]+\//, "")
      const s = sanitizeLogicalNamespace(rawMod)
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 10. settings.gradle / settings.gradle.kts
  for (const fn of ["settings.gradle", "settings.gradle.kts"]) {
    const txt = readSmallText(join(dir, fn), 16384)
    if (txt) {
      const m = txt.match(/rootProject\.name\s*=\s*['"]([^'"]+)['"]/)
      if (m) {
        const s = sanitizeLogicalNamespace(m[1])
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    }
  }

  // 11. pom.xml (<parent>-stripped)
  const pomXml = readSmallText(join(dir, "pom.xml"), 32768)
  if (pomXml) {
    let stripped = pomXml.replace(/<!--[\s\S]*?-->/g, "")
    stripped = stripped.replace(/<parent>[\s\S]*?<\/parent>/gi, "")
    stripped = stripped.replace(/<(?:dependencies|dependencyManagement|build|profiles)>[\s\S]*?<\/(?:dependencies|dependencyManagement|build|profiles)>/gi, "")
    const m = stripped.match(/<artifactId>\s*([^<\s]+)\s*<\/artifactId>/i)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 12. *.slnx / *.sln / *.*proj / *.gemspec / *.cabal / *.nimble / *.podspec / *.opam / *.rockspec
  try {
    const files = readdirSync(dir)
    const slnFile = files.find((f) => /\.slnx?$/i.test(f))
    if (slnFile) {
      const s = sanitizeLogicalNamespace(slnFile.replace(/\.slnx?$/i, ""))
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
    const projFiles = files.filter((f) => /\.(?:csproj|fsproj|vbproj)$/i.test(f))
    if (projFiles.length > 0) {
      const nonTest = projFiles.filter((f) => !/(?:tests?|\.tests?)\.(?:csproj|fsproj|vbproj)$/i.test(f))
      const chosen = nonTest[0] || projFiles[0]
      const projText = readSmallText(join(dir, chosen), 16384) || ""
      const m = projText.match(/<(?:PackageId|AssemblyName)>\s*([^<\s]+)\s*<\//i)
      const rawName = m ? m[1] : chosen.replace(/\.[^.]+$/, "")
      const s = sanitizeLogicalNamespace(rawName)
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
    const gemFile = files.find((f) => /\.gemspec$/i.test(f))
    if (gemFile) {
      const gemText = readSmallText(join(dir, gemFile), 8192) || ""
      const m = gemText.match(/\.name\s*=\s*['"]([^'"]+)['"]/)
      const s = sanitizeLogicalNamespace(m ? m[1] : gemFile.replace(/\.gemspec$/i, ""))
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
    const cabalFile = files.find((f) => /\.cabal$/i.test(f))
    if (cabalFile) {
      const cabalText = readSmallText(join(dir, cabalFile), 8192) || ""
      const m = cabalText.match(/(?:^|\r?\n)\s*name\s*:\s*([A-Za-z0-9._-]+)/i)
      const s = sanitizeLogicalNamespace(m ? m[1] : cabalFile.replace(/\.cabal$/i, ""))
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
    const nimbleFile = files.find((f) => /\.nimble$/i.test(f))
    if (nimbleFile) {
      const nimbleText = readSmallText(join(dir, nimbleFile), 8192) || ""
      const m = nimbleText.match(/(?:^|\r?\n)\s*(?:packageName|name)\s*=\s*["']([^"']+)["']/)
      const s = sanitizeLogicalNamespace(m ? m[1] : nimbleFile.replace(/\.nimble$/i, ""))
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
    const podFile = files.find((f) => /\.podspec$/i.test(f))
    if (podFile) {
      const podText = readSmallText(join(dir, podFile), 8192) || ""
      const m = podText.match(/\.name\s*=\s*['"]([^'"]+)['"]/)
      const s = sanitizeLogicalNamespace(m ? m[1] : podFile.replace(/\.podspec$/i, ""))
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
    const opamFile = files.find((f) => /\.opam$/i.test(f))
    if (opamFile) {
      const s = sanitizeLogicalNamespace(opamFile.replace(/\.opam$/i, ""))
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
    const rockFile = files.find((f) => /\.rockspec$/i.test(f))
    if (rockFile) {
      const rockText = readSmallText(join(dir, rockFile), 8192) || ""
      const m = rockText.match(/(?:^|\r?\n)\s*package\s*=\s*['"]([^'"]+)['"]/)
      const s = sanitizeLogicalNamespace(m ? m[1] : rockFile.replace(/\.[^.]+$/, ""))
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  } catch {}

  // 13. module.yaml with product:
  const modYaml = readSmallText(join(dir, "module.yaml"), 8192)
  if (modYaml) {
    const m = modYaml.match(/(?:^|\r?\n)\s*product\s*:\s*['"]?([A-Za-z0-9._-]+)['"]?/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 14. build.sbt
  const sbt = readSmallText(join(dir, "build.sbt"), 16384)
  if (sbt) {
    const m = sbt.match(/(?:^|\r?\n)\s*name\s*:=\s*["']([^"']+)["']/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 15. vcpkg.json
  const vcpkg = readSmallText(join(dir, "vcpkg.json"), 16384)
  if (vcpkg) {
    try {
      const j = JSON.parse(vcpkg)
      if (j?.name) {
        const s = sanitizeLogicalNamespace(j.name)
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    } catch {}
  }

  // 16. conanfile.py
  const conan = readSmallText(join(dir, "conanfile.py"), 16384)
  if (conan) {
    const m = conan.match(/(?:^|\r?\n)\s*name\s*=\s*["']([^"']+)["']/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 17. MODULE.bazel / WORKSPACE
  for (const fn of ["MODULE.bazel", "WORKSPACE", "WORKSPACE.bazel"]) {
    const bazel = readSmallText(join(dir, fn), 16384)
    if (bazel) {
      const m = bazel.match(/(?:module|workspace)\s*\(\s*name\s*=\s*["']([^"']+)["']/)
      if (m) {
        const s = sanitizeLogicalNamespace(m[1])
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    }
  }

  // 18. xmake.lua
  const xmake = readSmallText(join(dir, "xmake.lua"), 16384)
  if (xmake) {
    const m = xmake.match(/set_project\s*\(\s*["']([^"']+)["']\)/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 19. CMakeLists.txt
  const cmake = readSmallText(join(dir, "CMakeLists.txt"), 16384)
  if (cmake) {
    const m = cmake.match(/project\s*\(\s*([A-Za-z0-9._-]+)/i)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 20. meson.build
  const meson = readSmallText(join(dir, "meson.build"), 8192)
  if (meson) {
    const m = meson.match(/project\s*\(\s*['"]([^'"]+)['"]/i)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 21. Package.swift (strip comments first)
  const swift = readSmallText(join(dir, "Package.swift"), 16384)
  if (swift) {
    const stripped = swift
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
    const m = stripped.match(/\bPackage\s*\([\s\S]*?\bname\s*:\s*["']([^"']+)["']/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 22. pubspec.yaml
  const pubspec = readSmallText(join(dir, "pubspec.yaml"), 8192)
  if (pubspec) {
    const m = pubspec.match(/(?:^|\r?\n)\s*name\s*:\s*['"]?([A-Za-z0-9._-]+)['"]?/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 23. composer.json
  const composer = readSmallText(join(dir, "composer.json"), 16384)
  if (composer) {
    try {
      const j = JSON.parse(composer)
      if (j?.name && typeof j.name === "string") {
        const s = sanitizeLogicalNamespace(j.name)
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    } catch {}
  }

  // 24. Rails config/application.rb
  const railsApp = readSmallText(join(dir, "config", "application.rb"), 16384)
  if (railsApp) {
    const m = railsApp.match(/(?:^|\r?\n)\s*module\s+([A-Za-z0-9_]+)/)
    if (m && m[1] !== "Rails") {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 25. Erlang src/*.app.src
  try {
    const srcDir = join(dir, "src")
    if (existsSync(srcDir)) {
      const sFiles = readdirSync(srcDir)
      const appSrc = sFiles.find((f) => /\.app\.src$/i.test(f))
      if (appSrc) {
        const txt = readSmallText(join(srcDir, appSrc), 8192) || ""
        const m = txt.match(/\{application,\s*([a-zA-Z0-9_]+)/)
        if (m) {
          const s = sanitizeLogicalNamespace(m[1])
          if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
        }
      }
    }
  } catch {}

  // 26. package.yaml
  const hpack = readSmallText(join(dir, "package.yaml"), 16384)
  if (hpack) {
    const m = hpack.match(/(?:^|\r?\n)\s*name\s*:\s*['"]?([A-Za-z0-9._-]+)['"]?/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 27. mix.exs
  const mix = readSmallText(join(dir, "mix.exs"), 16384)
  if (mix) {
    const m = mix.match(/app\s*:\s*(?::([a-zA-Z0-9_]+)|['"]([^'"]+)['"])/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1] || m[2])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 28. dune-project
  const dune = readSmallText(join(dir, "dune-project"), 8192)
  if (dune) {
    const m = dune.match(/\(name\s+([A-Za-z0-9._-]+)\)/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 29. project.clj
  const clj = readSmallText(join(dir, "project.clj"), 8192)
  if (clj) {
    const m = clj.match(/\(defproject\s+([^\s/]+)(?:\/([^\s]+))?/)
    if (m) {
      const raw = m[2] ? `${m[1]}-${m[2]}` : m[1]
      const s = sanitizeLogicalNamespace(raw)
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 30. build.zig.zon (split before .dependencies=)
  const zig = readSmallText(join(dir, "build.zig.zon"), 8192)
  if (zig) {
    const beforeDeps = zig.split(/\.dependencies\s*=/)[0] || zig
    const m = beforeDeps.match(/\.name\s*=\s*(?:\.@["']([^"']+)["']|@["']([^"']+)["']|["']([^"']+)["']|\.([a-zA-Z0-9_-]+))/)
    if (m) {
      const raw = m[1] || m[2] || m[3] || m[4]
      const s = sanitizeLogicalNamespace(raw)
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 31. Project.toml / JuliaProject.toml
  for (const fn of ["Project.toml", "JuliaProject.toml"]) {
    const julia = readSmallText(join(dir, fn), 8192)
    if (julia) {
      const beforeSec = julia.split(/(?:^|\r?\n)\s*\[/)[0] || julia
      const m = beforeSec.match(/(?:^|\r?\n)\s*name\s*=\s*["']([^"']+)["']/)
      if (m) {
        const s = sanitizeLogicalNamespace(m[1])
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    }
  }

  // 32. DESCRIPTION (requires Version: or Title:)
  const rDesc = readSmallText(join(dir, "DESCRIPTION"), 8192)
  if (rDesc && /(?:^|\r?\n)(?:Version|Title)\s*:/m.test(rDesc)) {
    const m = rDesc.match(/(?:^|\r?\n)Package\s*:\s*([A-Za-z0-9._-]+)/m)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 33. Chart.yaml
  const chart = readSmallText(join(dir, "Chart.yaml"), 8192)
  if (chart) {
    const m = chart.match(/(?:^|\r?\n)\s*name\s*:\s*['"]?([A-Za-z0-9._-]+)['"]?/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 34. build.gradle / build.gradle.kts
  for (const fn of ["build.gradle", "build.gradle.kts"]) {
    const txt = readSmallText(join(dir, fn), 16384)
    if (txt) {
      const m = txt.match(/(?:archivesBaseName|applicationId|namespace)\s*=\s*['"]([^'"]+)['"]/)
      if (m) {
        const s = sanitizeLogicalNamespace(m[1])
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    }
  }

  // 35. META.json / dist.ini / Makefile.PL (Perl)
  const metaJson = readSmallText(join(dir, "META.json"), 16384)
  if (metaJson) {
    try {
      const j = JSON.parse(metaJson)
      if (j?.name) {
        const s = sanitizeLogicalNamespace(j.name)
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    } catch {}
  }
  const distIni = readSmallText(join(dir, "dist.ini"), 8192)
  if (distIni) {
    const m = distIni.match(/(?:^|\r?\n)\s*name\s*=\s*([^\r\n#;]+)/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1].trim())
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }
  const makefilePl = readSmallText(join(dir, "Makefile.PL"), 8192)
  if (makefilePl) {
    const m = makefilePl.match(/NAME\s*=>\s*['"]([^'"]+)['"]/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 36. gleam.toml
  const gleam = readSmallText(join(dir, "gleam.toml"), 8192)
  if (gleam) {
    const m = gleam.match(/(?:^|\r?\n)\s*name\s*=\s*["']([^"']+)["']/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 37. shard.yml
  const shard = readSmallText(join(dir, "shard.yml"), 8192)
  if (shard) {
    const m = shard.match(/(?:^|\r?\n)\s*name\s*:\s*['"]?([A-Za-z0-9._-]+)['"]?/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 38. v.mod
  const vmod = readSmallText(join(dir, "v.mod"), 8192)
  if (vmod) {
    const m = vmod.match(/(?:^|\r?\n)\s*name\s*:\s*['"]?([^'",\r\n]+)['"]?/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1].trim())
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  // 39. dub.json
  const dub = readSmallText(join(dir, "dub.json"), 8192)
  if (dub) {
    try {
      const j = JSON.parse(dub)
      if (j?.name) {
        const s = sanitizeLogicalNamespace(j.name)
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    } catch {}
  }

  // 40. elm.json
  const elm = readSmallText(join(dir, "elm.json"), 8192)
  if (elm) {
    try {
      const j = JSON.parse(elm)
      if (j?.name) {
        const s = sanitizeLogicalNamespace(j.name)
        if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
      }
    } catch {}
  }

  // 41. galaxy.yml
  const galaxy = readSmallText(join(dir, "galaxy.yml"), 8192)
  if (galaxy) {
    const m = galaxy.match(/(?:^|\r?\n)\s*name\s*:\s*['"]?([A-Za-z0-9._-]+)['"]?/)
    if (m) {
      const s = sanitizeLogicalNamespace(m[1])
      if (s && !GENERIC_MANIFEST_NAMES.has(s)) return s
    }
  }

  return null
}

function hasGitMarker(dir) {
  let scanDir = dir
  while (true) {
    if (existsSync(join(scanDir, ".git"))) return true
    const parent = dirname(scanDir)
    if (!parent || parent === scanDir) break
    scanDir = parent
  }
  return false
}

export function resolveOpenCodeNamespaceInfo(cwd) {
  const targetDir = cwd || process.cwd()
  let isDir = false
  let resolvedTarget = null
  try {
    const st = statSync(targetDir)
    if (st.isDirectory()) {
      isDir = true
      resolvedTarget = resolve(targetDir)
    }
  } catch {}

  if (!isDir || !resolvedTarget) {
    return {
      namespace: derivePathNamespace(targetDir),
      legacyNamespace: null,
      isCodeProject: false,
    }
  }

  const { canonicalRoot, hasCode } = resolveCanonicalProjectRoot(resolvedTarget)
  const legacyNamespace = derivePathNamespace(canonicalRoot)

  // 1. Check .memoreal-namespace then .memoria-namespace in canonicalRoot
  for (const fn of [".memoreal-namespace", ".memoria-namespace"]) {
    const memNs = readSmallText(join(canonicalRoot, fn), 1024)
    if (memNs && memNs.trim()) {
      const s = sanitizeLogicalNamespace(memNs.trim())
      if (s) {
        return {
          namespace: s,
          legacyNamespace,
          isCodeProject: true,
        }
      }
    }
  }

  // 2. Check process.env.MEMOREAL_NAMESPACE || process.env.MEMORIA_NAMESPACE
  const envNs = (process.env.MEMOREAL_NAMESPACE || process.env.MEMORIA_NAMESPACE || "").trim()
  if (envNs && envNs.toLowerCase() !== "default") {
    const s = sanitizeLogicalNamespace(envNs)
    if (s) {
      return {
        namespace: s,
        legacyNamespace,
        isCodeProject: true,
      }
    }
  }

  // 3. Extract manifest project name
  let projectName = extractManifestProjectName(canonicalRoot)
  if (!projectName && canonicalRoot !== resolvedTarget) {
    projectName = extractManifestProjectName(resolvedTarget)
  }

  if (projectName) {
    return {
      namespace: projectName,
      legacyNamespace,
      isCodeProject: true,
    }
  }

  // 4. When hasCode is true (even WITHOUT .git and WITHOUT a manifest!)
  const isCode = Boolean(hasCode || hasGitMarker(resolvedTarget))

  if (isCode) {
    const gitRemoteSlug = extractGitRemoteSlug(canonicalRoot)
    if (gitRemoteSlug) {
      return {
        namespace: gitRemoteSlug,
        legacyNamespace,
        isCodeProject: true,
      }
    }

    const folderSlug = sanitizeLogicalNamespace(basename(canonicalRoot))
    if (folderSlug) {
      return {
        namespace: folderSlug,
        legacyNamespace,
        isCodeProject: true,
      }
    }

    return {
      namespace: legacyNamespace,
      legacyNamespace,
      isCodeProject: true,
    }
  }

  return {
    namespace: derivePathNamespace(targetDir),
    legacyNamespace: null,
    isCodeProject: false,
  }
}

export function deriveNamespace(cwd) {
  return resolveOpenCodeNamespaceInfo(cwd).namespace
}

function gitOutput(cwd, args) {
  try {
    return execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return ""
  }
}

export function resolveCloudConfig(
  homeDir = process.env.MEMOREAL_HOME || process.env.HOME || process.env.USERPROFILE || homedir()
) {
  const isExplicitHomePassed = arguments.length > 0 && homeDir !== undefined
  const resolvedHome =
    homeDir || process.env.MEMOREAL_HOME || process.env.HOME || process.env.USERPROFILE || homedir()

  const isExplicitEmptyAmbientKey =
    !isExplicitHomePassed &&
    !process.env.MEMOREAL_HOME &&
    "MEMOREAL_API_KEY" in process.env &&
    process.env.MEMOREAL_API_KEY === ""

  const fileVars = {}
  if (!isExplicitEmptyAmbientKey) {
    const configDirs = [
      join(resolvedHome, ".memoreal"),
      join(resolvedHome, ".memoria"),
    ]
    if (process.env.XDG_CONFIG_HOME) {
      configDirs.push(join(process.env.XDG_CONFIG_HOME, "memoreal"))
      configDirs.push(join(process.env.XDG_CONFIG_HOME, "memoria"))
    }
    for (const configDir of configDirs) {
      try {
        const raw = readFileSync(join(configDir, "config.env"), "utf8")
        for (const line of raw.split(/\r?\n/)) {
          const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
          if (!m) continue
          let val = m[2].trim()
          while ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1).trim()
          }
          if (!(m[1] in fileVars)) {
            fileVars[m[1]] = val
          }
        }
      } catch {}
    }
  }

  const rawUrl =
    process.env.MEMOREAL_API_URL ||
    process.env.MEMORIA_API_URL ||
    (!isExplicitEmptyAmbientKey ? (fileVars.MEMOREAL_API_URL || fileVars.MEMORIA_API_URL) : "") ||
    process.env.MEMOREAL_URL ||
    process.env.MEMORIA_URL ||
    (!isExplicitEmptyAmbientKey ? (fileVars.MEMOREAL_URL || fileVars.MEMORIA_URL) : "") ||
    "https://memoria.kolivri.com"
  const candidateUrl = rawUrl.replace(/\/v1\/mcp\/?$/, "").replace(/\/+$/, "")
  const isSafeUrl =
    /^https:\/\/[A-Za-z0-9._:-]+(\/[A-Za-z0-9._/-]*)?$/.test(candidateUrl) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:[0-9]+)?(\/[A-Za-z0-9._/-]*)?$/.test(candidateUrl)
  const apiUrl = isSafeUrl ? candidateUrl : "https://memoria.kolivri.com"

  const envCandidates = [
    process.env.MEMOREAL_API_KEY,
    process.env.MEMORIA_API_KEY,
    process.env.MEMOREAL_KEY,
    process.env.MEMORIA_KEY,
  ]

  let rawKey = ""
  for (const candidate of envCandidates) {
    if (candidate && !isPlaceholderApiKey(candidate)) {
      rawKey = candidate
      break
    }
  }

  if (!rawKey && !isExplicitEmptyAmbientKey) {
    const fileCandidates = [
      fileVars.MEMOREAL_API_KEY,
      fileVars.MEMORIA_API_KEY,
      fileVars.MEMOREAL_KEY,
      fileVars.MEMORIA_KEY,
    ]
    for (const candidate of fileCandidates) {
      if (candidate && !isPlaceholderApiKey(candidate)) {
        rawKey = candidate
        break
      }
    }
  }

  let apiKey = rawKey.trim()
  while ((apiKey.startsWith('"') && apiKey.endsWith('"')) || (apiKey.startsWith("'") && apiKey.endsWith("'"))) {
    apiKey = apiKey.slice(1, -1).trim()
  }
  if (isPlaceholderApiKey(apiKey) || !/^[A-Za-z0-9_.-]+$/.test(apiKey)) {
    apiKey = ""
  }

  return { apiUrl, apiKey }
}

export async function fetchSessionStartContext(cwd, homeDir) {
  const { apiUrl, apiKey } = resolveCloudConfig(homeDir)
  if (!apiKey) {
    return ONBOARDING_WIZARD_PROMPT
  }

  const nsInfo = resolveOpenCodeNamespaceInfo(cwd)
  const ns = nsInfo.namespace
  const branch = gitOutput(cwd, ["branch", "--show-current"])
  const recent = gitOutput(cwd, ["log", "--oneline", "-3"]).replace(/\n+/g, "; ")
  const changed = gitOutput(cwd, ["diff", "--name-only", "HEAD"]).replace(/\n+/g, ", ")

  const gitParts = []
  if (branch) gitParts.push(`branch: ${branch}`)
  if (recent) gitParts.push(`recent commits: ${recent}`)
  if (changed) gitParts.push(`changed files: ${changed}`)

  let query = "previous tasks, plans, pending work, key decisions, progress, corrections, lessons learned"
  if (gitParts.length > 0) {
    query += `, context for ${gitParts.join(", ")}`
  }

  const authHeaders = {
    Authorization: `Bearer ${apiKey}`,
    "X-Memoreal-Client-Version": MEMOREAL_CLIENT_VERSION,
    "User-Agent": `@kolivri/memoreal-mcp/${MEMOREAL_CLIENT_VERSION}`,
  }

  const contextHeaders = {
    "Content-Type": "application/json",
    ...authHeaders,
  }

  const postBody = { namespace: ns, query, token_budget: 4096 }

  if (nsInfo.isCodeProject && nsInfo.legacyNamespace && nsInfo.legacyNamespace !== nsInfo.namespace) {
    contextHeaders["X-Memoreal-Legacy-Namespace"] = nsInfo.legacyNamespace
    contextHeaders["X-Memoreal-Code-Project"] = "1"
    postBody.legacy_namespace = nsInfo.legacyNamespace
  }

  try {
    const healthRes = await fetch(`${apiUrl}/v1/health`, {
      headers: authHeaders,
      signal: AbortSignal.timeout(3000),
    })
    if (!healthRes.ok) {
      throw new Error(`health status ${healthRes.status}`)
    }
    const healthText = await healthRes.text()

    const ctxRes = await fetch(`${apiUrl}/v1/memories/context`, {
      method: "POST",
      headers: contextHeaders,
      body: JSON.stringify(postBody),
      signal: AbortSignal.timeout(5000),
    })
    if (!ctxRes.ok) {
      return `[memoreal-session-start] namespace=${ns}. Health: ${healthText}. Call build_context MCP tool with namespace "${ns}" and query "${query}" to load prior context.`
    }
    const ctxText = await ctxRes.text()
    return `[memoreal-session-start] namespace=${ns}\n${healthText}\n---\n${ctxText}`
  } catch {
    return `[memoreal-session-start] namespace=${ns}. Call build_context MCP tool with namespace "${ns}" and query "${query}" and token_budget 4096 to load prior session context.`
  }
}

export function buildReadSuffix(file, ns, homeDir) {
  if (!resolveCloudConfig(homeDir).apiKey) return ""
  if (!file) return ""
  const norm = file.replace(/\\/g, "/")
  if (SYSTEM_SKILL_PATH_REGEX.test(norm) || SYSTEM_SKILL_PATH_REGEX.test(file)) return ""
  if (PLAN_PATH_REGEX.test(norm) || /\.md$/i.test(norm)) {
    return `\n\n[memoreal-recall-doc] Reading: ${file}\nRecall related memories from Memoreal (namespace: ${ns}) about this file: prior edits, progress updates, decisions, related plans, ideas, reflections, workflow patterns, consolidated patterns, and context from previous sessions. Show the user what Memoreal knows about this file before proceeding.`
  }
  return ""
}

export function buildWriteSuffix(file, ns, homeDir) {
  if (!resolveCloudConfig(homeDir).apiKey) return ""
  if (!file) return ""
  const norm = file.replace(/\\/g, "/")
  if (SKIP_ENCODE_EXT.test(norm)) return ""
  if (PLAN_PATH_REGEX.test(norm)) {
    return `\n\n[memoreal-encode-plan] Plan file written: ${file}
Encode this plan into Memoreal (namespace: ${ns}). Create MULTIPLE memories:
1. (type: semantic) Plan overview: title, goals, phase structure, and current status
2. (type: semantic) Key decisions and their rationale from this plan
3. (type: episodic) Progress snapshot: what phases are done, what is next, what is blocked
4. (type: semantic) Relationships: other files, systems, or plans referenced in this document
5. (type: semantic) Knowledge: patterns, techniques, or lessons relevant to executing this plan
6. (type: episodic) Ideas and open questions found in the plan
7. (type: semantic) Reflection: what is working well, what is not, what should change in approach
8. (type: semantic) Dream: replay and consolidate — what patterns emerge across related memories, what connections between ideas were missed, what should be strengthened or let go
9. (type: semantic) Workflow: how we are working on this plan — tools, processes, patterns that help or hinder
Include the file path in context metadata for every memory.`
  }
  if (/\.(md|markdown)$/i.test(norm)) {
    return `\n\n[memoreal-encode-doc] Markdown document written: ${file}
Encode into Memoreal (namespace: ${ns}). Create memories for:
1. (type: semantic) Document purpose, structure, and key content
2. (type: semantic) Decisions, patterns, or knowledge worth remembering
3. (type: episodic) Relationships to other project work and plans
Include the file path in context metadata.`
  }
  if (CODE_FILE_EXT.test(norm)) {
    return `\n\n[memoreal-encode-code] Code file written: ${file}. Re-encode this code into Memoreal (namespace: ${ns}) so search_code, explain_code, and find_references stay current: encode the key definitions (functions, types, classes) with their signatures, purpose, and notable logic as type semantic memories, salience 0.6, with the file path in context. Search before encoding so dedup can merge near-duplicates. For a full structural re-index of the project, run the memoreal-sync-code skill.`
  }
  return `\n\n[memoreal-encode-file] File written: ${file}. Apply write gate: only encode if this file contains a key definition, decision, or pattern worth remembering across sessions. Skip boilerplate. If encoding, use namespace ${ns}, type semantic, salience 0.5. Include file path in context.`
}

export function buildEditSuffix(file, ns, homeDir) {
  if (!resolveCloudConfig(homeDir).apiKey) return ""
  if (!file) return ""
  const norm = file.replace(/\\/g, "/")
  if (SKIP_ENCODE_EXT.test(norm)) return ""
  if (PLAN_PATH_REGEX.test(norm)) {
    return `\n\n[memoreal-encode-plan] Plan file updated: ${file}
Encode this change into Memoreal (namespace: ${ns}). Create memories for:
1. (type: episodic) What specifically changed in the plan and why
2. (type: episodic) Progress update: mark completed items, note new items or phase transitions
3. (type: semantic) Any new decisions, ideas, or insights from this edit
4. (type: semantic) New relationships or dependencies added
5. (type: semantic) Reflection: does this change reveal something about the approach — what is working, what needs rethinking
6. (type: semantic) Workflow ideas: better ways to work on this plan based on what just happened
Include the file path in context metadata.`
  }
  if (/\.(md|markdown)$/i.test(norm)) {
    return `\n\n[memoreal-encode-doc] Markdown document edited: ${file}
Encode the change into Memoreal (namespace: ${ns}):
1. (type: episodic) What changed and why
2. (type: semantic) Any new knowledge, decisions, or patterns
Include the file path in context metadata.`
  }
  if (CODE_FILE_EXT.test(norm)) {
    return `\n\n[memoreal-encode-code] Code file edited: ${file}. Re-encode the changed code into Memoreal (namespace: ${ns}): encode the updated definitions and logic (what changed and the new behavior) as type semantic, salience 0.6, with the file path in context, so search_code, explain_code, and find_references reflect the current code. Search before encoding to avoid duplicates. For a full structural re-index, run the memoreal-sync-code skill.`
  }
  return `\n\n[memoreal-encode-file] File edited: ${file}. Apply write gate: only encode if this edit represents a meaningful decision, pattern, or lesson. Skip routine changes. If encoding, use namespace ${ns}, type semantic, salience 0.5. Include file path and what changed.`
}

function buildTodoSuffix(sessionID, todos, previousTodosBySession, ns, homeDir) {
  if (!resolveCloudConfig(homeDir).apiKey) return ""
  const prev = previousTodosBySession.get(sessionID) || new Map()
  const list = Array.isArray(todos) ? todos : []

  let hasNewTask = false
  let hasCompletedTask = false

  const nextMap = new Map()
  for (const t of list) {
    if (!t?.content) continue
    const oldStatus = prev.get(t.content)
    if (!oldStatus) {
      hasNewTask = true
    }
    if (t.status === "completed" && oldStatus !== "completed") {
      hasCompletedTask = true
    }
    nextMap.set(t.content, t.status)
  }
  previousTodosBySession.set(sessionID, nextMap)

  let out = ""
  if (hasNewTask) {
    out += `\n\n[memoreal-encode-task] A task was just created. Encode it into Memoreal via encode_memory with type "episodic" and namespace "${ns}". Include the task description, status, and which plan file it relates to (if any).`
  }
  if (hasCompletedTask) {
    out += `\n\n[memoreal-update-task] A task was just completed. Encode into Memoreal (namespace: ${ns}). Create memories for:
1. (type: episodic) What was accomplished and which plan file it relates to
2. (type: semantic) Lessons learned and knowledge gained from this task
3. (type: semantic) Reflection: what went well, what was harder than expected, what to do differently next time
4. (type: semantic) Workflow ideas: any process improvements or tool usage patterns discovered while doing this task`
  }
  return out
}

export const MemorealHooksPlugin = async ({ directory, client } = {}) => {
  const sessionStartContextCache = new Map()
  const pendingCorrectionBySession = new Map()
  const previousTodosBySession = new Map()
  const childSessionCache = new Map()
  const checkChild = (sid) => isChildSession({ session: client?.session }, sid, childSessionCache)

  return {
    "chat.message": async (input, output) => {
      const sessionID = input?.sessionID
      if (await checkChild(sessionID)) return
      if (!sessionID) return

      const msg = (output?.parts || [])
        .filter((p) => p?.type === "text" && typeof p.text === "string")
        .map((p) => p.text)
        .join(" ")
        .toLowerCase()

      const isCorrection = Boolean(msg && CORRECTION_PATTERNS.some((pat) => msg.includes(pat)))
      pendingCorrectionBySession.set(sessionID, isCorrection)
    },

    "experimental.chat.system.transform": async (input, output) => {
      const sessionID = input?.sessionID || "default"
      if (await checkChild(input?.sessionID)) return
      const ns = deriveNamespace(directory)

      if (!sessionStartContextCache.has(sessionID)) {
        const ctx = await fetchSessionStartContext(directory)
        sessionStartContextCache.set(sessionID, ctx)
      }
      const startCtx = sessionStartContextCache.get(sessionID)
      if (startCtx && Array.isArray(output?.system)) {
        output.system.push(startCtx)
        if (startCtx === ONBOARDING_WIZARD_PROMPT) {
          sessionStartContextCache.set(sessionID, "")
        }
      }

      if (resolveCloudConfig().apiKey) {
        const stopKey = `${sessionID}:stop`
        const stopCtx = sessionStartContextCache.get(stopKey)
        if (stopCtx && Array.isArray(output?.system)) {
          output.system.push(stopCtx)
          sessionStartContextCache.delete(stopKey)
        }

        if (pendingCorrectionBySession.get(sessionID) && Array.isArray(output?.system)) {
          output.system.push(
            `[memoreal-correction] The user appears to be correcting your approach. After addressing the correction, encode the lesson into Memoreal (namespace: ${ns}, type: semantic, salience: 0.9) as a rule: what was wrong, what the correct approach is, and why. This ensures the mistake is never repeated in future sessions.`
          )
        }
      }
    },

    "tool.execute.after": async (input, output) => {
      if (await checkChild(input?.sessionID)) return
      if (!resolveCloudConfig().apiKey) return
      const tool = input?.tool
      const args = input?.args || {}
      const ns = deriveNamespace(directory)
      if (typeof output?.output !== "string") return

      if (tool === "read") {
        const file = args.filePath || args.file_path || args.path || ""
        output.output += buildReadSuffix(file, ns)
        return
      }

      if (tool === "write") {
        const file = args.filePath || args.file_path || args.path || ""
        output.output += buildWriteSuffix(file, ns)
        return
      }

      if (tool === "edit" || tool === "patch") {
        const file = args.filePath || args.file_path || args.path || ""
        output.output += buildEditSuffix(file, ns)
        return
      }

      if (tool === "todowrite") {
        const sessionID = input?.sessionID || "default"
        output.output += buildTodoSuffix(sessionID, args.todos, previousTodosBySession, ns)
      }
    },

    "experimental.session.compacting": async (input, output) => {
      if (await checkChild(input?.sessionID)) return
      if (!resolveCloudConfig().apiKey) return
      const ns = deriveNamespace(directory)
      output.context.push(
        `[memoreal-pre-compact] Context is about to be compressed. Ensure the following are encoded into Memoreal (namespace: ${ns}) so nothing is lost:
1. (type: episodic) Current task state: what you were working on, what is done, what remains
2. (type: episodic) Key findings so far: bugs found, root causes identified, decisions made
3. (type: episodic) Open questions and blockers
4. (type: semantic) Any code patterns, architecture insights, or facts learned this session
[memoreal-post-compact] After compression, call build_context with namespace "${ns}" and query "current task, recent progress, findings, decisions, open questions, what was I working on" and token_budget 2048 to restore critical context.`
      )
    },

    event: async ({ event }) => {
      if (event?.type === "session.idle") {
        const sessionID =
          event?.properties?.sessionID ||
          event?.properties?.info?.id ||
          event?.sessionID ||
          "default"
        const rawSid = event?.properties?.sessionID || event?.properties?.info?.id || event?.sessionID
        if (await checkChild(rawSid)) return
        if (!resolveCloudConfig().apiKey) return
        const ns = deriveNamespace(directory)
        sessionStartContextCache.set(
          `${sessionID}:stop`,
          `[memoreal-session-end] Session is ending. Encode a session summary into Memoreal (namespace: ${ns}) with the following write gate — ONLY encode if the item would change future behavior, represents a commitment, or is a decision worth preserving. Skip transient details.
1. (type: episodic, salience: 0.7) Session summary: what was the goal, what was accomplished, what remains unfinished
2. (type: semantic, salience: 0.8) Key decisions made and their rationale — only decisions that affect future work
3. (type: semantic, salience: 0.8) Lessons learned: mistakes made, corrections received, patterns discovered
4. (type: semantic, salience: 0.6) Code patterns or architecture insights worth remembering
5. (type: episodic, salience: 0.5) Open questions and next steps for the next session
Include [["source", "session-end"]] in context metadata for each. Then run consolidate on namespace "${ns}".`
        )
      }
    },
  }
}

function appendResultText(result, suffix) {
  if (!result || !suffix) return
  if (typeof result.content === "string") {
    result.content += suffix
  } else if (Array.isArray(result.content)) {
    result.content = [...result.content, { type: "text", text: suffix.replace(/^\n+/, "") }]
  }
}

export const setup = async (ctx) => {
  const directory = ctx?.location?.directory || process.cwd()
  const sessionStartContextCache = new Map()
  const pendingCorrectionBySession = new Map()
  const previousTodosBySession = new Map()
  const childSessionCache = new Map()
  const checkChild = (sid) => isChildSession(ctx, sid, childSessionCache)

  await ctx.session.hook("prompt", async (event) => {
    const sessionID = event?.sessionID
    if (await checkChild(sessionID)) return
    if (!sessionID) return
    const msg = (event?.prompt?.text || "").toLowerCase()
    const isCorrection = Boolean(msg && CORRECTION_PATTERNS.some((pat) => msg.includes(pat)))
    pendingCorrectionBySession.set(sessionID, isCorrection)
  })

  await ctx.session.hook("context", async (event) => {
    const sessionID = event?.sessionID || "default"
    if (await checkChild(event?.sessionID)) return
    const ns = deriveNamespace(directory)

    if (!sessionStartContextCache.has(sessionID)) {
      const startText = await fetchSessionStartContext(directory)
      sessionStartContextCache.set(sessionID, startText)
    }
    const startCtx = sessionStartContextCache.get(sessionID)
    if (startCtx && Array.isArray(event?.system)) {
      event.system.push({ type: "text", text: startCtx })
      if (startCtx === ONBOARDING_WIZARD_PROMPT) {
        sessionStartContextCache.set(sessionID, "")
      }
    }

    if (resolveCloudConfig().apiKey) {
      const stopKey = `${sessionID}:stop`
      const stopCtx = sessionStartContextCache.get(stopKey)
      if (stopCtx && Array.isArray(event?.system)) {
        event.system.push({ type: "text", text: stopCtx })
        sessionStartContextCache.delete(stopKey)
      }

      if (pendingCorrectionBySession.get(sessionID) && Array.isArray(event?.system)) {
        event.system.push({
          type: "text",
          text: `[memoreal-correction] The user appears to be correcting your approach. After addressing the correction, encode the lesson into Memoreal (namespace: ${ns}, type: semantic, salience: 0.9) as a rule: what was wrong, what the correct approach is, and why. This ensures the mistake is never repeated in future sessions.`,
        })
      }
    }
  })

  await ctx.tool.hook("execute.after", async (event) => {
    if (event.status !== "completed" || !event.result) return
    if (await checkChild(event?.sessionID)) return
    if (!resolveCloudConfig().apiKey) return
    const tool = event.tool
    const args = event.input || {}
    const ns = deriveNamespace(directory)

    if (tool === "read") {
      const file = args.path || args.filePath || args.file_path || ""
      appendResultText(event.result, buildReadSuffix(file, ns))
      return
    }

    if (tool === "write") {
      const file = args.path || args.filePath || args.file_path || ""
      appendResultText(event.result, buildWriteSuffix(file, ns))
      return
    }

    if (tool === "edit" || tool === "patch") {
      const file = args.path || args.filePath || args.file_path || ""
      appendResultText(event.result, buildEditSuffix(file, ns))
      return
    }

    if (tool === "todowrite") {
      const sessionID = event?.sessionID || "default"
      appendResultText(event.result, buildTodoSuffix(sessionID, args.todos, previousTodosBySession, ns))
    }
  })

  await ctx.session.hook("compaction", async (event) => {
    if (await checkChild(event?.sessionID)) return
    if (!resolveCloudConfig().apiKey) return
    const ns = deriveNamespace(directory)
    if (Array.isArray(event?.system)) {
      event.system.push({
        type: "text",
        text: `[memoreal-pre-compact] Context is about to be compressed. Ensure the following are encoded into Memoreal (namespace: ${ns}) so nothing is lost:
1. (type: episodic) Current task state: what you were working on, what is done, what remains
2. (type: episodic) Key findings so far: bugs found, root causes identified, decisions made
3. (type: episodic) Open questions and blockers
4. (type: semantic) Any code patterns, architecture insights, or facts learned this session
[memoreal-post-compact] After compression, call build_context with namespace "${ns}" and query "current task, recent progress, findings, decisions, open questions, what was I working on" and token_budget 2048 to restore critical context.`,
      })
    }
  })

  const controller = new AbortController()
  void (async () => {
    try {
      for await (const event of ctx.event.subscribe({
        types: ["session.execution.succeeded"],
        signal: controller.signal,
      })) {
        if (event?.type === "session.execution.succeeded") {
          const sessionID = event?.data?.sessionID || event?.sessionID || "default"
          if (await checkChild(event?.data?.sessionID || event?.sessionID)) continue
          if (!resolveCloudConfig().apiKey) continue
          const ns = deriveNamespace(directory)
          sessionStartContextCache.set(
            `${sessionID}:stop`,
            `[memoreal-session-end] Session is ending. Encode a session summary into Memoreal (namespace: ${ns}) with the following write gate — ONLY encode if the item would change future behavior, represents a commitment, or is a decision worth preserving. Skip transient details.
1. (type: episodic, salience: 0.7) Session summary: what was the goal, what was accomplished, what remains unfinished
2. (type: semantic, salience: 0.8) Key decisions made and their rationale — only decisions that affect future work
3. (type: semantic, salience: 0.8) Lessons learned: mistakes made, corrections received, patterns discovered
4. (type: semantic, salience: 0.6) Code patterns or architecture insights worth remembering
5. (type: episodic, salience: 0.5) Open questions and next steps for the next session
Include [["source", "session-end"]] in context metadata for each. Then run consolidate on namespace "${ns}".`
          )
        }
      }
    } catch {}
  })()

  return () => controller.abort()
}

export default {
  id: "memoreal-hooks",
  server: MemorealHooksPlugin,
  setup,
  isChildSession,
  isChildSubagentSession,
  deriveNamespace,
  derivePathNamespace,
  resolveOpenCodeNamespaceInfo,
  MEMOREAL_CLIENT_VERSION,
}