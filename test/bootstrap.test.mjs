import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import {
  deriveProjectNamespace,
  hasProjectMarkers,
  scanProjectCodeIndex,
  bootstrapProjectContext,
  CODE_INTEL_TOOLS,
  runLocalCodeIntelFallback,
  PROJECT_MARKERS,
} from '../src/bootstrap.mjs';

describe('bootstrap module', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'memoreal-bootstrap-test-'));
  });

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  describe('deriveProjectNamespace', () => {
    it('strips /.worktrees/*, /.claude/worktrees/*, and /.opencode/worktrees/* paths', () => {
      const p1 = '/Users/alice/projects/myapp/.worktrees/feat-login';
      const ns1 = deriveProjectNamespace(p1);
      assert.equal(ns1, '-Users-alice-projects-myapp');

      const p2 = '/Users/alice/projects/myapp/.claude/worktrees/feat-login/nested';
      const ns2 = deriveProjectNamespace(p2);
      assert.equal(ns2, '-Users-alice-projects-myapp');

      const p3 = '/Users/alice/projects/myapp/.opencode/worktrees/feat-login';
      const ns3 = deriveProjectNamespace(p3);
      assert.equal(ns3, '-Users-alice-projects-myapp');
    });

    it('strips org: prefix from explicit namespace', () => {
      assert.equal(deriveProjectNamespace(tmpDir, 'org:my-team/my-service'), 'my-team-my-service');
      assert.equal(deriveProjectNamespace(tmpDir, 'org::my-project'), 'my-project');
      assert.equal(deriveProjectNamespace(tmpDir, 'org:simple'), 'simple');
      assert.equal(deriveProjectNamespace(tmpDir, 'custom-namespace'), 'custom-namespace');
    });

    it('strips worktrees from explicit namespace if present', () => {
      assert.equal(
        deriveProjectNamespace(tmpDir, 'org:/Users/bob/repo/.worktrees/fix-1'),
        '-Users-bob-repo'
      );
    });

    it('falls back to current or provided directory replacing / with -', () => {
      const customPath = '/path/to/special/repo';
      const ns = deriveProjectNamespace(customPath);
      assert.equal(ns, '-path-to-special-repo');
    });
  });

  describe('hasProjectMarkers', () => {
    it('returns true when any project marker is present', () => {
      for (const marker of PROJECT_MARKERS) {
        const markerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marker-test-'));
        try {
          assert.equal(hasProjectMarkers(markerDir), false);
          fs.writeFileSync(path.join(markerDir, marker), 'content');
          assert.equal(hasProjectMarkers(markerDir), true);
        } finally {
          fs.rmSync(markerDir, { recursive: true, force: true });
        }
      }
    });

    it('returns false for directories without markers or invalid input', () => {
      assert.equal(hasProjectMarkers(tmpDir), false);
      assert.equal(hasProjectMarkers(null), false);
      assert.equal(hasProjectMarkers(''), false);
      assert.equal(hasProjectMarkers(undefined), false);
    });
  });

  describe('scanProjectCodeIndex', () => {
    it('scans source files and extracts functions, classes, interfaces, traits, line spans and callees', () => {
      const srcDir = path.join(tmpDir, 'src');
      fs.mkdirSync(srcDir, { recursive: true });

      fs.writeFileSync(
        path.join(srcDir, 'service.ts'),
        `export interface WorkerService {
  execute(): void;
}

export class TaskProcessor implements WorkerService {
  processTask() {
    validateInput();
    saveRecord();
    return true;
  }
}

export function runMain() {
  const p = new TaskProcessor();
  p.processTask();
}
`
      );

      fs.writeFileSync(
        path.join(srcDir, 'utils.py'),
        `def helper_one():
    call_external()
    return 42

class BaseHandler:
    pass

class DataHandler(BaseHandler):
    def handle(self):
        helper_one()
`
      );

      fs.writeFileSync(
        path.join(srcDir, 'core.rs'),
        `pub trait Storage {
    fn save(&self);
}

pub struct MemoryStorage;

impl Storage for MemoryStorage {
    fn save(&self) {
        log_save();
    }
}
`
      );

      // Directories that must be skipped
      const nodeModules = path.join(tmpDir, 'node_modules');
      fs.mkdirSync(nodeModules, { recursive: true });
      fs.writeFileSync(path.join(nodeModules, 'pkg.js'), 'export function skipped() {}');

      const distDir = path.join(tmpDir, 'dist');
      fs.mkdirSync(distDir, { recursive: true });
      fs.writeFileSync(path.join(distDir, 'bundle.js'), 'export function skippedBundle() {}');

      const index = scanProjectCodeIndex(tmpDir, { maxFiles: 40 });

      assert.ok(index.files.includes('src/service.ts'));
      assert.ok(index.files.includes('src/utils.py'));
      assert.ok(index.files.includes('src/core.rs'));
      assert.ok(!index.files.some(f => f.includes('node_modules')));
      assert.ok(!index.files.some(f => f.includes('dist')));

      const symNames = index.symbols.map(s => s.name);
      assert.ok(symNames.includes('WorkerService'));
      assert.ok(symNames.includes('TaskProcessor'));
      assert.ok(symNames.includes('runMain'));
      assert.ok(symNames.includes('helper_one'));
      assert.ok(symNames.includes('DataHandler'));
      assert.ok(symNames.includes('Storage'));
      assert.ok(symNames.includes('MemoryStorage'));

      const taskProc = index.symbols.find(s => s.name === 'TaskProcessor');
      assert.ok(taskProc);
      assert.equal(taskProc.kind, 'class');
      assert.ok(taskProc.implements.includes('WorkerService'));
      assert.ok(taskProc.callees.includes('validateInput'));
      assert.ok(taskProc.callees.includes('saveRecord'));
      assert.ok(taskProc.startLine > 0);
      assert.ok(taskProc.endLine >= taskProc.startLine);

      const dataHandler = index.symbols.find(s => s.name === 'DataHandler');
      assert.ok(dataHandler);
      assert.equal(dataHandler.extends, 'BaseHandler');
    });

    it('enforces maxFiles ceiling across large repositories', () => {
      const srcDir = path.join(tmpDir, 'src');
      fs.mkdirSync(srcDir, { recursive: true });

      for (let i = 0; i < 50; i++) {
        fs.writeFileSync(path.join(srcDir, `module_${String(i).padStart(2, '0')}.js`), `export function fn${i}() {}\n`);
      }

      const index = scanProjectCodeIndex(tmpDir, { maxFiles: 40 });
      assert.equal(index.files.length, 40);
    });
  });

  describe('bootstrapProjectContext', () => {
    it('imports markdown docs via /v1/memories/import, batches <= 150 symbols via /v1/memories/batch, and writes rules with .bak', async () => {
      // Create docs
      fs.writeFileSync(path.join(tmpDir, 'CLAUDE.md'), '# Claude Config');
      fs.writeFileSync(path.join(tmpDir, 'AGENTS.md'), '# Agents Instructions');
      fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Project Overview');

      // Create .cursor directory with existing rule
      const cursorDir = path.join(tmpDir, '.cursor');
      const rulesDir = path.join(cursorDir, 'rules');
      fs.mkdirSync(rulesDir, { recursive: true });
      const ruleFile = path.join(rulesDir, 'memoreal.mdc');
      fs.writeFileSync(ruleFile, '# Old Rule Content');

      // Create >45 source files to exceed 40 files and generate >160 symbols to test <= 150 item cap
      const srcDir = path.join(tmpDir, 'src');
      fs.mkdirSync(srcDir, { recursive: true });

      for (let i = 0; i < 45; i++) {
        let fileContent = '';
        for (let s = 0; s < 5; s++) {
          fileContent += `export function file_${i}_symbol_${s}() { doCall(); }\n`;
        }
        fs.writeFileSync(path.join(srcDir, `file_${String(i).padStart(2, '0')}.js`), fileContent);
      }

      const requests = [];
      const mockFetch = async (url, options) => {
        requests.push({ url, options, body: JSON.parse(options.body) });
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true }),
        };
      };

      const result = await bootstrapProjectContext({
        projectDir: tmpDir,
        apiUrl: 'https://memoria.kolivri.com',
        apiKey: 'mem_dev_testkey123',
        namespace: 'org:test-workspace',
        fetchImpl: mockFetch,
        writeIdeRules: true,
      });

      assert.equal(result.success, true);
      assert.equal(result.namespace, 'test-workspace');
      assert.equal(result.filesScanned, 40); // maxFiles cap of 40 files
      assert.equal(result.symbolsIndexed, 150); // <= 150 items cap
      assert.equal(result.ideRulesWritten, true);

      // Verify docs import requests
      const importReqs = requests.filter(r => r.url.endsWith('/v1/memories/import'));
      assert.equal(importReqs.length, 3);
      for (const req of importReqs) {
        assert.equal(req.body.namespace, 'test-workspace');
        assert.equal(req.body.type, 'semantic');
        assert.ok(req.body.content.length > 0);
        assert.equal(req.options.headers.Authorization, 'Bearer mem_dev_testkey123');
      }

      // Verify batch request
      const batchReqs = requests.filter(r => r.url.endsWith('/v1/memories/batch'));
      assert.equal(batchReqs.length, 1);
      assert.equal(batchReqs[0].body.namespace, 'test-workspace');
      assert.ok(Array.isArray(batchReqs[0].body.memories));
      assert.equal(batchReqs[0].body.memories.length, 150);
      assert.equal(batchReqs[0].options.headers.Authorization, 'Bearer mem_dev_testkey123');

      // Verify .bak file created
      const bakFile = ruleFile + '.bak';
      assert.ok(fs.existsSync(bakFile));
      assert.equal(fs.readFileSync(bakFile, 'utf8'), '# Old Rule Content');

      // Verify updated rule content
      const updatedRule = fs.readFileSync(ruleFile, 'utf8');
      assert.ok(updatedRule.includes('memoreal-workflow'));
    });

    it('does not write rules when .cursor does not exist or writeIdeRules is false', async () => {
      const mockFetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });

      const res = await bootstrapProjectContext({
        projectDir: tmpDir,
        apiUrl: 'https://memoria.kolivri.com',
        apiKey: 'mem_dev_testkey123',
        fetchImpl: mockFetch,
        writeIdeRules: true, // .cursor does not exist in tmpDir
      });

      assert.equal(res.ideRulesWritten, false);
      assert.ok(!fs.existsSync(path.join(tmpDir, '.cursor')));
    });

    it('HTTP 500 on /v1/memories/import does NOT add the failed doc to docsImported and tracks batch failure', async () => {
      fs.writeFileSync(path.join(tmpDir, 'CLAUDE.md'), '# Claude Content');
      fs.writeFileSync(path.join(tmpDir, 'AGENTS.md'), '# Failing Agents Content');
      fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Readme Content');

      const mockFetch = async (url, options) => {
        if (url.endsWith('/v1/memories/import')) {
          const body = JSON.parse(options.body);
          if (body.content.includes('Failing Agents Content')) {
            return {
              ok: false,
              status: 500,
              json: async () => ({ error: 'Internal Server Error' }),
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ success: true }),
          };
        }
        if (url.endsWith('/v1/memories/batch')) {
          return {
            ok: false,
            status: 503,
            json: async () => ({ error: 'Service Unavailable' }),
          };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      };

      const result = await bootstrapProjectContext({
        projectDir: tmpDir,
        apiUrl: 'https://memoria.kolivri.com',
        apiKey: 'mem_dev_testkey123',
        fetchImpl: mockFetch,
        writeIdeRules: false,
      });

      assert.equal(result.success, true);
      assert.equal(result.ok, true);
      assert.ok(result.docsImported.includes('CLAUDE.md'));
      assert.ok(result.docsImported.includes('README.md'));
      assert.ok(!result.docsImported.includes('AGENTS.md'), 'Failing doc must NOT be added to docsImported');
      assert.equal(result.docs_imported, 2);
      assert.equal(result.importedCount, 2);
      assert.equal(result.symbolsIndexed, 0, 'symbolsIndexed must be 0 when batch request fails');
      assert.ok(result.symbols_extracted >= 0);
    });

    it('writeIdeRules copies bundled rules/memoreal.mdc containing 32 Memoreal MCP tools and creates .bak', async () => {
      const cursorDir = path.join(tmpDir, '.cursor');
      const rulesDir = path.join(cursorDir, 'rules');
      fs.mkdirSync(rulesDir, { recursive: true });
      const ruleFile = path.join(rulesDir, 'memoreal.mdc');
      fs.writeFileSync(ruleFile, '# Prior User Rules\n');

      const mockFetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });

      const res = await bootstrapProjectContext({
        projectDir: tmpDir,
        apiUrl: 'https://memoria.kolivri.com',
        apiKey: 'mem_dev_testkey123',
        fetchImpl: mockFetch,
        writeIdeRules: true,
      });

      assert.equal(res.ideRulesWritten, true);
      assert.ok(fs.existsSync(ruleFile));
      assert.ok(fs.existsSync(ruleFile + '.bak'));
      assert.equal(fs.readFileSync(ruleFile + '.bak', 'utf8'), '# Prior User Rules\n');

      const writtenContent = fs.readFileSync(ruleFile, 'utf8');
      assert.ok(
        writtenContent.includes('32 Memoreal MCP tools') || writtenContent.includes('memoreal-workflow'),
        'Written rule must contain 32 tools or memoreal-workflow'
      );
    });
  });

  describe('runLocalCodeIntelFallback (all 16 tools)', () => {
    beforeEach(() => {
      const srcDir = path.join(tmpDir, 'src');
      fs.mkdirSync(srcDir, { recursive: true });

      fs.writeFileSync(
        path.join(srcDir, 'engine.js'),
        `export class Engine {
  start() {
    initSubsystems();
    return true;
  }
}

export function initSubsystems() {
  calibrateSensors();
}

export function calibrateSensors() {
  return 100;
}
`
      );

      fs.writeFileSync(
        path.join(srcDir, 'interfaces.ts'),
        `export interface Plugin {
  install(): void;
}

export class CorePlugin implements Plugin {
  install() {
    setupCore();
  }
}

export class ExtraPlugin implements Plugin {
  install() {
    setupExtra();
  }
}
`
      );

      fs.writeFileSync(
        path.join(srcDir, 'unused.js'),
        `export function orphanFunction() {
  return 'never called';
}
`
      );
    });

    it('exports all 16 CODE_INTEL_TOOLS', () => {
      assert.equal(CODE_INTEL_TOOLS.length, 16);
      const expected = [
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
      for (const tool of expected) {
        assert.ok(CODE_INTEL_TOOLS.includes(tool));
      }
    });

    it('1. find_file locates files by pattern and name', () => {
      const res = runLocalCodeIntelFallback('find_file', { pattern: 'engine' }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.ok(res.matches.includes('src/engine.js'));
      assert.ok(res.total_matches >= 1);
    });

    it('2. find_references finds usages of symbols across files', () => {
      const res = runLocalCodeIntelFallback('find_references', { target: 'initSubsystems' }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.ok(res.references.length >= 2);
      assert.ok(res.references.some(r => r.file === 'src/engine.js'));
    });

    it('3. impact evaluates caller blast radius and risk', () => {
      const res = runLocalCodeIntelFallback('impact', { target: 'initSubsystems' }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.ok(res.direct_callers.some(c => c.name === 'Engine'));
      assert.ok(res.affected_files.includes('src/engine.js'));
      assert.ok(typeof res.impact_score === 'number');
      assert.ok(['low', 'medium', 'high'].includes(res.risk_level));
    });

    it('4. call_tree constructs in and out call trees', () => {
      const resOut = runLocalCodeIntelFallback('call_tree', { target: 'Engine', direction: 'out' }, tmpDir);
      assert.ok(Array.isArray(resOut.results));
      assert.equal(resOut.direction, 'out');
      assert.equal(resOut.tree.name, 'Engine');
      assert.ok(resOut.tree.children.some(c => c.name === 'initSubsystems'));

      const resIn = runLocalCodeIntelFallback('call_tree', { target: 'calibrateSensors', direction: 'in' }, tmpDir);
      assert.ok(Array.isArray(resIn.results));
      assert.equal(resIn.direction, 'in');
      assert.ok(resIn.tree.children.some(c => c.name === 'initSubsystems'));
    });

    it('5. navigate returns definitions and references', () => {
      const resDef = runLocalCodeIntelFallback('navigate', { target: 'Engine', destination: 'definition' }, tmpDir);
      assert.ok(Array.isArray(resDef.results));
      assert.ok(resDef.locations.some(l => l.file === 'src/engine.js' && l.kind === 'class'));

      const resRef = runLocalCodeIntelFallback('navigate', { target: 'Engine', destination: 'references' }, tmpDir);
      assert.ok(Array.isArray(resRef.results));
      assert.ok(resRef.locations.length >= 1);
    });

    it('6. get_hierarchy returns supertypes and implementor subtypes', () => {
      const res = runLocalCodeIntelFallback('get_hierarchy', { target: 'Plugin' }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.ok(res.subtypes.some(s => s.name === 'CorePlugin'));
      assert.ok(res.subtypes.some(s => s.name === 'ExtraPlugin'));
    });

    it('7. implementors returns all classes implementing a trait or interface', () => {
      const res = runLocalCodeIntelFallback('implementors', { target: 'Plugin' }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.equal(res.count, 2);
      const names = res.implementors.map(i => i.name);
      assert.ok(names.includes('CorePlugin'));
      assert.ok(names.includes('ExtraPlugin'));
    });

    it('8. dead_code identifies unused symbols', () => {
      const res = runLocalCodeIntelFallback('dead_code', {}, tmpDir);
      assert.ok(Array.isArray(res.results));
      const unusedNames = res.unused_symbols.map(s => s.name);
      assert.ok(unusedNames.includes('orphanFunction'));
    });

    it('9. test_gaps identifies source files lacking test files', () => {
      const res = runLocalCodeIntelFallback('test_gaps', {}, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.ok(res.uncovered_files.includes('src/engine.js'));
      assert.ok(res.missing_tests.some(t => t.includes('engine.test.mjs')));
    });

    it('10. diff_risk calculates additions, deletions, risk score and breaking change flags', () => {
      const mockDiff = `diff --git a/src/engine.js b/src/engine.js
--- a/src/engine.js
+++ b/src/engine.js
@@ -1,5 +1,6 @@
-export class Engine {
+export class SuperEngine {
+  run() {}
+  stop() {}
`;
      const res = runLocalCodeIntelFallback('diff_risk', { diff: mockDiff }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.ok(res.additions > 0);
      assert.ok(res.deletions > 0);
      assert.ok(res.breaking_change_risk === true);
      assert.ok(['low', 'medium', 'high'].includes(res.risk_level));
    });

    it('11. downstream_effects maps affected modules and callers', () => {
      const res = runLocalCodeIntelFallback('downstream_effects', { target: 'initSubsystems' }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.ok(res.downstream_symbols.some(s => s.name === 'Engine'));
      assert.ok(res.affected_modules.includes('src/engine.js'));
    });

    it('12. root_cause identifies frame causes from error messages', () => {
      const stack = `TypeError: Cannot read properties of undefined
    at Engine.start (src/engine.js:4:12)
    at runMain (src/engine.js:14:5)`;
      const res = runLocalCodeIntelFallback('root_cause', { error: stack }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.ok(res.potential_causes.length >= 2);
      assert.equal(res.potential_causes[0].file, 'src/engine.js');
      assert.equal(res.potential_causes[0].line, 4);
    });

    it('13. trace_provenance traces declaration origins', () => {
      const res = runLocalCodeIntelFallback('trace_provenance', { target: 'Engine' }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.equal(res.origin_file, 'src/engine.js');
      assert.ok(res.definition_line > 0);
      assert.equal(res.provenance.symbol, 'Engine');
    });

    it('14. explain_diff summarizes files changed, additions and deletions', () => {
      const mockDiff = `diff --git a/src/engine.js b/src/engine.js
+add line 1
+add line 2
-del line 1
`;
      const res = runLocalCodeIntelFallback('explain_diff', { diff: mockDiff }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.equal(res.files_changed[0], 'src/engine.js');
      assert.equal(res.additions, 2);
      assert.equal(res.deletions, 1);
      assert.ok(res.summary.includes('1 files changed'));
    });

    it('15. explain_error extracts error type, explanation and recommended fix', () => {
      const errorStr = 'TypeError: Cannot read properties of undefined (reading "start")\n    at runMain (src/main.js:5:10)';
      const res = runLocalCodeIntelFallback('explain_error', { error: errorStr }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.equal(res.error_type, 'TypeError');
      assert.ok(res.explanation.includes('null/undefined'));
      assert.ok(res.recommended_fix.includes('?.'));
    });

    it('16. rename prepares a dry-run refactoring worklist without file mutation', () => {
      const res = runLocalCodeIntelFallback('rename', { old_name: 'initSubsystems', new_name: 'bootSubsystems', dry_run: true }, tmpDir);
      assert.ok(Array.isArray(res.results));
      assert.equal(res.old_name, 'initSubsystems');
      assert.equal(res.new_name, 'bootSubsystems');
      assert.equal(res.dry_run, true);
      assert.ok(res.worklist.length >= 2);
      assert.ok(res.worklist.some(w => w.replacement.includes('bootSubsystems')));

      // Ensure file wasn't modified because dry_run: true
      const content = fs.readFileSync(path.join(tmpDir, 'src', 'engine.js'), 'utf8');
      assert.ok(content.includes('initSubsystems'));
      assert.ok(!content.includes('bootSubsystems'));
    });

    it('canonical schema inputs return required outputSchema keys across all 16 tools', () => {
      // 1. find_file: query -> outputSchema.required: ['files']
      const f1 = runLocalCodeIntelFallback('find_file', { query: 'engine' }, tmpDir);
      assert.ok(Array.isArray(f1.files), 'find_file must return files array');
      assert.ok(f1.files.includes('src/engine.js'));

      // 2. find_references: symbol -> outputSchema.required: ['references']
      const f2 = runLocalCodeIntelFallback('find_references', { symbol: 'initSubsystems' }, tmpDir);
      assert.ok(Array.isArray(f2.references), 'find_references must return references array');
      assert.ok(f2.references[0].snippet !== undefined, 'references must have snippet');

      // 3. impact: symbol -> outputSchema.required: ['affected']
      const f3 = runLocalCodeIntelFallback('impact', { symbol: 'initSubsystems' }, tmpDir);
      assert.ok(Array.isArray(f3.affected), 'impact must return affected array');

      // 4. call_tree: symbol -> outputSchema.required: ['tree']
      const f4 = runLocalCodeIntelFallback('call_tree', { symbol: 'Engine' }, tmpDir);
      assert.ok(typeof f4.tree === 'object' && f4.tree !== null, 'call_tree must return tree object');

      // 5. navigate: cursorless (empty or move) -> outputSchema.required: ['node']
      const f5 = runLocalCodeIntelFallback('navigate', {}, tmpDir);
      assert.ok(typeof f5.node === 'object' && f5.node !== null, 'navigate must return node object');
      assert.ok(Array.isArray(f5.children), 'navigate must return children array');

      // 6. get_hierarchy: node -> outputSchema.required: ['ancestors', 'descendants']
      const f6 = runLocalCodeIntelFallback('get_hierarchy', { node: 'Plugin' }, tmpDir);
      assert.ok(Array.isArray(f6.ancestors), 'get_hierarchy must return ancestors array');
      assert.ok(Array.isArray(f6.descendants), 'get_hierarchy must return descendants array');
      assert.ok(typeof f6.descendants_total === 'number');

      // 7. implementors: symbol -> outputSchema.required: ['implementors']
      const f7 = runLocalCodeIntelFallback('implementors', { symbol: 'Plugin' }, tmpDir);
      assert.ok(Array.isArray(f7.implementors), 'implementors must return implementors array');
      assert.equal(f7.implementors.length, 2);

      // 8. dead_code: -> outputSchema.required: ['candidates']
      const f8 = runLocalCodeIntelFallback('dead_code', {}, tmpDir);
      assert.ok(Array.isArray(f8.candidates), 'dead_code must return candidates array');
      assert.ok(typeof f8.caveat === 'string', 'dead_code must return caveat string');

      // 9. test_gaps: -> outputSchema.required: ['gaps']
      const f9 = runLocalCodeIntelFallback('test_gaps', {}, tmpDir);
      assert.ok(Array.isArray(f9.gaps), 'test_gaps must return gaps array');
      assert.ok(typeof f9.total_gaps === 'number');

      // 10. diff_risk: changed array -> outputSchema.required: ['risks']
      const f10 = runLocalCodeIntelFallback('diff_risk', { changed: ['initSubsystems', 'src/engine.js'] }, tmpDir);
      assert.ok(Array.isArray(f10.risks), 'diff_risk must return risks array');
      assert.ok(typeof f10.summary === 'string', 'diff_risk must return summary string');

      // 11. downstream_effects: id -> outputSchema.required: ['effects']
      const f11 = runLocalCodeIntelFallback('downstream_effects', { id: 'initSubsystems' }, tmpDir);
      assert.ok(Array.isArray(f11.effects), 'downstream_effects must return effects array');
      assert.ok(typeof f11.depth_reached === 'number');

      // 12. root_cause: id -> outputSchema.required: ['causes']
      const f12 = runLocalCodeIntelFallback('root_cause', { id: 'TypeError: crash at Engine.start (src/engine.js:4:12)' }, tmpDir);
      assert.ok(Array.isArray(f12.causes), 'root_cause must return causes array');

      // 13. trace_provenance: id -> outputSchema.required: ['chain']
      const f13 = runLocalCodeIntelFallback('trace_provenance', { id: 'Engine' }, tmpDir);
      assert.ok(Array.isArray(f13.chain), 'trace_provenance must return chain array');
      assert.ok(typeof f13.trust_score === 'number');

      // 14. explain_diff: diff -> outputSchema.required: ['explanation']
      const f14 = runLocalCodeIntelFallback('explain_diff', { diff: 'diff --git a/src/engine.js b/src/engine.js\n+export function addedFn() {}' }, tmpDir);
      assert.ok(typeof f14.explanation === 'string', 'explain_diff must return explanation string');
      assert.ok(Array.isArray(f14.impacted_symbols), 'explain_diff must return impacted_symbols array');

      // 15. explain_error: error -> outputSchema.required: ['explanation']
      const f15 = runLocalCodeIntelFallback('explain_error', { error: 'TypeError: fail at run (src/engine.js:5:10)' }, tmpDir);
      assert.ok(typeof f15.explanation === 'string', 'explain_error must return explanation string');
      assert.ok(typeof f15.suggested_fix === 'string', 'explain_error must return suggested_fix string');

      // 16. rename: symbol & new_name -> outputSchema.required: ['worklist']
      const f16 = runLocalCodeIntelFallback('rename', { symbol: 'initSubsystems', new_name: 'bootSubsystems' }, tmpDir);
      assert.ok(Array.isArray(f16.worklist), 'rename must return worklist array');
      assert.equal(f16.symbol, 'initSubsystems');
      assert.equal(f16.new_name, 'bootSubsystems');
    });

    it('throws error for unsupported tool name', () => {
      assert.throws(() => {
        runLocalCodeIntelFallback('unsupported_tool', {}, tmpDir);
      }, /Unsupported code intelligence tool/);
    });
  });
});
