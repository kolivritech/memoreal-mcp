import { createMemorealMcpService } from '../../src/server.mjs';
import { describe, test } from 'node:test';
import { strict as assert } from 'node:assert';

describe('memoreal auto-retry E2E', () => {
  test('health() returns status ok with memory_count > 0 through MCP callTool path', async () => {
    process.env.MEMOREAL_API_KEY = 'test-key';

    let fetchCallCount = 0;

    const fetchImpl = async (url, options) => {
      fetchCallCount++;
      assert.ok(String(url).includes('/v1/mcp'), 'forwardCloudRpc calls memoreal MCP endpoint');
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            jsonrpc: '2.0',
            id: 'mem_health_1',
            result: { status: 'ok', memory_count: 42 },
          }),
      };
    };

    const service = createMemorealMcpService({
      fetchImpl,
      apiKey: 'test-key',
    });

    try {
      const result = await service.callTool('health', { apiKey: 'test-key' });

      assert.strictEqual(fetchCallCount, 1, 'forwardCloudRpc invoked exactly once via callTool');
      assert.strictEqual(result.status, 'ok');
      assert.ok(
        Number.isInteger(result.memory_count) && result.memory_count > 0,
        'memory_count should be a positive integer'
      );
    } finally {
      service.close?.();
    }
  });
});
