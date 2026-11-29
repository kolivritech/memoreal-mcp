import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveEffectiveApiKey, resolveEffectiveApiUrl } from './config-store.mjs';
import {
  resolveProjectNamespaceInfo,
  deriveNamespaceCrossOs,
  MEMOREAL_CLIENT_VERSION,
} from '../bin/memoreal-ns.mjs';

export const PROJECT_MARKERS = [
  'CLAUDE.md',
  'AGENTS.md',
  'README.md',
  'package.json',
  'tsconfig.json',
  'jsconfig.json',
  'Cargo.toml',
  'pyproject.toml',
  'setup.py',
  'requirements.txt',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'composer.json',
  'Gemfile',
  'Package.swift',
  'CMakeLists.txt',
  'Makefile',
  'mix.exs',
  'pubspec.yaml',
  'build.sbt',
];

export const CODE_INTEL_TOOLS = [
  'find_file',
  'find_references',
  'impact',
  'call_tree',
  'navigate',
  'get_hierarchy',
  'implementors',
  'dead_code',
  'test_gaps',
  'diff_risk',
  'downstream_effects',
  'root_cause',
  'trace_provenance',
  'explain_diff',
  'explain_error',
  'rename',
];

const CODE_EXTENSIONS = new Set([
  // JavaScript / TypeScript
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.mts',
  '.cts',
  '.tsx',
  // Python
  '.py',
  '.pyi',
  // Rust / Go
  '.rs',
  '.go',
  // JVM
  '.java',
  '.kt',
  '.kts',
  '.scala',
  // .NET / C / C++ / Swift / Dart
  '.cs',
  '.c',
  '.h',
  '.cpp',
  '.cc',
  '.cxx',
  '.hpp',
  '.hh',
  '.hxx',
  '.swift',
  '.dart',
  // Web / Scripting
  '.php',
  '.rb',
  '.ex',
  '.exs',
  '.lua',
  '.sh',
  '.bash',
  '.zsh',
  '.sql',
]);

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.worktrees',
  '.claude',
  '.opencode',
  '.cursor',
  '.vscode',
  '.codex',
  '.next',
  '.turbo',
  'coverage',
  'target',
  'vendor',
  'venv',
  '.venv',
  '__pycache__',
  'bin',
  'obj',
  '.gradle',
  '.idea',
  'Pods',
  '_build',
  '.dart_tool',
  'out',
  '.nuxt',
  '.svelte-kit',
]);

const MAX_FILE_CHARS = 200_000;
const MAX_FILE_LINES = 5_000;
const MAX_LINE_CHARS = 2_000;
const IDENTIFIER_REGEX = /^(?:#?[\p{ID_Start}_$][\p{ID_Continue}$]*[?!]?)$/u;

function linearGlob(text, pattern) {
  const tLen = text.length;
  const pLen = pattern.length;

  let tIdx = 0;
  let pIdx = 0;
  let starIdx = -1;
  let matchIdx = 0;

  while (tIdx < tLen) {
    if (pIdx < pLen && (pattern[pIdx] === '?' || pattern[pIdx] === text[tIdx])) {
      tIdx++;
      pIdx++;
    } else if (pIdx < pLen && pattern[pIdx] === '*') {
      starIdx = pIdx;
      matchIdx = tIdx;
      pIdx++;
    } else if (starIdx !== -1) {
      pIdx = starIdx + 1;
      matchIdx++;
      tIdx = matchIdx;
    } else {
      return false;
    }
  }

  while (pIdx < pLen && pattern[pIdx] === '*') {
    pIdx++;
  }

  return pIdx === pLen;
}

export function wildcardMatch(text, rawPattern) {
  if (typeof text !== 'string' || typeof rawPattern !== 'string') return false;
  const normText = text.replace(/\\/g, '/');
  let p = rawPattern.replace(/\\/g, '/');
  if (p.length > 256) p = p.slice(0, 256);

  p = p.replace(/\*{3,}/g, '**');

  if (!p.includes('**/')) {
    return linearGlob(normText, p.replace(/\*\*+/g, '*'));
  }

  const patterns = new Set();
  patterns.add(p);
  const zeroDir = p.replace(/^(\*\*\/?)+/, '').replace(/\/\*\*(\/|$)/g, '/');
  patterns.add(zeroDir);
  patterns.add(p.replace(/\*\*\//g, ''));
  patterns.add(p.replace(/\*\*\//g, '*/'));

  for (const pat of patterns) {
    const collapsed = pat.replace(/\*\*+/g, '*');
    if (linearGlob(normText, collapsed)) {
      return true;
    }
  }

  return false;
}

function buildIdentifierRegex(symbol) {
  const escaped = symbol.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  const pattern = `(?<![\\p{ID_Continue}$#])${escaped}(?![\\p{ID_Continue}$])`;
  const testRe = new RegExp(pattern, 'u');
  const replaceRe = new RegExp(pattern, 'gu');
  return { testRe, replaceRe };
}

function boundContent(raw) {
  if (typeof raw !== 'string') return '';
  let content = raw;
  if (content.length > MAX_FILE_CHARS) {
    content = content.slice(0, MAX_FILE_CHARS);
  }
  let lines = content.split(/\r?\n/);
  if (lines.length > MAX_FILE_LINES) {
    lines = lines.slice(0, MAX_FILE_LINES);
  }
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > MAX_LINE_CHARS) {
      lines[i] = lines[i].slice(0, MAX_LINE_CHARS);
    }
  }
  return lines.join('\n');
}

function readBoundedFile(filePath) {
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile()) {
      return '';
    }
    const maxBytes = MAX_FILE_CHARS * 4;
    const buf = Buffer.alloc(Math.min(st.size, maxBytes));
    let fd;
    let bytesRead = 0;
    try {
      fd = fs.openSync(filePath, 'r');
      bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    } finally {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch {}
      }
    }
    const raw = buf.toString('utf8', 0, bytesRead);
    return boundContent(raw);
  } catch {
    return '';
  }
}

const CALLEE_RESERVED_WORDS = new Set([
  'if',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'catch',
  'return',
  'function',
  'async',
  'await',
  'import',
  'export',
  'typeof',
  'instanceof',
  'void',
  'delete',
  'new',
  'super',
  'this',
  'throw',
  'yield',
  'def',
  'class',
  'elif',
  'with',
  'try',
  'except',
  'finally',
  'raise',
  'from',
  'fn',
  'pub',
  'struct',
  'trait',
  'impl',
  'match',
  'mut',
  'let',
  'const',
  'where',
  'func',
  'type',
  'select',
  'defer',
  'go',
  'package',
  'interface',
  'map',
  'chan',
  'print',
  'println',
  'assert',
]);

function stripWorktreeSuffix(p) {
  if (typeof p !== 'string') return '';
  return p
    .replace(/\/\.worktrees(\/.*)?$/, '')
    .replace(/\/\.claude\/worktrees(\/.*)?$/, '')
    .replace(/\/\.opencode\/worktrees(\/.*)?$/, '')
    .replace(/\/\.codex\/worktrees(\/.*)?$/, '');
}

