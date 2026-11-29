import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveEffectiveApiKey, resolveEffectiveApiUrl } from './config-store.mjs';

export const PROJECT_MARKERS = [
  'CLAUDE.md',
  'AGENTS.md',
  'README.md',
  'package.json',
  'Cargo.toml',
  'pyproject.toml',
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
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.tsx',
  '.py',
  '.rs',
  '.go',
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
  '.next',
  '.turbo',
  'coverage',
]);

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
    .replace(/\/\.opencode\/worktrees(\/.*)?$/, '');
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
    return ns.replace(/\//g, '-');
  }

  const rawDir = projectDir ? path.resolve(projectDir) : process.cwd();
  const gitRoot = resolveGitRoot(rawDir);
  let p = stripWorktreeSuffix(rawDir.replace(/\\/g, '/'));
  if (gitRoot && gitRoot !== rawDir) {
    const strippedGitRoot = stripWorktreeSuffix(gitRoot.replace(/\\/g, '/'));
    p = strippedGitRoot || p;
  }
  p = p.replace(/\//g, '-');
  p = p.replace(/^org:+/, '');
  return p;
}

export function hasProjectMarkers(projectDir) {
  if (!projectDir || typeof projectDir !== 'string') return false;
  for (const marker of PROJECT_MARKERS) {
    if (fs.existsSync(path.join(projectDir, marker))) {
      return true;
    }
  }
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
      const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walkDir(path.join(dirPath, entry.name), relPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (CODE_EXTENSIONS.has(ext)) {
          collected.push(relPath);
        }
      }
    }
  }

  // Scan top-level source files
  try {
    const topEntries = fs.readdirSync(projectDir, { withFileTypes: true });
    topEntries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of topEntries) {
      if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (CODE_EXTENSIONS.has(ext)) {
          collected.push(entry.name);
        }
      }
    }
  } catch {}

  // Scan standard source directories
  for (const subDir of ['src', 'lib', 'app']) {
    const fullSub = path.join(projectDir, subDir);
    if (fs.existsSync(fullSub)) {
      try {
        const st = fs.statSync(fullSub);
        if (st.isDirectory()) {
          walkDir(fullSub, subDir);
        }
      } catch {}
    }
  }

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

function parseFileSymbols(relPath, content) {
  const lines = content.split(/\r?\n/);
  const symbols = [];
  const ext = path.extname(relPath).toLowerCase();
  const isPython = ext === '.py';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('/*')) {
      continue;
    }

    // Python class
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
    }

    // Class definitions (JS / TS)
    const classMatch = trimmed.match(/^(?:export\s+)?(?:default\s+)?class\s+([a-zA-Z0-9_$]+)(?:\s+extends\s+([a-zA-Z0-9_$]+))?(?:\s+implements\s+([^{]+))?/);
    if (!isPython && classMatch) {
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

    // Rust struct / trait / impl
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

    // Go struct / interface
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

    // Functions
    // 1. Standard function declaration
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

    // 2. Variable function expression or arrow function
    const varFnMatch = trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([a-zA-Z0-9_$]+)\s*=\s*(?:async\s*)?(?:(?:\([^)]*\)|[a-zA-Z0-9_$]+)\s*=>|function\b)/);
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

    // 3. Python def
    if (isPython) {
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

    // 4. Rust fn
    const rustFnMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:const\s+)?fn\s+([a-zA-Z0-9_]+)\s*(?:<[^>]*>)?\s*\(/);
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

    // 5. Go func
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

  return symbols;
}

