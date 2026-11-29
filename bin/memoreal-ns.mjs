#!/usr/bin/env node
import { fileURLToPath } from "node:url"
import path from "node:path"

export function deriveNamespaceCrossOs(rawPath = process.cwd()) {
  if (!rawPath) return ""
  let p = String(rawPath).replace(/\\/g, "/")
  p = p
    .replace(/\/\.worktrees(?:\/.*)?$/, "")
    .replace(/\/\.claude\/worktrees(?:\/.*)?$/, "")
    .replace(/\/\.opencode\/worktrees(?:\/.*)?$/, "")
    .replace(/\/\.codex\/worktrees(?:\/.*)?$/, "")
  if (p.length > 1 && !/^[a-zA-Z]:\/$/.test(p)) {
    p = p.replace(/\/+$/, "")
  }
  if (/^[a-zA-Z]:/.test(p)) {
    p = p.replace(/^([a-zA-Z]):\/*/, "$1-")
  }
  p = p.replace(/[:/]/g, "-")
  p = p.replace(/^([a-zA-Z])-+(?=[^/-])/, "$1-")
  return p
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1] === fileURLToPath(import.meta.url) ||
    path.basename(process.argv[1]).startsWith("memoreal-ns"))

if (isDirectRun) {
  const raw = process.argv[2] || process.cwd()
  process.stdout.write(deriveNamespaceCrossOs(raw))
}
