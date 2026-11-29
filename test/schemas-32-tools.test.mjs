import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MCP_TOOLS,
  MCP_SERVER_INSTRUCTIONS,
  MEMORY_TYPES,
  CONTEXT_MODES,
  AGENT_WINGS,
} from '../src/schemas.mjs';

const EXPECTED_32_TOOLS = [
  // 15 existing base tools
  'encode_memory',
  'batch_encode',
  'recall_memories',
  'build_context',
  'forget_memory',
  'delete_by_context',
  'feedback',
  'consolidate',
  'health',
  'stats',
  'search_code',
  'explain_code',
  'list_agent_wings',
  'handoff_to_agent',
  'connect_account',

  // 16 deterministic code intelligence / causal tools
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

  // 1 Turn-1 cold-start bootstrapper tool
  'bootstrap_project',
];

const CODE_INTEL_16_TOOLS = [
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

describe('MCP Tools 32-Tool Schema & Glama TDQS Suite', () => {
  it('defines exactly 32 tools with unique names', () => {
    assert.equal(MCP_TOOLS.length, 32, 'MCP_TOOLS must contain exactly 32 tools');

    const names = MCP_TOOLS.map((t) => t.name);
    const uniqueNames = new Set(names);
    assert.equal(uniqueNames.size, 32, 'All 32 tool names must be unique');

    for (const expectedName of EXPECTED_32_TOOLS) {
      assert.ok(uniqueNames.has(expectedName), `Tool ${expectedName} must be present in MCP_TOOLS`);
    }
  });

  it('satisfies Glama TDQS annotations across all 32 tools', () => {
    for (const tool of MCP_TOOLS) {
      assert.ok(tool.annotations, `Tool ${tool.name} must have annotations`);
      assert.equal(
        typeof tool.annotations.readOnlyHint,
        'boolean',
        `Tool ${tool.name} annotations.readOnlyHint must be boolean`
      );
      assert.equal(
        typeof tool.annotations.destructiveHint,
        'boolean',
        `Tool ${tool.name} annotations.destructiveHint must be boolean`
      );
      assert.equal(
        typeof tool.annotations.idempotentHint,
        'boolean',
        `Tool ${tool.name} annotations.idempotentHint must be boolean`
      );
      assert.equal(
        typeof tool.annotations.openWorldHint,
        'boolean',
        `Tool ${tool.name} annotations.openWorldHint must be boolean`
      );
    }
  });

  it('verifies annotations on the 16 deterministic code-intelligence tools', () => {
    for (const toolName of CODE_INTEL_16_TOOLS) {
      const tool = MCP_TOOLS.find((t) => t.name === toolName);
      assert.ok(tool, `Tool ${toolName} must exist`);
      assert.deepEqual(
        tool.annotations,
        {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        `Tool ${toolName} must have read-only, non-destructive, idempotent annotations`
      );
    }
  });

  it('verifies bootstrap_project tool schema and annotations', () => {
    const bootstrapTool = MCP_TOOLS.find((t) => t.name === 'bootstrap_project');
    assert.ok(bootstrapTool, 'bootstrap_project must exist');
    assert.equal(bootstrapTool.title, 'Bootstrap Project Memory');
    assert.deepEqual(
      bootstrapTool.annotations,
      {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      'bootstrap_project annotations must match non-readOnly, non-destructive, non-idempotent'
    );
    assert.equal(bootstrapTool.outputSchema.type, 'object');
    assert.ok(
      Array.isArray(bootstrapTool.outputSchema.required) &&
        bootstrapTool.outputSchema.required.includes('bootstrapped') &&
        bootstrapTool.outputSchema.required.includes('namespace')
    );
    assert.ok(bootstrapTool.inputSchema.properties.project_dir);
    assert.ok(bootstrapTool.inputSchema.properties.namespace);
    assert.ok(bootstrapTool.inputSchema.properties.write_ide_rules);
  });

  it('enforces outputSchema.type === "object" and valid inputSchema across all 32 tools', () => {
    for (const tool of MCP_TOOLS) {
      assert.ok(tool.outputSchema, `Tool ${tool.name} must define outputSchema`);
      assert.equal(
        tool.outputSchema.type,
        'object',
        `Tool ${tool.name} outputSchema.type must be "object"`
      );
      assert.ok(tool.inputSchema, `Tool ${tool.name} must define inputSchema`);
      assert.equal(
        tool.inputSchema.type,
        'object',
        `Tool ${tool.name} inputSchema.type must be "object"`
      );
    }
  });

  it('enforces Glama TDQS /Use (when|at|to|after|before)/i disambiguation regex in all 32 descriptions', () => {
    const disambiguationRegex = /Use (when|at|to|after|before)/i;
    for (const tool of MCP_TOOLS) {
      assert.ok(
        disambiguationRegex.test(tool.description),
        `Tool ${tool.name} description must match /Use (when|at|to|after|before)/i, got: "${tool.description}"`
      );
    }
  });

  it('verifies optional project_dir and namespace inputs on all 16 code-intel tools', () => {
    for (const toolName of CODE_INTEL_16_TOOLS) {
      const tool = MCP_TOOLS.find((t) => t.name === toolName);
      assert.ok(tool, `Tool ${toolName} must exist`);
      assert.ok(
        tool.inputSchema.properties.project_dir,
        `Tool ${toolName} must have optional project_dir property`
      );
      assert.ok(
        tool.inputSchema.properties.namespace,
        `Tool ${toolName} must have optional namespace property`
      );
    }
  });

  it('verifies MCP_SERVER_INSTRUCTIONS references bootstrap_project and code-intelligence tools', () => {
    assert.ok(
      MCP_SERVER_INSTRUCTIONS.includes('Memoreal Cloud'),
      'MCP_SERVER_INSTRUCTIONS must preserve Memoreal Cloud reference'
    );
    assert.ok(
      MCP_SERVER_INSTRUCTIONS.includes('3-Click Interactive In-Chat Wizard'),
      'MCP_SERVER_INSTRUCTIONS must preserve 3-Click Interactive In-Chat Wizard reference'
    );
    assert.ok(
      MCP_SERVER_INSTRUCTIONS.includes('bootstrap_project'),
      'MCP_SERVER_INSTRUCTIONS must reference bootstrap_project'
    );
    assert.ok(
      MCP_SERVER_INSTRUCTIONS.includes('find_file') &&
        MCP_SERVER_INSTRUCTIONS.includes('find_references') &&
        MCP_SERVER_INSTRUCTIONS.includes('impact') &&
        MCP_SERVER_INSTRUCTIONS.includes('call_tree') &&
        MCP_SERVER_INSTRUCTIONS.includes('navigate') &&
        MCP_SERVER_INSTRUCTIONS.includes('get_hierarchy'),
      'MCP_SERVER_INSTRUCTIONS must reference deterministic code-intelligence tools'
    );
  });

  it('verifies CLAUDE.md, rules/memoreal.mdc, and MCP_SERVER_INSTRUCTIONS document automatic manifest namespace resolution and omit org prefix', () => {
    assert.ok(
      MCP_SERVER_INSTRUCTIONS.includes('namespace auto-resolves from the repository manifest/git root when omitted'),
      'MCP_SERVER_INSTRUCTIONS must document automatic manifest namespace resolution'
    );
    assert.ok(
      !MCP_SERVER_INSTRUCTIONS.includes('org:'),
      'MCP_SERVER_INSTRUCTIONS must not instruct org: prefix'
    );

    const claudeMd = readFileSync(new URL('../CLAUDE.md', import.meta.url), 'utf8');
    assert.ok(
      claudeMd.includes('automatically resolves the canonical project namespace from repository manifests'),
      'CLAUDE.md must document automatic manifest namespace resolution'
    );
    assert.ok(
      !claudeMd.includes('replacing `/` with `-`'),
      'CLAUDE.md must not instruct legacy slash replacement'
    );
    assert.ok(
      claudeMd.includes('Never prepend an `org:` prefix'),
      'CLAUDE.md must forbid org: prefix'
    );

    const rulesMdc = readFileSync(new URL('../rules/memoreal.mdc', import.meta.url), 'utf8');
    assert.ok(
      rulesMdc.includes('automatically resolves canonical project `namespace` from repository manifests'),
      'rules/memoreal.mdc must document automatic manifest namespace resolution'
    );
    assert.ok(
      !rulesMdc.includes('replacing `/` with `-`'),
      'rules/memoreal.mdc must not instruct legacy slash replacement'
    );
    assert.ok(
      rulesMdc.includes('without `org:` prefix'),
      'rules/memoreal.mdc must forbid org: prefix'
    );

    const memoriaMdc = readFileSync(new URL('../rules/memoria.mdc', import.meta.url), 'utf8');
    assert.ok(
      memoriaMdc.includes('automatically resolves the canonical project namespace from repository manifests'),
      'rules/memoria.mdc must document automatic manifest namespace resolution'
    );
    assert.ok(
      !memoriaMdc.includes('replacing `/` with `-`'),
      'rules/memoria.mdc must not instruct legacy slash replacement'
    );
    assert.ok(
      memoriaMdc.includes('omitting any `org:` prefix'),
      'rules/memoria.mdc must forbid org: prefix'
    );
  });
});