export function scanProjectCodeIndex(projectDir, { maxFiles = 40 } = {}) {
  const targetDir = path.resolve(projectDir || process.cwd());
  const files = collectSourceFiles(targetDir, { maxFiles });
  const allSymbols = [];
  const fileMap = new Map();

  for (const relPath of files) {
    const fullPath = path.join(targetDir, relPath);
    let content = '';
    try {
      content = fs.readFileSync(fullPath, 'utf8');
    } catch {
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
  const resolvedNamespace = deriveProjectNamespace(targetDir, namespace);
  const effectiveApiUrl = resolveEffectiveApiUrl(apiUrl);
  const effectiveApiKey = resolveEffectiveApiKey(apiKey, { apiUrl: effectiveApiUrl });

  const headers = {
    'Content-Type': 'application/json',
  };
  if (effectiveApiKey) {
    headers.Authorization = `Bearer ${effectiveApiKey}`;
  }

  // 1. Import markdown documentation & rules
  const docFiles = ['CLAUDE.md', 'AGENTS.md', '.cursorrules', '.windsurfrules', 'README.md'];
  const importedDocs = [];

  for (const docFile of docFiles) {
    const fullDocPath = path.join(targetDir, docFile);
    if (!fs.existsSync(fullDocPath)) continue;

    let content = '';
    try {
      content = fs.readFileSync(fullDocPath, 'utf8');
    } catch {
      continue;
    }

    if (!content.trim()) continue;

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
        importedDocs.push(docFile);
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
    return {
      content: desc,
      type: 'semantic',
      salience: 0.7,
      context: [
        ['file', s.file],
        ['symbol', s.name],
        ['kind', s.kind],
        ['lines', `${s.startLine}-${s.endLine}`],
      ],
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
      const wordRegex = new RegExp(`\\b${target.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`);

      for (const relPath of index.files) {
        const full = path.join(targetDir, relPath);
        let content = '';
        try {
          content = fs.readFileSync(full, 'utf8');
        } catch {
          continue;
        }
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (wordRegex.test(lines[i])) {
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
      const target = (args.symbol || args.target || args.trait || args.interface || '').trim();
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
          if (sym.implements && sym.implements.some(trait => matchesTrait(trait, target))) {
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

      for (const relPath of index.files) {
        if (relPath.startsWith('test/') || relPath.startsWith('tests/') || relPath.includes('.test.') || relPath.includes('.spec.')) {
          continue;
        }
        const baseName = path.basename(relPath, path.extname(relPath));
        const testCandidate1 = `test/${baseName}.test.mjs`;
        const testCandidate2 = `test/${baseName}.test.js`;
        const testCandidate3 = `test/${baseName}.test.ts`;
        const hasTest =
          fs.existsSync(path.join(targetDir, testCandidate1)) ||
          fs.existsSync(path.join(targetDir, testCandidate2)) ||
          fs.existsSync(path.join(targetDir, testCandidate3));

        if (!hasTest) {
          uncoveredFiles.push(relPath);
          missingTests.push(`test/${baseName}.test.mjs`);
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

      if (diffText) {
        const diffLines = diffText.split(/\r?\n/);
        for (const dl of diffLines) {
          if (dl.startsWith('+') && !dl.startsWith('+++')) {
            additions++;
            if (/\b(?:function|class|def|fn|func|interface|struct)\b/.test(dl)) {
              touchesSignatures = true;
              const symMatch = dl.match(/\b(?:function|class|def|fn|func|interface|struct)\s+([a-zA-Z0-9_$]+)/);
              if (symMatch && !modifiedSymbols.includes(symMatch[1])) {
                modifiedSymbols.push(symMatch[1]);
              }
            }
          } else if (dl.startsWith('-') && !dl.startsWith('---')) {
            deletions++;
            if (/\b(?:function|class|def|fn|func|interface|struct)\b/.test(dl)) {
              touchesSignatures = true;
              const symMatch = dl.match(/\b(?:function|class|def|fn|func|interface|struct)\s+([a-zA-Z0-9_$]+)/);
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

      const frameRegex = /([a-zA-Z0-9_./-]+\.(?:js|mjs|cjs|jsx|ts|tsx|py|rs|go)):(\d+)(?::(\d+))?/g;
      let frameMatch;
      while ((frameMatch = frameRegex.exec(errorText)) !== null) {
        const filePath = frameMatch[1];
        const line = Number(frameMatch[2]);
        matchedFiles.push(filePath);
        potentialCauses.push({
          file: filePath,
          line,
          snippet: `Frame match at ${filePath}:${line}`,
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

      if (diffText) {
        const lines = diffText.split(/\r?\n/);
        for (const line of lines) {
          if (line.startsWith('diff --git')) {
            const m = line.match(/diff --git a\/(.*) b\/(.*)/);
            if (m && m[2]) filesChanged.push(m[2]);
          } else if (line.startsWith('+') && !line.startsWith('+++')) {
            additions++;
            const fnMatch = line.match(/\b(?:function|class|def|fn|func|interface|struct)\s+([a-zA-Z0-9_$]+)/);
            if (fnMatch && !modifiedSymbolNames.includes(fnMatch[1])) {
              modifiedSymbolNames.push(fnMatch[1]);
            }
          } else if (line.startsWith('-') && !line.startsWith('---')) {
            deletions++;
            const fnMatch = line.match(/\b(?:function|class|def|fn|func|interface|struct)\s+([a-zA-Z0-9_$]+)/);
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

      const typeMatch = errorText.match(/^([A-Za-z0-9_]+Error):\s*(.*)/m);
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
      }

      const frameRegex = /([a-zA-Z0-9_./-]+\.(?:js|mjs|cjs|jsx|ts|tsx|py|rs|go)):(\d+)(?::(\d+))?/g;
      const matchedFrames = [];
      let fm;
      while ((fm = frameRegex.exec(errorText)) !== null) {
        matchedFrames.push(`${fm[1]}:${fm[2]}`);
      }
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
      const limit = Number(args.limit) || 200;
      const dryRun = args.dry_run !== false;
      const worklist = [];

      if (oldName && newName) {
        const regex = new RegExp(`\\b${oldName.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`, 'g');
        for (const relPath of index.files) {
          const full = path.join(targetDir, relPath);
          let content = '';
          try {
            content = fs.readFileSync(full, 'utf8');
          } catch {
            continue;
          }
          const lines = content.split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (regex.test(lines[i])) {
              worklist.push({
                file: relPath,
                line: i + 1,
                original: lines[i],
                replacement: lines[i].replace(regex, newName),
                snippet: lines[i].trim(),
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
        dry_run: dryRun,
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