function resolveGitRoot(targetDir) {
  try {
    const out = execFileSync('git', ['-C', targetDir, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (out) {
      return out;
    }
  } catch {}
  return targetDir;
}

export function deriveProjectNamespace(projectDir, explicitNamespace) {
  if (typeof explicitNamespace === 'string' && explicitNamespace.trim().length > 0) {
    let ns = explicitNamespace.trim();
    ns = stripWorktreeSuffix(ns.replace(/\\/g, '/'));
    ns = ns.replace(/^org:+/, '');
    if (ns.length > 1 && !/^[a-zA-Z]:\/$/.test(ns)) ns = ns.replace(/\/+$/, '');
    if (/^[a-zA-Z]:/.test(ns)) ns = ns.replace(/^([a-zA-Z]):\/*/, '$1-');
    return ns.replace(/:\//g, '-').replace(/:/g, '-').replace(/\//g, '-');
  }

  const rawDir = projectDir
    ? (typeof projectDir === 'string' && /^[a-zA-Z]:[\\/]/.test(projectDir) ? projectDir : path.resolve(projectDir))
    : process.cwd();
  return resolveProjectNamespaceInfo(rawDir, undefined, {}).namespace;
}

export function hasProjectMarkers(projectDir) {
  if (!projectDir || typeof projectDir !== 'string') return false;
  for (const marker of PROJECT_MARKERS) {
    if (fs.existsSync(path.join(projectDir, marker))) {
      return true;
    }
  }
  if (
    fs.existsSync(path.join(projectDir, '.claude', 'CLAUDE.md')) ||
    fs.existsSync(path.join(projectDir, '.claude', 'claude.md'))
  ) {
    return true;
  }
  try {
    const topEntries = fs.readdirSync(projectDir, { withFileTypes: true });
    for (const entry of topEntries) {
      if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        if (
          lower === 'claude.md' ||
          lower === 'agents.md' ||
          lower === 'readme.md' ||
          lower.endsWith('.csproj') ||
          lower.endsWith('.sln')
        ) {
          return true;
        }
      } else if (entry.isDirectory() && entry.name.toLowerCase() === '.claude') {
        try {
          const claudeEntries = fs.readdirSync(path.join(projectDir, entry.name), { withFileTypes: true });
          for (const cEntry of claudeEntries) {
            if (cEntry.isFile() && cEntry.name.toLowerCase() === 'claude.md') {
              return true;
            }
          }
        } catch {}
      }
    }
  } catch {}
  return false;
}

function collectSourceFiles(projectDir, { maxFiles = 40 } = {}) {
  const collected = [];

  function walkDir(dirPath, relativePrefix) {
    if (collected.length >= maxFiles * 2) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.cursorrules' && entry.name !== '.windsurfrules') {
        continue;
      }
      if (entry.isSymbolicLink()) {
        continue;
      }
      const full = path.join(dirPath, entry.name);
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink()) continue;
      } catch {
        continue;
      }
      const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walkDir(full, relPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (CODE_EXTENSIONS.has(ext)) {
          collected.push(relPath);
        }
      }
    }
  }

  // 1. Scan top-level source files
  try {
    const topEntries = fs.readdirSync(projectDir, { withFileTypes: true });
    topEntries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of topEntries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(projectDir, entry.name);
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink()) continue;
      } catch {
        continue;
      }
      if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (CODE_EXTENSIONS.has(ext)) {
          collected.push(entry.name);
        }
      }
    }
  } catch {}

  // 2. Scan priority source directories
  const priorityDirs = ['src', 'lib', 'app', 'cmd', 'pkg', 'internal', 'include', 'server', 'client', 'pages', 'components'];
  const scannedDirs = new Set();

  for (const subDir of priorityDirs) {
    scannedDirs.add(subDir);
    const fullSub = path.join(projectDir, subDir);
    try {
      const st = fs.lstatSync(fullSub);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        walkDir(fullSub, subDir);
      }
    } catch {}
  }

  // 3. Scan remaining non-hidden, non-SKIP_DIRS top-level directories
  try {
    const topEntries = fs.readdirSync(projectDir, { withFileTypes: true });
    topEntries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of topEntries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name) || scannedDirs.has(entry.name)) {
          continue;
        }
        const full = path.join(projectDir, entry.name);
        try {
          const st = fs.lstatSync(full);
          if (st.isSymbolicLink()) continue;
        } catch {
          continue;
        }
        walkDir(full, entry.name);
      }
    }
  } catch {}

  const unique = Array.from(new Set(collected));
  unique.sort((a, b) => a.localeCompare(b));
  return unique.slice(0, maxFiles);
}

function extractCalleesFromLines(lines, startLineIdx, endLineIdx, ownName) {
  const callees = new Set();
  const subLines = lines.slice(startLineIdx, endLineIdx + 1);
  const text = subLines.join('\n');
  const callRegex = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/g;
  let match;
  while ((match = callRegex.exec(text)) !== null) {
    const fnName = match[1];
    if (!CALLEE_RESERVED_WORDS.has(fnName) && fnName !== ownName) {
      callees.add(fnName);
    }
  }
  return Array.from(callees).sort();
}

function findClosingBraceLine(lines, startLineIdx) {
  let openCount = 0;
  let hasOpened = false;

  for (let i = startLineIdx; i < lines.length; i++) {
    const line = lines[i];
    for (let c = 0; c < line.length; c++) {
      const char = line[c];
      if (char === '{') {
        openCount++;
        hasOpened = true;
      } else if (char === '}') {
        openCount--;
        if (hasOpened && openCount <= 0) {
          return i + 1;
        }
      }
    }
  }

  // Fallback: until empty line or next definition
  for (let i = startLineIdx + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      return i;
    }
    if (/^(?:export\s+)?(?:async\s+)?(?:function|class|def|fn|func|interface|struct|trait)\b/.test(trimmed)) {
      return i;
    }
  }

  return Math.min(lines.length, startLineIdx + 15);
}

function findPythonBlockEndLine(lines, startLineIdx) {
  const startIndentMatch = lines[startLineIdx].match(/^(\s*)/);
  const baseIndent = startIndentMatch ? startIndentMatch[1].length : 0;

  for (let i = startLineIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indentMatch = line.match(/^(\s*)/);
    const lineIndent = indentMatch ? indentMatch[1].length : 0;
    if (lineIndent <= baseIndent) {
      return i;
    }
  }
  return lines.length;
}

function getEndBlockDelta(trimmedLine) {
  const cleaned = trimmedLine.replace(/#.*$/, '').replace(/--.*$/, '').replace(/"[^"]*"/g, '').replace(/'[^']*'/g, '').trim();
  if (!cleaned) return 0;

  let delta = 0;
  const words = cleaned.split(/[^a-zA-Z0-9_?!]+/);

  for (const w of words) {
    if (w === 'end') {
      delta--;
    }
  }

  const startsWithOpener = /^(?:def|defp|defmodule|defprotocol|defimpl|class|module|if|unless|case|while|until|for|begin|function)\b/.test(cleaned);
  if (startsWithOpener) {
    delta++;
  } else if (/\bdo\b/.test(cleaned)) {
    delta++;
  }

  return delta;
}

function findEndKeywordLine(lines, startLineIdx) {
  const startClean = lines[startLineIdx].replace(/#.*$/, '').replace(/--.*$/, '').trim();
  if (/\bend\b/.test(startClean.replace(/^(?:def|defp|defmodule|defprotocol|defimpl|class|module|function)\b/, ''))) {
    return startLineIdx + 1;
  }

  let depth = 1;
  for (let i = startLineIdx + 1; i < lines.length; i++) {
    const delta = getEndBlockDelta(lines[i].trim());
    depth += delta;
    if (depth <= 0) {
      return i + 1;
    }
  }
  return lines.length;
}

function parseFileSymbols(relPath, content) {
  const bounded = boundContent(content);
  const lines = bounded.split(/\r?\n/);
  const symbols = [];
  const ext = path.extname(relPath).toLowerCase();

  const isPython = ext === '.py' || ext === '.pyi';
  const isRust = ext === '.rs';
  const isGo = ext === '.go';
  const isRuby = ext === '.rb';
  const isElixir = ext === '.ex' || ext === '.exs';
  const isLua = ext === '.lua';
  const isShell = ['.sh', '.bash', '.zsh'].includes(ext);
  const isSql = ext === '.sql';
  const isJsTs = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx'].includes(ext);
  const isJava = ext === '.java';
  const isKotlin = ext === '.kt' || ext === '.kts';
  const isScala = ext === '.scala';
  const isCSharp = ext === '.cs';
  const isCpp = ['.c', '.h', '.cpp', '.cc', '.cxx', '.hpp', '.hh', '.hxx'].includes(ext);
  const isSwift = ext === '.swift';
  const isDart = ext === '.dart';
  const isPhp = ext === '.php';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (
      !trimmed ||
      trimmed.startsWith('//') ||
      trimmed.startsWith('/*') ||
      trimmed.startsWith('*') ||
      trimmed.startsWith('--') ||
      (!isJsTs && trimmed.startsWith('#')) ||
      (isJsTs && trimmed.startsWith('#!'))
    ) {
      continue;
    }

    // Python class & def
    if (isPython) {
      const pyClassMatch = trimmed.match(/^class\s+([a-zA-Z0-9_]+)(?:\(([^)]*)\))?:/);
      if (pyClassMatch) {
        const name = pyClassMatch[1];
        const bases = pyClassMatch[2]
          ? pyClassMatch[2].split(',').map(s => s.trim()).filter(Boolean)
          : [];
        const endLine = findPythonBlockEndLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'class',
          file: relPath,
          startLine: i + 1,
          endLine,
          extends: bases[0] || null,
          implements: bases.slice(1),
          callees,
          signature: trimmed,
        });
        continue;
      }

      const pyDefMatch = trimmed.match(/^(?:async\s+)?def\s+([a-zA-Z0-9_]+)\s*\(/);
      if (pyDefMatch) {
        const name = pyDefMatch[1];
        const endLine = findPythonBlockEndLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed,
        });
        continue;
      }
    }

    // Ruby
    if (isRuby) {
      const rbClassMatch = trimmed.match(/^class\s+([a-zA-Z0-9_:]+)(?:\s*<\s*([a-zA-Z0-9_:]+))?/);
      if (rbClassMatch) {
        const name = rbClassMatch[1].split('::').pop();
        const base = rbClassMatch[2] ? rbClassMatch[2].split('::').pop() : null;
        const endLine = findEndKeywordLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        const includes = [];
        for (let j = i + 1; j < Math.min(endLine, lines.length); j++) {
          const incMatch = lines[j].trim().match(/^include\s+([a-zA-Z0-9_:]+)/);
          if (incMatch) {
            includes.push(incMatch[1].split('::').pop());
          }
        }
        symbols.push({
          name,
          kind: 'class',
          file: relPath,
          startLine: i + 1,
          endLine,
          extends: base,
          implements: includes,
          callees,
          signature: trimmed,
        });
        continue;
      }

      const rbModuleMatch = trimmed.match(/^module\s+([a-zA-Z0-9_:]+)/);
      if (rbModuleMatch) {
        const name = rbModuleMatch[1].split('::').pop();
        const endLine = findEndKeywordLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        const includes = [];
        for (let j = i + 1; j < Math.min(endLine, lines.length); j++) {
          const incMatch = lines[j].trim().match(/^include\s+([a-zA-Z0-9_:]+)/);
          if (incMatch) {
            includes.push(incMatch[1].split('::').pop());
          }
        }
        symbols.push({
          name,
          kind: 'module',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: includes,
          callees,
          signature: trimmed,
        });
        continue;
      }

      const rbDefMatch = trimmed.match(/^def\s+(?:self\.)?([a-zA-Z0-9_]+[?!]?)\s*(?:\(|$)/);
      if (rbDefMatch) {
        const name = rbDefMatch[1];
        const endLine = findEndKeywordLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed,
        });
        continue;
      }
    }

    // Elixir
    if (isElixir) {
      const exModuleMatch = trimmed.match(/^defmodule\s+([a-zA-Z0-9_.]+)\s+do/);
      if (exModuleMatch) {
        const fullName = exModuleMatch[1];
        const name = fullName.split('.').pop();
        const endLine = findEndKeywordLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'module',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed,
        });
        continue;
      }

      const exProtoMatch = trimmed.match(/^defprotocol\s+([a-zA-Z0-9_.]+)\s+do/);
      if (exProtoMatch) {
        const fullName = exProtoMatch[1];
        const name = fullName.split('.').pop();
        const endLine = findEndKeywordLine(lines, i);
        symbols.push({
          name,
          kind: 'interface',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees: [],
          signature: trimmed,
        });
        continue;
      }

      const exImplMatch = trimmed.match(/^defimpl\s+([a-zA-Z0-9_.]+)\s*,\s*for:\s*([a-zA-Z0-9_.]+)\s+do/);
      if (exImplMatch) {
        const proto = exImplMatch[1].split('.').pop();
        const forType = exImplMatch[2].split('.').pop();
        const endLine = findEndKeywordLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, forType);
        symbols.push({
          name: forType,
          kind: 'impl',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [proto],
          callees,
          signature: trimmed,
        });
        continue;
      }

      const exDefMatch = trimmed.match(/^(?:def|defp)\s+([a-zA-Z0-9_]+[?!]?)\s*(?:\(|do\b|$)/);
      if (exDefMatch) {
        const name = exDefMatch[1];
        const endLine = findEndKeywordLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed,
        });
        continue;
      }
    }

    // Lua
    if (isLua) {
      const luaFnMatch = trimmed.match(/^(?:local\s+)?function\s+(?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)\s*\(/);
      if (luaFnMatch) {
        const name = luaFnMatch[1];
        const endLine = findEndKeywordLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed,
        });
        continue;
      }
    }

    // Shell
    if (isShell) {
      const shMatch = trimmed.match(/^(?:function\s+([a-zA-Z0-9_]+)(?:\s*\(\s*\))?|([a-zA-Z0-9_]+)\s*\(\s*\))\s*(?:\{|$)/);
      if (shMatch) {
        const name = shMatch[1] || shMatch[2];
        if (name && !CALLEE_RESERVED_WORDS.has(name)) {
          const endLine = trimmed.includes('{') ? findClosingBraceLine(lines, i) : i + 1;
          const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
          symbols.push({
            name,
            kind: 'function',
            file: relPath,
            startLine: i + 1,
            endLine,
            implements: [],
            callees,
            signature: trimmed,
          });
          continue;
        }
      }
    }

    // SQL
    if (isSql) {
      const sqlMatch = trimmed.match(/^CREATE(?:\s+OR\s+REPLACE)?\s+(FUNCTION|PROCEDURE|TABLE|VIEW)(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)/i);
      if (sqlMatch) {
        const kind = sqlMatch[1].toLowerCase();
        const name = sqlMatch[2];
        symbols.push({
          name,
          kind,
          file: relPath,
          startLine: i + 1,
          endLine: i + 1,
          implements: [],
          callees: [],
          signature: trimmed,
        });
        continue;
      }
    }

    // Rust
    if (isRust) {
      const rustStructMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?struct\s+([a-zA-Z0-9_]+)/);
      if (rustStructMatch) {
        const name = rustStructMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        symbols.push({
          name,
          kind: 'struct',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees: [],
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      const rustTraitMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?trait\s+([a-zA-Z0-9_]+)/);
      if (rustTraitMatch) {
        const name = rustTraitMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        symbols.push({
          name,
          kind: 'trait',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees: [],
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      const rustEnumMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?enum\s+([a-zA-Z0-9_]+)/);
      if (rustEnumMatch) {
        const name = rustEnumMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        symbols.push({
          name,
          kind: 'enum',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees: [],
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      const rustImplMatch = trimmed.match(/^impl(?:\s*<[^>]*>)?\s+([a-zA-Z0-9_:]+)(?:\s+for\s+([a-zA-Z0-9_:]+))?/);
      if (rustImplMatch) {
        const traitName = rustImplMatch[2] ? rustImplMatch[1] : null;
        const structName = rustImplMatch[2] ? rustImplMatch[2] : rustImplMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, structName);
        symbols.push({
          name: structName,
          kind: 'impl',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: traitName ? [traitName] : [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      const rustFnMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:const\s+)?(?:unsafe\s+)?(?:extern\s+(?:"[^"]*"\s+)?)?fn\s+([a-zA-Z0-9_]+)\s*(?:<[^>]*>)?\s*\(/);
      if (rustFnMatch) {
        const name = rustFnMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }
    }

    // Go
    if (isGo) {
      const goTypeMatch = trimmed.match(/^type\s+([a-zA-Z0-9_]+)\s+(struct|interface)\b/);
      if (goTypeMatch) {
        const name = goTypeMatch[1];
        const kind = goTypeMatch[2];
        const endLine = findClosingBraceLine(lines, i);
        symbols.push({
          name,
          kind,
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees: [],
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      const goFuncMatch = trimmed.match(/^func\s+(?:\([^)]*\)\s+)?([a-zA-Z0-9_]+)\s*\(/);
      if (goFuncMatch) {
        const name = goFuncMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }
    }

    // Swift
    if (isSwift) {
      const swiftTypeMatch = trimmed.match(/^(?:(?:public|private|fileprivate|internal|open|final)\s+)*(class|struct|enum|protocol|actor|extension)\s+([a-zA-Z0-9_]+)(?:<[^>]*>)?(?:\s*:\s*([^{]+))?/);
      if (swiftTypeMatch) {
        const kind = swiftTypeMatch[1];
        const name = swiftTypeMatch[2];
        const rawProto = swiftTypeMatch[3];
        const protos = rawProto ? rawProto.split(',').map(s => s.trim()).filter(Boolean) : [];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: kind === 'protocol' ? 'interface' : kind,
          file: relPath,
          startLine: i + 1,
          endLine,
          extends: kind === 'class' ? (protos.length > 1 ? protos[0] : null) : null,
          implements: kind === 'class' ? (protos.length > 1 ? protos.slice(1) : protos) : protos,
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      const swiftFuncMatch = trimmed.match(/^(?:(?:public|private|fileprivate|internal|open|static|class|override|mutating|async)\s+)*func\s+([a-zA-Z0-9_]+)\s*(?:<[^>]*>)?\s*\(/);
      if (swiftFuncMatch) {
        const name = swiftFuncMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }
    }

    // Kotlin
    if (isKotlin) {
      const ktClassMatch = trimmed.match(/^(?:(?:data|sealed|open|abstract|internal|public|private)\s+)*(class|interface|object)\s+([a-zA-Z0-9_]+)(?:<[^>]*>)?(?:\([^)]*\))?(?:\s*:\s*([^{]+))?/);
      if (ktClassMatch) {
        const kind = ktClassMatch[1];
        const name = ktClassMatch[2];
        const rawBases = ktClassMatch[3];
        const bases = rawBases ? rawBases.split(',').map(s => s.replace(/\([^)]*\)/g, '').trim()).filter(Boolean) : [];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: kind === 'object' ? 'class' : kind,
          file: relPath,
          startLine: i + 1,
          endLine,
          extends: bases[0] || null,
          implements: bases.slice(1),
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      const ktFunMatch = trimmed.match(/^(?:(?:suspend|override|open|abstract|public|private|internal)\s+)*fun\s+(?:<[^>]*>\s*)?([a-zA-Z0-9_]+)\s*\(/);
      if (ktFunMatch) {
        const name = ktFunMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }
    }

    // Scala
    if (isScala) {
      const scalaClassMatch = trimmed.match(/^(?:case\s+)?(class|trait|object)\s+([a-zA-Z0-9_]+)(?:<[^>]*>)?(?:\s+extends\s+([a-zA-Z0-9_.]+))?(?:\s+with\s+([^{]+))?/);
      if (scalaClassMatch) {
        const kind = scalaClassMatch[1];
        const name = scalaClassMatch[2];
        const base = scalaClassMatch[3] ? scalaClassMatch[3].trim() : null;
        const rawWith = scalaClassMatch[4];
        const withList = rawWith ? rawWith.split(/\s+with\s+/).map(s => s.trim()).filter(Boolean) : [];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: kind === 'trait' ? 'interface' : kind,
          file: relPath,
          startLine: i + 1,
          endLine,
          extends: base,
          implements: withList,
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      const scalaDefMatch = trimmed.match(/^def\s+([a-zA-Z0-9_]+)(?:<[^>]*>)?\s*\(/);
      if (scalaDefMatch) {
        const name = scalaDefMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }
    }

    // JavaScript / TypeScript
    if (isJsTs) {
      // CommonJS module.exports = function name(...)
      const cjsFnMatch = trimmed.match(/^module\.exports\s*=\s*(?:async\s+)?function\s+([a-zA-Z0-9_$]+)/);
      if (cjsFnMatch) {
        const name = cjsFnMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      // CommonJS (module.)exports.name = ...
      const cjsExportMatch = trimmed.match(/^(?:module\.)?exports\.([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(?:async\s*)?(?:function|\([^)]*\)\s*=>|[a-zA-Z_$][a-zA-Z0-9_$]*\s*=>)/);
      if (cjsExportMatch) {
        const name = cjsExportMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      // Class definitions (JS / TS)
      const classMatch = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([a-zA-Z0-9_$]+)(?:\s+extends\s+([a-zA-Z0-9_$]+))?(?:\s+implements\s+([^{]+))?/);
      if (classMatch) {
        const name = classMatch[1];
        const extendsClass = classMatch[2] || null;
        const rawImplements = classMatch[3];
        const implementsList = rawImplements
          ? rawImplements.split(',').map(s => s.replace(/<[^>]*>/g, '').trim()).filter(Boolean)
          : [];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'class',
          file: relPath,
          startLine: i + 1,
          endLine,
          extends: extendsClass,
          implements: implementsList,
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      // Interfaces (TS)
      const ifaceMatch = trimmed.match(/^(?:export\s+)?interface\s+([a-zA-Z0-9_$]+)(?:\s+extends\s+([^{]+))?/);
      if (ifaceMatch) {
        const name = ifaceMatch[1];
        const rawExtends = ifaceMatch[2];
        const extendsList = rawExtends
          ? rawExtends.split(',').map(s => s.replace(/<[^>]*>/g, '').trim()).filter(Boolean)
          : [];
        const endLine = findClosingBraceLine(lines, i);
        symbols.push({
          name,
          kind: 'interface',
          file: relPath,
          startLine: i + 1,
          endLine,
          extends: extendsList[0] || null,
          implements: extendsList,
          callees: [],
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      // Enums
      const enumMatch = trimmed.match(/^(?:export\s+)?(?:const\s+)?enum\s+([a-zA-Z0-9_$]+)/);
      if (enumMatch) {
        const name = enumMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        symbols.push({
          name,
          kind: 'enum',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees: [],
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      // Types
      const typeMatch = trimmed.match(/^(?:export\s+)?type\s+([a-zA-Z0-9_$]+)(?:<[^>]*>)?\s*=/);
      if (typeMatch) {
        const name = typeMatch[1];
        symbols.push({
          name,
          kind: 'type',
          file: relPath,
          startLine: i + 1,
          endLine: i + 1,
          implements: [],
          callees: [],
          signature: trimmed.trim(),
        });
        continue;
      }

      // Standard function declaration
      const fnMatch = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function(?:\s*\*|\s+)([a-zA-Z0-9_$]+)\s*\(/);
      if (fnMatch) {
        const name = fnMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      // Variable function expression or arrow function
      const varFnMatch = trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([a-zA-Z0-9_$]+)(?:\s*:\s*[^=]+)?\s*=\s*(?:async\s*)?(?:(?:\([^)]*\)|[a-zA-Z0-9_$]+)\s*=>|function\b)/);
      if (varFnMatch) {
        const name = varFnMatch[1];
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: 'function',
          file: relPath,
          startLine: i + 1,
          endLine,
          implements: [],
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      // Class Methods, Getters/Setters & #private methods
      if (trimmed.includes('{')) {
        const strippedJs = trimmed.replace(/^(?:(?:public|private|protected|static|readonly|override|abstract|async|get|set)\s+)+/, '');
        const methodMatch = strippedJs.match(/^(#?[a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?:<[^>]*>)?\s*\([^;()]*\)\s*(?::\s*[^{;=]+)?\s*\{/);
        if (methodMatch) {
          const name = methodMatch[1];
          if (!CALLEE_RESERVED_WORDS.has(name) && name !== 'constructor') {
            const endLine = findClosingBraceLine(lines, i);
            const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
            symbols.push({
              name,
              kind: 'method',
              file: relPath,
              startLine: i + 1,
              endLine,
              implements: [],
              callees,
              signature: trimmed.replace(/\{$/, '').trim(),
            });
            continue;
          }
        }
      }
    }

    // Java, C#, C++, PHP, Dart classes & methods
    if (isJava || isCSharp || isCpp || isPhp || isDart) {
      // Classes / interfaces / enums / records / structs
      const typeDefMatch = trimmed.match(/^(?:(?:public|private|protected|internal|static|final|abstract|sealed|virtual|override|partial|readonly|open)\s+)*(class|interface|enum|record|struct)\s+([a-zA-Z0-9_]+)(?:<[^>]*>)?(?:\s+extends\s+([a-zA-Z0-9_.]+))?(?:\s+implements\s+([^{]+))?(?:\s*:\s*([^{]+))?/);
      if (typeDefMatch) {
        const kind = typeDefMatch[1];
        const name = typeDefMatch[2];
        let extendsName = typeDefMatch[3] ? typeDefMatch[3].trim() : null;
        let implementsList = [];
        if (typeDefMatch[4]) {
          implementsList = typeDefMatch[4].split(',').map(s => s.trim()).filter(Boolean);
        } else if (typeDefMatch[5]) {
          const colonBases = typeDefMatch[5].split(',').map(s => s.replace(/\b(?:public|private|protected|internal)\b/g, '').trim()).filter(Boolean);
          if (colonBases.length > 0) {
            extendsName = colonBases[0];
            implementsList = colonBases.slice(1);
          }
        }
        const endLine = findClosingBraceLine(lines, i);
        const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
        symbols.push({
          name,
          kind: kind === 'record' ? 'class' : kind,
          file: relPath,
          startLine: i + 1,
          endLine,
          extends: extendsName,
          implements: implementsList,
          callees,
          signature: trimmed.replace(/\{$/, '').trim(),
        });
        continue;
      }

      // PHP function
      if (isPhp) {
        const phpFnMatch = trimmed.match(/^(?:(?:public|private|protected|static)\s+)*function\s+([a-zA-Z0-9_]+)\s*\(/);
        if (phpFnMatch) {
          const name = phpFnMatch[1];
          const endLine = findClosingBraceLine(lines, i);
          const callees = extractCalleesFromLines(lines, i, endLine - 1, name);
          symbols.push({
            name,
            kind: 'function',
            file: relPath,
            startLine: i + 1,
            endLine,
            implements: [],
            callees,
            signature: trimmed.replace(/\{$/, '').trim(),
          });
          continue;
        }
      }

      // Typed methods
      if (trimmed.includes('{')) {
        const strippedMods = trimmed.replace(/^(?:(?:public|private|protected|internal|static|final|abstract|synchronized|virtual|override|async|inline|constexpr|extern|readonly|get|set)\s+)+/, '');
        const typedMethodMatch = strippedMods.match(/^([A-Za-z_][\w:<>,.?[\]*&]*(?:\s+[A-Za-z_*&][\w:<>,.?[\]*&]*){0,3})\s+(?:([A-Za-z_]\w*)::)?([A-Za-z_]\w*)\s*\([^;()]*\)\s*(?:throws\s+[^{;]+|const\s*)?\{/);
        if (typedMethodMatch) {
          const methodName = typedMethodMatch[3];
          if (!CALLEE_RESERVED_WORDS.has(methodName) && methodName !== 'if' && methodName !== 'for' && methodName !== 'while' && methodName !== 'switch' && methodName !== 'catch') {
            const endLine = findClosingBraceLine(lines, i);
            const callees = extractCalleesFromLines(lines, i, endLine - 1, methodName);
            symbols.push({
              name: methodName,
              kind: 'method',
              file: relPath,
              startLine: i + 1,
              endLine,
              implements: [],
              callees,
              signature: trimmed.replace(/\{$/, '').trim(),
            });
            continue;
          }
        }
      }
    }
  }

  return symbols;
}

export function scanProjectCodeIndex(projectDir, { maxFiles = 40 } = {}) {
  const targetDir = path.resolve(projectDir || process.cwd());
  const files = collectSourceFiles(targetDir, { maxFiles });
  const allSymbols = [];
  const fileMap = new Map();

  for (const relPath of files) {
    const fullPath = path.join(targetDir, relPath);
    const content = readBoundedFile(fullPath);
    if (content === null) {
      continue;
    }

    const fileSymbols = parseFileSymbols(relPath, content);
    fileMap.set(relPath, {
      file: relPath,
      linesCount: content.split(/\r?\n/).length,
      symbols: fileSymbols,
    });
    for (const sym of fileSymbols) {
      allSymbols.push(sym);
    }
  }

  return {
    files,
    symbols: allSymbols,
    fileMap,
    [Symbol.iterator]() {
      return allSymbols[Symbol.iterator]();
    },
  };
}

const MEMOREAL_RULE_CONTENT = `---
name: memoreal-workflow
description: Use Memoreal MCP tools for deterministic cross-session memory, belief revision, and code intelligence before grepping files blind
alwaysApply: true
---

memoreal-workflow:

- At the start of a coding session, call \`build_context\` with your project \`namespace\` and a concise task query (and \`health\` in parallel) to load prior architectural decisions, user rules, and active tasks into Memoreal.
- Before grepping blind or assuming missing context, call \`recall_memories\`, \`search_code\`, or \`explain_code\`.
- Persist durable architectural decisions, bug root causes, and user corrections with \`encode_memory\` (or \`batch_encode\` for multiple facts), rate recalled memories with \`feedback\`, and run \`consolidate\` at session wrap-up.
`;

export async function bootstrapProjectContext({
  projectDir = process.cwd(),
  apiUrl,
  apiKey,
  namespace,
  fetchImpl = globalThis.fetch,
  writeIdeRules = false,
} = {}) {
  const targetDir = path.resolve(projectDir);
  const nsInfo = resolveProjectNamespaceInfo(targetDir, namespace, {});
  const resolvedNamespace = nsInfo.namespace;
  const effectiveApiUrl = resolveEffectiveApiUrl(apiUrl);
  const effectiveApiKey = resolveEffectiveApiKey(apiKey, { apiUrl: effectiveApiUrl });

  const headers = {
    'Content-Type': 'application/json',
    'X-Memoreal-Client-Version': MEMOREAL_CLIENT_VERSION,
    'User-Agent': `@kolivri/memoreal-mcp/${MEMOREAL_CLIENT_VERSION}`,
  };
  if (effectiveApiKey) {
    headers.Authorization = `Bearer ${effectiveApiKey}`;
  }
  if (!namespace && nsInfo.isCodeProject && nsInfo.legacyNamespace && nsInfo.legacyNamespace !== nsInfo.namespace) {
    headers['X-Memoreal-Legacy-Namespace'] = nsInfo.legacyNamespace;
    headers['X-Memoreal-Code-Project'] = '1';
  }

  // 1. Import markdown documentation & rules
  const knownDocNames = new Set([
    'claude.md',
    'claude.local.md',
    'agents.md',
    'readme.md',
    '.cursorrules',
    '.windsurfrules',
  ]);

  const candidateDocs = [];
  try {
    const topEntries = fs.readdirSync(targetDir, { withFileTypes: true });
    for (const entry of topEntries) {
      if (entry.isFile() && knownDocNames.has(entry.name.toLowerCase())) {
        candidateDocs.push(entry.name);
      }
    }
  } catch {}

  try {
    const claudeDir = path.join(targetDir, '.claude');
    if (fs.existsSync(claudeDir)) {
      const claudeEntries = fs.readdirSync(claudeDir, { withFileTypes: true });
      for (const entry of claudeEntries) {
        if (entry.isFile() && (entry.name.toLowerCase() === 'claude.md' || entry.name.toLowerCase() === 'claude.local.md')) {
          candidateDocs.push(path.join('.claude', entry.name).replace(/\\/g, '/'));
        }
      }
    }
  } catch {}

  if (candidateDocs.length === 0) {
    const fallbackList = ['CLAUDE.md', 'AGENTS.md', '.cursorrules', '.windsurfrules', 'README.md', path.join('.claude', 'CLAUDE.md')];
    for (const fb of fallbackList) {
      if (fs.existsSync(path.join(targetDir, fb))) {
        candidateDocs.push(fb.replace(/\\/g, '/'));
      }
    }
  }

  function docPriority(name) {
    const base = path.basename(name).toLowerCase();
    const isNested = name.startsWith('.claude');
    if (base === 'claude.md') return isNested ? 2 : 1;
    if (base === 'claude.local.md') return isNested ? 4 : 3;
    if (base === 'agents.md') return 5;
    if (base === '.cursorrules') return 6;
    if (base === '.windsurfrules') return 7;
    if (base === 'readme.md') return 8;
    return 9;
  }
  candidateDocs.sort((a, b) => docPriority(a) - docPriority(b));

  const seenRealPaths = new Set();
  const seenInodes = new Set();
  const validDocs = [];

  for (const docFile of candidateDocs) {
    const fullDocPath = path.join(targetDir, docFile);
    if (!fs.existsSync(fullDocPath)) continue;

    let st;
    try {
      st = fs.statSync(fullDocPath);
      if (!st.isFile()) continue;
    } catch {
      continue;
    }

    let realKey;
    try {
      realKey = fs.realpathSync.native ? fs.realpathSync.native(fullDocPath) : fs.realpathSync(fullDocPath);
    } catch {
      try {
        realKey = fs.realpathSync(fullDocPath);
      } catch {
        realKey = path.resolve(fullDocPath).toLowerCase();
      }
    }

    const normalizedKey = (process.platform === 'win32' || process.platform === 'darwin')
      ? realKey.toLowerCase()
      : realKey;

    if (seenRealPaths.has(normalizedKey)) {
      continue;
    }

    if (st.ino && st.dev) {
      const inodeKey = `${st.dev}:${st.ino}`;
      if (seenInodes.has(inodeKey)) {
        continue;
      }
      seenInodes.add(inodeKey);
    }

    seenRealPaths.add(normalizedKey);
    validDocs.push({ docFile: docFile.replace(/\\/g, '/'), fullDocPath });
  }

  const importedDocs = [];

  for (const doc of validDocs) {
    const content = readBoundedFile(doc.fullDocPath);
    if (!content || !content.trim()) continue;

    try {
      const resp = await fetchImpl(`${effectiveApiUrl}/v1/memories/import`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          namespace: resolvedNamespace,
          content,
          type: 'semantic',
        }),
      });
      if (resp && resp.ok) {
        importedDocs.push(doc.docFile);
      }
    } catch {
      // Do not push on HTTP error or network failure
    }
  }

  // 2. Scan code index (up to 40 files) and batch import symbols (capped at 150)
  const indexResult = scanProjectCodeIndex(targetDir, { maxFiles: 40 });
  const symbolMemories = indexResult.symbols.map(s => {
    let desc = `[code:${s.kind}] ${s.name} in ${s.file}:${s.startLine}-${s.endLine}`;
    if (s.implements && s.implements.length > 0) {
      desc += ` implements ${s.implements.join(', ')}`;
    }
    if (s.callees && s.callees.length > 0) {
      desc += ` calls: ${s.callees.slice(0, 10).join(', ')}`;
    }
    const ctx = [
      ['file', s.file],
      ['symbol', s.name],
      ['kind', s.kind],
      ['line', String(s.startLine)],
      ['lines', `${s.startLine}-${s.endLine}`],
    ];
    if (s.callees && s.callees.length > 0) {
      ctx.push(['calls', s.callees.slice(0, 10).join(',')]);
    }
    if (s.implements && s.implements.length > 0) {
      ctx.push(['implements', s.implements.join(',')]);
    }
    return {
      content: desc,
      type: 'semantic',
      salience: 0.7,
      context: ctx,
    };
  });

  const batchMemories = symbolMemories.slice(0, 150);
  let batchOk = false;

  if (batchMemories.length > 0) {
    try {
      const batchResp = await fetchImpl(`${effectiveApiUrl}/v1/memories/batch`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          namespace: resolvedNamespace,
          memories: batchMemories,
        }),
      });
      batchOk = Boolean(batchResp && batchResp.ok);
    } catch {
      batchOk = false;
    }
  }

  const symbolsIndexed = (batchMemories.length > 0 && batchOk) ? batchMemories.length : 0;

  // 3. Write IDE rules if requested and .cursor directory exists
  let ideRulesWritten = false;
  if (writeIdeRules) {
    const cursorDir = path.join(targetDir, '.cursor');
    if (fs.existsSync(cursorDir)) {
      const rulesDir = path.join(cursorDir, 'rules');
      fs.mkdirSync(rulesDir, { recursive: true });
      const ruleFile = path.join(rulesDir, 'memoreal.mdc');
      if (fs.existsSync(ruleFile)) {
        const bakFile = ruleFile + '.bak';
        fs.copyFileSync(ruleFile, bakFile);
      }
      let ruleContent = MEMOREAL_RULE_CONTENT;
      try {
        const bundledRulePath = path.resolve(
          path.dirname(fileURLToPath(import.meta.url)),
          '..',
          'rules',
          'memoreal.mdc'
        );
        if (fs.existsSync(bundledRulePath)) {
          ruleContent = fs.readFileSync(bundledRulePath, 'utf8');
        }
      } catch {}
      fs.writeFileSync(ruleFile, ruleContent, 'utf8');
      ideRulesWritten = true;
    }
  }

  return {
    ok: true,
    success: true,
    bootstrapped: true,
    namespace: resolvedNamespace,
    ...(nsInfo.legacyNamespace ? { legacyNamespace: nsInfo.legacyNamespace } : {}),
    docsImported: importedDocs,
    docs_imported: importedDocs.length,
    importedCount: importedDocs.length,
    symbolsIndexed,
    symbols_extracted: indexResult.symbols.length,
    totalSymbolsScanned: indexResult.symbols.length,
    filesScanned: indexResult.files.length,
    ideRulesWritten,
  };
}

function isTestFile(filePath) {
  const normalized = filePath.replace(/\\/g, '/');
  const baseName = path.basename(normalized);
  const ext = path.extname(normalized).toLowerCase();

  // Test directories
  if (
    normalized.startsWith('test/') ||
    normalized.startsWith('tests/') ||
    normalized.startsWith('spec/') ||
    normalized.includes('/test/') ||
    normalized.includes('/tests/') ||
    normalized.includes('/spec/') ||
    normalized.includes('__tests__/') ||
    normalized.includes('src/test/')
  ) {
    return true;
  }

  // File naming patterns per language
  if (baseName.includes('.test.') || baseName.includes('.spec.')) {
    return true;
  }
  if (ext === '.go' && baseName.endsWith('_test.go')) {
    return true;
  }
  if ((ext === '.py' || ext === '.pyi') && (baseName.startsWith('test_') || baseName.endsWith('_test.py'))) {
    return true;
  }
  if (ext === '.java' && (baseName.endsWith('Test.java') || baseName.endsWith('Tests.java'))) {
    return true;
  }
  if ((ext === '.kt' || ext === '.kts') && (baseName.endsWith('Test.kt') || baseName.endsWith('Tests.kt') || baseName.endsWith('Spec.kt'))) {
    return true;
  }
  if (ext === '.scala' && (baseName.endsWith('Test.scala') || baseName.endsWith('Spec.scala'))) {
    return true;
  }
  if (ext === '.cs' && (baseName.endsWith('Test.cs') || baseName.endsWith('Tests.cs'))) {
    return true;
  }
  if (ext === '.rb' && (baseName.endsWith('_spec.rb') || baseName.endsWith('_test.rb'))) {
    return true;
  }
  if (ext === '.exs' && baseName.endsWith('_test.exs')) {
    return true;
  }
  if (ext === '.php' && baseName.endsWith('Test.php')) {
    return true;
  }
  if (ext === '.dart' && baseName.endsWith('_test.dart')) {
    return true;
  }

  return false;
}

function getCandidateTestPaths(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  const baseName = path.basename(relPath, ext);
  const dirName = path.dirname(relPath);

  const candidates = [];
  if (['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx'].includes(ext)) {
    candidates.push(`test/${baseName}.test.mjs`);
    candidates.push(`test/${baseName}.test.js`);
    candidates.push(`test/${baseName}.test.ts`);
    candidates.push(`tests/${baseName}.test.js`);
    candidates.push(`tests/${baseName}.test.ts`);
    candidates.push(`${dirName}/${baseName}.test${ext}`);
    candidates.push(`${dirName}/${baseName}.spec${ext}`);
  } else if (ext === '.py' || ext === '.pyi') {
    candidates.push(`tests/test_${baseName}.py`);
    candidates.push(`test/test_${baseName}.py`);
    candidates.push(`${dirName}/test_${baseName}.py`);
    candidates.push(`${dirName}/${baseName}_test.py`);
  } else if (ext === '.go') {
    candidates.push(`${dirName}/${baseName}_test.go`);
    candidates.push(`test/${baseName}_test.go`);
  } else if (ext === '.rs') {
    candidates.push(`tests/${baseName}.rs`);
    candidates.push(`tests/${baseName}_test.rs`);
    candidates.push(`test/${baseName}.rs`);
  } else if (ext === '.java') {
    candidates.push(`src/test/java/${baseName}Test.java`);
    candidates.push(`src/test/java/${baseName}Tests.java`);
    candidates.push(`test/${baseName}Test.java`);
    candidates.push(`tests/${baseName}Test.java`);
  } else if (ext === '.kt' || ext === '.kts') {
    candidates.push(`src/test/kotlin/${baseName}Test.kt`);
    candidates.push(`test/${baseName}Test.kt`);
    candidates.push(`test/${baseName}Spec.kt`);
  } else if (ext === '.scala') {
    candidates.push(`src/test/scala/${baseName}Spec.scala`);
    candidates.push(`test/${baseName}Spec.scala`);
    candidates.push(`test/${baseName}Test.scala`);
  } else if (ext === '.cs') {
    candidates.push(`tests/${baseName}Tests.cs`);
    candidates.push(`test/${baseName}Tests.cs`);
    candidates.push(`test/${baseName}Test.cs`);
  } else if (ext === '.rb') {
    candidates.push(`spec/${baseName}_spec.rb`);
    candidates.push(`test/${baseName}_test.rb`);
  } else if (ext === '.ex' || ext === '.exs') {
    candidates.push(`test/${baseName}_test.exs`);
  } else if (ext === '.php') {
    candidates.push(`tests/${baseName}Test.php`);
    candidates.push(`test/${baseName}Test.php`);
  } else if (ext === '.dart') {
    candidates.push(`test/${baseName}_test.dart`);
  } else {
    candidates.push(`test/${baseName}.test.js`);
    candidates.push(`test/${baseName}.test.mjs`);
  }
  return candidates;
}

function getIdiomaticMissingTestPath(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  const baseName = path.basename(relPath, ext);
  const dirName = path.dirname(relPath);

  if (['.js', '.mjs', '.cjs', '.jsx'].includes(ext)) {
    return `test/${baseName}.test.mjs`;
  }
  if (['.ts', '.mts', '.cts', '.tsx'].includes(ext)) {
    return `test/${baseName}.test.ts`;
  }
  if (ext === '.py' || ext === '.pyi') {
    return `tests/test_${baseName}.py`;
  }
  if (ext === '.go') {
    return `${dirName}/${baseName}_test.go`;
  }
  if (ext === '.rs') {
    return `tests/${baseName}_test.rs`;
  }
  if (ext === '.java') {
    return `src/test/java/${baseName}Test.java`;
  }
  if (ext === '.kt' || ext === '.kts') {
    return `test/${baseName}Test.kt`;
  }
  if (ext === '.scala') {
    return `test/${baseName}Spec.scala`;
  }
  if (ext === '.cs') {
    return `tests/${baseName}Tests.cs`;
  }
  if (ext === '.rb') {
    return `spec/${baseName}_spec.rb`;
  }
  if (ext === '.ex' || ext === '.exs') {
    return `test/${baseName}_test.exs`;
  }
  if (ext === '.php') {
    return `tests/${baseName}Test.php`;
  }
  if (ext === '.dart') {
    return `test/${baseName}_test.dart`;
  }
  return `test/${baseName}.test.mjs`;
}

function extractStackFrames(text) {
  if (typeof text !== 'string') return [];
  const bounded = boundContent(String(text || ''));
  const frames = [];
  const seen = new Set();

  function addFrame(file, lineStr) {
    const line = parseInt(lineStr, 10);
    if (!file || isNaN(line) || line <= 0) return;
    const cleanFile = file.trim().replace(/^["']|["']$/g, '');
    const key = `${cleanFile}:${line}`;
    if (!seen.has(key)) {
      seen.add(key);
      frames.push({ file: cleanFile, line });
    }
  }

  const extList = 'js|mjs|cjs|jsx|ts|mts|cts|tsx|py|pyi|rs|go|java|kt|kts|scala|cs|c|h|cpp|cc|cxx|hpp|hh|hxx|swift|dart|php|rb|ex|exs|lua|sh|sql';
  const genRe = new RegExp(`(?<![\\w./\\\\-])([\\w./\\\\-]+\\.(?:${extList})):(\\d+)(?::\\d+)?`, 'i');

  const rawLines = bounded.split(/\r?\n/);
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].slice(0, 2000);
    if (!line) continue;

    // 1. Python: File "app.py", line 10
    const pyMatch = line.match(/File\s+"([^"]+)",\s+line\s+(\d+)/);
    if (pyMatch) {
      addFrame(pyMatch[1], pyMatch[2]);
      continue;
    }

    // 2. Java / Kotlin / Scala: (Cls.java:10)
    const jvmMatch = line.match(/\(([\w./\\-]+\.(?:java|kt|kts|scala)):(\d+)\)/);
    if (jvmMatch) {
      addFrame(jvmMatch[1], jvmMatch[2]);
      continue;
    }

    // 3. C#: in /path/File.cs:line 10
    const csMatch = line.match(/\bin\s+([^\r\n:]+?\.cs):line\s+(\d+)/i);
    if (csMatch) {
      addFrame(csMatch[1], csMatch[2]);
      continue;
    }

    // 4. PHP: File.php on line 10 OR File.php(10)
    const phpMatch = line.match(/(?<![\w./\\-])([\w./\\-]+\.php)(?:\s+on\s+line\s+(\d+)|\((\d+)\))/i);
    if (phpMatch) {
      addFrame(phpMatch[1], phpMatch[2] || phpMatch[3]);
      continue;
    }

    // 5. Rust: at src/lib.rs:10:5 OR --> src/lib.rs:10:5
    const rustMatch = line.match(/(?:at\s+|-->\s+)([\w./\\-]+\.rs):(\d+)/);
    if (rustMatch) {
      addFrame(rustMatch[1], rustMatch[2]);
      continue;
    }

    // 6. Ruby: file.rb:10:in
    const rbMatch = line.match(/(?<![\w./\\-])([\w./\\-]+\.rb):(\d+):in\b/);
    if (rbMatch) {
      addFrame(rbMatch[1], rbMatch[2]);
      continue;
    }

    // 7. General V8 / Go / C / C++ / Swift: file.ext:line
    const genMatch = line.match(genRe);
    if (genMatch) {
      addFrame(genMatch[1], genMatch[2]);
    }
  }

  return frames;
}

export function runLocalCodeIntelFallback(toolName, args = {}, projectDir = process.cwd()) {
  const targetDir = path.resolve(args.project_dir || args.path || projectDir);
  const index = scanProjectCodeIndex(targetDir, { maxFiles: 100 });

  switch (toolName) {
    case 'find_file': {
      const rawQuery = (args.query || args.pattern || args.name || '').trim();
      const limit = Number(args.limit) > 0 ? Number(args.limit) : 20;
      const q = rawQuery.toLowerCase();
      let matches = [];
      if (!q) {
        matches = [...index.files];
      } else if (q.includes('*') || q.includes('?')) {
        matches = index.files.filter(f => {
          const fLower = f.toLowerCase();
          const baseLower = path.basename(f).toLowerCase();
          return wildcardMatch(fLower, q) || wildcardMatch(baseLower, q);
        });
      } else {
        matches = index.files.filter(f => f.toLowerCase().includes(q) || path.basename(f).toLowerCase().includes(q));
      }
      const limitedMatches = matches.slice(0, limit);
      const results = limitedMatches.map(f => ({
        file: f,
        path: f,
        name: path.basename(f),
      }));
      return {
        query: rawQuery,
        files: limitedMatches,
        matches: limitedMatches,
        results,
        total_matches: matches.length,
        total_candidates: matches.length,
      };
    }

    case 'find_references': {
      const target = (args.symbol || args.target || args.query || '').trim();
      const limit = Number(args.limit) > 0 ? Number(args.limit) : 50;
      if (!target) {
        return {
          symbol: '',
          target: '',
          references: [],
          count: 0,
          results: [],
          total_candidates: 0,
        };
      }
      const references = [];
      const { testRe } = buildIdentifierRegex(target);

      for (const relPath of index.files) {
        const full = path.join(targetDir, relPath);
        const content = readBoundedFile(full);
        if (!content) continue;
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (testRe.test(lines[i])) {
            const lineTrim = lines[i].trim();
            references.push({
              file: relPath,
              line: i + 1,
              line_content: lineTrim,
              snippet: lineTrim,
            });
          }
        }
      }

      const limitedRefs = references.slice(0, limit);
      const results = limitedRefs.map(r => ({
        file: r.file,
        line: r.line,
        content: r.line_content,
        snippet: r.snippet,
        memory: { content: `${r.file}:${r.line}: ${r.line_content}` },
      }));

      return {
        symbol: target,
        target,
        references: limitedRefs,
        count: limitedRefs.length,
        results,
        total_candidates: references.length,
      };
    }

    case 'impact': {
      const target = (args.symbol || args.target || args.file || '').trim();
      const maxDepth = Number(args.max_depth) || 5;
      const limit = Number(args.limit) || 200;
      const affected = [];
      const directCallers = [];
      const affectedFiles = new Set();
      const visited = new Set();

      if (target) {
        const queue = [[target, 0]];
        visited.add(target);

        while (queue.length > 0 && affected.length < limit) {
          const [curr, depth] = queue.shift();
          if (depth >= maxDepth) continue;

          for (const sym of index.symbols) {
            if (sym.callees && sym.callees.includes(curr)) {
              if (!visited.has(sym.name)) {
                visited.add(sym.name);
                const callerObj = {
                  name: sym.name,
                  file: sym.file,
                  line: sym.startLine,
                  kind: sym.kind,
                  depth: depth + 1,
                  confidence: Math.max(0.2, Number((1.0 - (depth * 0.15)).toFixed(2))),
                };
                if (depth === 0) {
                  directCallers.push(callerObj);
                }
                affected.push(callerObj);
                affectedFiles.add(sym.file);
                queue.push([sym.name, depth + 1]);
                if (affected.length >= limit) break;
              }
            }
          }
        }

        // Also check file name match
        for (const file of index.files) {
          if (file.includes(target)) {
            affectedFiles.add(file);
          }
        }
      }

      const impactScore = affected.length * 10 + affectedFiles.size * 5;
      const riskLevel = impactScore > 40 ? 'high' : impactScore > 10 ? 'medium' : 'low';

      return {
        symbol: target,
        target,
        affected,
        direct_callers: directCallers,
        affected_files: Array.from(affectedFiles),
        impact_score: impactScore,
        risk_level: riskLevel,
        results: affected,
        total_candidates: affected.length,
      };
    }

    case 'call_tree': {
      const target = (args.symbol || args.target || '').trim();
      const direction = args.direction === 'out' ? 'out' : 'in';
      const maxDepth = Number(args.max_depth) || 5;

      const visited = new Set();
      let nodeCount = 0;

      function buildTree(currentName, depth) {
        if (depth > maxDepth || visited.has(currentName)) return null;
        visited.add(currentName);
        nodeCount++;

        const node = {
          name: currentName,
          depth,
          children: [],
        };

        if (direction === 'out') {
          // Outgoing calls: what does currentName call?
          const matchSym = index.symbols.find(s => s.name === currentName);
          if (matchSym && matchSym.callees) {
            for (const callee of matchSym.callees) {
              const child = buildTree(callee, depth + 1);
              if (child) node.children.push(child);
            }
          }
        } else {
          // Incoming calls: what calls currentName?
          const callers = index.symbols.filter(s => s.callees && s.callees.includes(currentName));
          for (const caller of callers) {
            const child = buildTree(caller.name, depth + 1);
            if (child) node.children.push(child);
          }
        }

        visited.delete(currentName);
        return node;
      }

      const tree = target ? buildTree(target, 1) : null;
      const resolvedTree = tree || { name: target || 'none', depth: 0, children: [] };
      return {
        symbol: target,
        target,
        direction,
        max_depth: maxDepth,
        tree: resolvedTree,
        total_nodes: nodeCount,
        results: tree ? [tree] : [],
        total_candidates: nodeCount,
      };
    }

    case 'navigate': {
      const target = (args.symbol || args.target || '').trim();
      const cursor = (args.cursor || '').trim();
      const destination = args.destination || 'definition';
      const maxChildren = Number(args.max_children) || 40;
      const locations = [];

      if (target) {
        if (destination === 'references') {
          const refResult = runLocalCodeIntelFallback('find_references', { target }, targetDir);
          for (const ref of refResult.references) {
            locations.push({
              id: `ref:${ref.file}:${ref.line}`,
              file: ref.file,
              line: ref.line,
              kind: 'reference',
              snippet: ref.snippet || ref.line_content,
            });
          }
        } else {
          const matching = index.symbols.filter(s => s.name === target || s.name.toLowerCase() === target.toLowerCase());
          for (const m of matching) {
            locations.push({
              id: `symbol:${m.file}:${m.startLine}`,
              name: m.name,
              file: m.file,
              line: m.startLine,
              end_line: m.endLine,
              kind: m.kind,
              signature: m.signature,
            });
          }
        }
      }

      const nodeName = target || path.basename(targetDir);
      const node = {
        id: cursor || target || 'root',
        kind: target ? 'symbol' : 'project',
        name: nodeName,
      };

      const children = locations.length > 0
        ? locations.slice(0, maxChildren)
        : index.files.slice(0, maxChildren).map(f => ({ id: `file:${f}`, kind: 'file', path: f }));

      return {
        target,
        symbol: target,
        cursor,
        destination,
        node,
        children,
        locations,
        results: locations.length > 0 ? locations : children,
        total_candidates: locations.length > 0 ? locations.length : children.length,
      };
    }

    case 'get_hierarchy': {
      const target = (args.node || args.target || args.symbol || args.class || '').trim();
      const maxChildren = Number(args.max_children) || 40;
      const matchingSym = index.symbols.find(s => s.name === target);
      const supertypes = matchingSym && matchingSym.implements ? [...matchingSym.implements] : [];
      if (matchingSym && matchingSym.extends) {
        supertypes.unshift(matchingSym.extends);
      }

      const subtypes = [];
      for (const sym of index.symbols) {
        if (sym.name !== target) {
          if (sym.implements && sym.implements.includes(target)) {
            subtypes.push({ name: sym.name, file: sym.file, relation: 'implements', kind: sym.kind });
          } else if (sym.extends === target) {
            subtypes.push({ name: sym.name, file: sym.file, relation: 'extends', kind: sym.kind });
          }
        }
      }

      const ancestors = [
        { id: 'project:root', kind: 'project', name: path.basename(targetDir) },
      ];
      if (matchingSym) {
        ancestors.push({ id: `file:${matchingSym.file}`, kind: 'file', path: matchingSym.file });
      }

      let descendants = [];
      if (subtypes.length > 0) {
        descendants = subtypes.map(s => ({
          id: `symbol:${s.name}`,
          name: s.name,
          kind: s.kind || 'symbol',
          file: s.file,
          relation: s.relation,
        }));
      } else if (matchingSym) {
        const fileEntry = index.fileMap.get(matchingSym.file);
        if (fileEntry && fileEntry.symbols) {
          descendants = fileEntry.symbols
            .filter(s => s.name !== target)
            .map(s => ({ id: `symbol:${s.name}`, name: s.name, kind: s.kind, file: s.file }));
        }
      } else if (target && index.files.includes(target)) {
        const fileEntry = index.fileMap.get(target);
        if (fileEntry && fileEntry.symbols) {
          descendants = fileEntry.symbols.map(s => ({
            id: `symbol:${s.name}`,
            name: s.name,
            kind: s.kind,
            file: s.file,
          }));
        }
      } else {
        descendants = index.symbols.map(s => ({
          id: `symbol:${s.name}`,
          name: s.name,
          kind: s.kind,
          file: s.file,
        }));
      }

      const descendantsTotal = descendants.length;
      const limitedDescendants = descendants.slice(0, maxChildren);

      return {
        node: target,
        target,
        symbol: target,
        ancestors,
        descendants: limitedDescendants,
        descendants_total: descendantsTotal,
        supertypes,
        subtypes,
        implements: matchingSym?.implements || [],
        hierarchy: {
          name: target,
          supertypes,
          subtypes,
        },
        results: [...supertypes, ...subtypes.map(s => s.name)],
        total_candidates: supertypes.length + subtypes.length,
      };
    }

    case 'implementors': {
      const target = (args.symbol || args.interface_name || args.trait || args.target || args.interface || '').trim();
      const implementors = [];

      function matchesTrait(implName, searchTarget) {
        if (!implName || !searchTarget) return false;
        if (implName === searchTarget) return true;
        if (implName.endsWith(`::${searchTarget}`) || implName.endsWith(`.${searchTarget}`)) return true;
        const bareImpl = implName.split(/[.:]/).pop();
        const bareTarget = searchTarget.split(/[.:]/).pop();
        return bareImpl === bareTarget;
      }

      if (target) {
        for (const sym of index.symbols) {
          const allTraits = [...(sym.implements || [])];
          if (sym.extends && (sym.kind === 'class' || sym.kind === 'struct' || sym.kind === 'interface')) {
            allTraits.push(sym.extends);
          }
          if (allTraits.some(trait => matchesTrait(trait, target))) {
            implementors.push({
              name: sym.name,
              file: sym.file,
              line: sym.startLine,
              kind: sym.kind,
              signature: sym.signature,
            });
          }
        }
      }

      return {
        symbol: target,
        target,
        implementors,
        count: implementors.length,
        results: implementors,
        total_candidates: implementors.length,
      };
    }

    case 'dead_code': {
      const limit = Number(args.limit) || 200;
      const unusedSymbols = [];
      for (const sym of index.symbols) {
        // Skip common entrypoints
        if (sym.file.includes('server') || sym.file.includes('index') || sym.file.includes('main')) {
          continue;
        }
        let called = false;
        for (const other of index.symbols) {
          if (other !== sym && other.callees && other.callees.includes(sym.name)) {
            called = true;
            break;
          }
        }
        if (!called) {
          unusedSymbols.push({
            name: sym.name,
            file: sym.file,
            line: sym.startLine,
            kind: sym.kind,
          });
        }
      }

      const limitedUnused = unusedSymbols.slice(0, limit);

      return {
        candidates: limitedUnused,
        caveat: 'Static local reference scan; verify public exports and dynamic invocations before removal.',
        unused_symbols: limitedUnused,
        count: limitedUnused.length,
        results: limitedUnused,
        total_candidates: unusedSymbols.length,
      };
    }

    case 'test_gaps': {
      const limit = Number(args.limit) || 200;
      const uncoveredFiles = [];
      const missingTests = [];

      const testFiles = index.files.filter(f => isTestFile(f));
      const testReferencedSymbols = new Set();
      for (const tf of testFiles) {
        const fileEntry = index.fileMap.get(tf);
        if (fileEntry && fileEntry.symbols) {
          for (const s of fileEntry.symbols) {
            if (s.callees) {
              for (const c of s.callees) testReferencedSymbols.add(c);
            }
          }
        }
      }

      for (const relPath of index.files) {
        if (isTestFile(relPath)) {
          continue;
        }

        const ext = path.extname(relPath).toLowerCase();
        const fullSourcePath = path.join(targetDir, relPath);
        const content = readBoundedFile(fullSourcePath);

        // Rust inline tests #[cfg(test)] or mod tests
        if (ext === '.rs' && content && (/#\[cfg\(test\)\]/.test(content) || /\bmod\s+tests\b/.test(content))) {
          continue;
        }

        const candidates = getCandidateTestPaths(relPath);
        let hasTest = candidates.some(c => fs.existsSync(path.join(targetDir, c)) || index.files.includes(c));

        if (!hasTest) {
          const fileEntry = index.fileMap.get(relPath);
          if (fileEntry && fileEntry.symbols && fileEntry.symbols.length > 0) {
            for (const sym of fileEntry.symbols) {
              if (testReferencedSymbols.has(sym.name)) {
                hasTest = true;
                break;
              }
            }
          }
        }

        if (!hasTest) {
          uncoveredFiles.push(relPath);
          missingTests.push(getIdiomaticMissingTestPath(relPath));
        }
      }

      const limitedFiles = uncoveredFiles.slice(0, limit);
      const gaps = limitedFiles.map(f => ({ file: f, path: f, name: path.basename(f) }));

      return {
        gaps,
        total_gaps: uncoveredFiles.length,
        uncovered_files: limitedFiles,
        missing_tests: missingTests.slice(0, limit),
        gap_count: uncoveredFiles.length,
        results: limitedFiles,
        total_candidates: uncoveredFiles.length,
      };
    }

    case 'diff_risk': {
      let diffText = String(args.diff || args.patch || '');
      const changedItems = Array.isArray(args.changed) ? args.changed : [];

      if (!diffText && changedItems.length === 0) {
        try {
          diffText = execFileSync('git', ['-C', targetDir, 'diff', 'HEAD'], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
          });
        } catch {}
      }

      let additions = 0;
      let deletions = 0;
      let touchesSignatures = false;
      const modifiedSymbols = [];
      const risks = [];
      const sigRe = /\b(?:function|class|def|defp|defmodule|defprotocol|defimpl|fn|func|fun|interface|struct|trait|enum|record|protocol|actor|extension|module)\b/;
      const symSigRe = /\b(?:function|class|def|defp|defmodule|defprotocol|defimpl|fn|func|fun|interface|struct|trait|enum|record|protocol|actor|extension|module)\s+([a-zA-Z_$][\w$]*[?!]?)/;

      if (diffText) {
        const diffLines = diffText.split(/\r?\n/);
        for (const dl of diffLines) {
          if (dl.startsWith('+') && !dl.startsWith('+++')) {
            additions++;
            if (sigRe.test(dl)) {
              touchesSignatures = true;
              const symMatch = dl.match(symSigRe);
              if (symMatch && !modifiedSymbols.includes(symMatch[1])) {
                modifiedSymbols.push(symMatch[1]);
              }
            }
          } else if (dl.startsWith('-') && !dl.startsWith('---')) {
            deletions++;
            if (sigRe.test(dl)) {
              touchesSignatures = true;
              const symMatch = dl.match(symSigRe);
              if (symMatch && !modifiedSymbols.includes(symMatch[1])) {
                modifiedSymbols.push(symMatch[1]);
              }
            }
          }
        }
      }

      // Check callers for changedItems or modifiedSymbols
      const itemsToCheck = Array.from(new Set([...changedItems, ...modifiedSymbols]));
      for (const item of itemsToCheck) {
        const callers = index.symbols.filter(s => s.callees && s.callees.includes(item));
        for (const c of callers) {
          risks.push({
            symbol: c.name,
            file: c.file,
            line: c.startLine,
            target: item,
            risk: 'medium',
            reason: `Calls modified symbol ${item}`,
          });
        }
        if (callers.length === 0) {
          risks.push({
            target: item,
            file: item,
            risk: 'low',
            reason: 'Modified definition or changed file',
          });
        }
      }

      const riskScore = additions + deletions + (touchesSignatures ? 30 : 0) + (changedItems.length * 10);
      const riskLevel = riskScore > 100 ? 'high' : riskScore > 30 ? 'medium' : 'low';
      const breakingChangeRisk = touchesSignatures || deletions > 50;

      if (risks.length === 0) {
        risks.push({
          target: 'workspace',
          risk_level: riskLevel,
          risk_score: riskScore,
          risk: riskLevel,
          reason: `Evaluated diff (+${additions}/-${deletions})`,
        });
      }

      const summary = `Diff evaluated as ${riskLevel} risk (score ${riskScore}, +${additions}/-${deletions}, ${risks.length} at-risk items)`;

      return {
        risks,
        summary,
        risk_level: riskLevel,
        risk_score: riskScore,
        additions,
        deletions,
        modified_symbols: modifiedSymbols,
        breaking_change_risk: breakingChangeRisk,
        results: risks,
        total_candidates: risks.length,
      };
    }

    case 'downstream_effects': {
      const target = (args.id || args.target || args.symbol || args.file || '').trim();
      const downstreamSymbols = [];
      const affectedModules = new Set();
      const affectedTests = [];

      if (target) {
        for (const sym of index.symbols) {
          if (sym.callees && sym.callees.includes(target)) {
            downstreamSymbols.push({
              name: sym.name,
              file: sym.file,
              line: sym.startLine,
              kind: sym.kind,
            });
            affectedModules.add(sym.file);
            if (sym.file.includes('test')) {
              affectedTests.push(sym.file);
            }
          }
        }
      }

      const effects = downstreamSymbols.map(s => ({
        id: `effect:${s.name}`,
        name: s.name,
        file: s.file,
        line: s.line,
        kind: s.kind || 'symbol',
      }));

      const depthReached = downstreamSymbols.length > 0 ? 1 : 0;

      return {
        id: target,
        target,
        symbol: target,
        effects,
        depth_reached: depthReached,
        downstream_symbols: downstreamSymbols,
        affected_modules: Array.from(affectedModules),
        affected_tests: affectedTests,
        results: downstreamSymbols,
        total_candidates: downstreamSymbols.length,
      };
    }

    case 'root_cause': {
      const errorText = String(args.id || args.error || args.trace || args.message || args.symbol || '');
      const potentialCauses = [];
      const matchedFiles = [];

      const frames = extractStackFrames(errorText);
      for (const frame of frames) {
        matchedFiles.push(frame.file);
        potentialCauses.push({
          file: frame.file,
          line: frame.line,
          snippet: `Frame match at ${frame.file}:${frame.line}`,
        });
      }

      const causes = potentialCauses.map((c, idx) => ({
        id: `cause:${idx + 1}`,
        file: c.file,
        line: c.line,
        description: c.snippet,
        snippet: c.snippet,
      }));

      const rootCauseId = causes.length > 0 ? causes[0].id : (errorText ? `root:${errorText.slice(0, 16)}` : null);

      return {
        id: errorText,
        error: errorText,
        causes,
        root_cause_id: rootCauseId,
        potential_causes: potentialCauses,
        matched_files: Array.from(new Set(matchedFiles)),
        root_cause_hypotheses: potentialCauses.map(c => `Potential fault origin at ${c.file}:${c.line}`),
        results: potentialCauses,
        total_candidates: potentialCauses.length,
      };
    }

    case 'trace_provenance': {
      const target = (args.id || args.target || args.symbol || args.file || '').trim();
      const originSymbol = index.symbols.find(s => s.name === target);
      const history = [];

      if (originSymbol) {
        history.push({
          id: `origin:${originSymbol.name}`,
          action: 'defined',
          file: originSymbol.file,
          line: originSymbol.startLine,
          kind: originSymbol.kind,
        });
      }

      const chain = history.length > 0
        ? [...history]
        : [{ id: `target:${target}`, action: 'referenced', file: null, line: null }];

      const trustScore = originSymbol ? 1.0 : 0.5;

      return {
        id: target,
        target,
        symbol: target,
        chain,
        trust_score: trustScore,
        origin_file: originSymbol?.file || null,
        definition_line: originSymbol?.startLine || null,
        history,
        provenance: {
          symbol: target,
          file: originSymbol?.file || null,
          line: originSymbol?.startLine || null,
          kind: originSymbol?.kind || null,
        },
        results: originSymbol ? [originSymbol] : [],
        total_candidates: originSymbol ? 1 : 0,
      };
    }

    case 'explain_diff': {
      let diffText = String(args.diff || args.patch || '');
      if (!diffText) {
        try {
          const gitArgs = args.staged ? ['diff', '--staged'] : ['diff', 'HEAD'];
          diffText = execFileSync('git', ['-C', targetDir, ...gitArgs], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
          });
        } catch {}
      }

      const filesChanged = [];
      const modifiedSymbolNames = [];
      let additions = 0;
      let deletions = 0;
      const sigRe = /\b(?:function|class|def|defp|defmodule|defprotocol|defimpl|fn|func|fun|interface|struct|trait|enum|record|protocol|actor|extension|module)\s+([a-zA-Z_$][\w$]*[?!]?)/;

      if (diffText) {
        const lines = diffText.split(/\r?\n/);
        for (const line of lines) {
          if (line.startsWith('diff --git')) {
            const m = line.match(/diff --git a\/(.*) b\/(.*)/);
            if (m && m[2]) filesChanged.push(m[2]);
          } else if (line.startsWith('+') && !line.startsWith('+++')) {
            additions++;
            const fnMatch = line.match(sigRe);
            if (fnMatch && !modifiedSymbolNames.includes(fnMatch[1])) {
              modifiedSymbolNames.push(fnMatch[1]);
            }
          } else if (line.startsWith('-') && !line.startsWith('---')) {
            deletions++;
            const fnMatch = line.match(sigRe);
            if (fnMatch && !modifiedSymbolNames.includes(fnMatch[1])) {
              modifiedSymbolNames.push(fnMatch[1]);
            }
          }
        }
      }

      const summary = `${filesChanged.length} files changed, +${additions} insertions, -${deletions} deletions`;
      return {
        explanation: summary,
        impacted_symbols: modifiedSymbolNames,
        summary,
        files_changed: filesChanged,
        additions,
        deletions,
        results: filesChanged.map(f => ({ file: f })),
        total_candidates: filesChanged.length,
      };
    }

    case 'explain_error': {
      const errorText = String(args.error || args.trace || args.message || '');
      let errorType = 'Error';
      let message = errorText;

      const typeMatch = errorText.match(/^([A-Za-z0-9_.]+(?:Error|Exception)):\s*(.*)/m) || errorText.match(/^(panic):\s*(.*)/m);
      if (typeMatch) {
        errorType = typeMatch[1];
        message = typeMatch[2];
      }

      let explanation = 'An error occurred during execution.';
      let recommendedFix = 'Inspect stack trace variables and verify input arguments.';

      if (errorType === 'TypeError') {
        explanation = 'A value was not of the expected type or a null/undefined property was accessed.';
        recommendedFix = 'Add optional chaining (?.) or guard checks before property access.';
      } else if (errorType === 'ReferenceError') {
        explanation = 'An identifier was referenced that has not been declared or imported.';
        recommendedFix = 'Ensure the variable or function is defined and imported in the file.';
      } else if (errorType === 'SyntaxError') {
        explanation = 'The code contains invalid syntax preventing parsing or compilation.';
        recommendedFix = 'Check brackets, quotes, or trailing commas near the error location.';
      } else if (errorType.includes('NullPointer') || errorType.includes('NilPointer')) {
        explanation = 'A null/nil pointer reference was dereferenced.';
        recommendedFix = 'Add null/nil guard checks before dereferencing.';
      } else if (errorType.includes('KeyError') || errorType.includes('IndexOutOf') || errorType.includes('ArrayIndex')) {
        explanation = 'An invalid key or out-of-bounds index was accessed.';
        recommendedFix = 'Check collection bounds or verify key existence before accessing.';
      } else if (errorType.toLowerCase().includes('panic')) {
        explanation = 'A runtime panic halted program execution.';
        recommendedFix = 'Inspect failing assertion, unwrap call, or bounds check.';
      }

      const frames = extractStackFrames(errorText);
      const matchedFrames = frames.map(f => `${f.file}:${f.line}`);
      if (matchedFrames.length > 0) {
        explanation += ` Failing frames detected: ${Array.from(new Set(matchedFrames)).join(', ')}.`;
      }

      return {
        explanation,
        suggested_fix: recommendedFix,
        recommended_fix: recommendedFix,
        error_type: errorType,
        message,
        results: [{
          error_type: errorType,
          message,
          explanation,
          recommended_fix: recommendedFix,
          suggested_fix: recommendedFix,
        }],
        total_candidates: 1,
      };
    }

    case 'rename': {
      const oldName = (args.symbol || args.old_name || args.from || '').trim();
      const newName = (args.new_name || args.to || '').trim();
      const limit = Number(args.limit) > 0 ? Number(args.limit) : 200;
      const worklist = [];

      const isValidOld = oldName && IDENTIFIER_REGEX.test(oldName);
      const isValidNew = newName && IDENTIFIER_REGEX.test(newName);

      if (isValidOld && isValidNew) {
        const { testRe, replaceRe } = buildIdentifierRegex(oldName);

        for (const relPath of index.files) {
          const full = path.join(targetDir, relPath);
          const content = readBoundedFile(full);
          if (!content) continue;
          const lines = content.split(/\r?\n/);

          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            if (testRe.test(line)) {
              const replacement = line.replace(replaceRe, () => newName);
              worklist.push({
                file: relPath,
                line: i + 1,
                original: line,
                replacement,
                snippet: line.trim(),
              });
            }
          }
        }
      }

      const limitedWorklist = worklist.slice(0, limit);

      return {
        symbol: oldName,
        old_name: oldName,
        new_name: newName,
        dry_run: true,
        worklist: limitedWorklist,
        total_occurrences: worklist.length,
        results: limitedWorklist,
        total_candidates: worklist.length,
      };
    }

    default:
      throw new Error(`Unsupported code intelligence tool: ${toolName}`);
  }
}
