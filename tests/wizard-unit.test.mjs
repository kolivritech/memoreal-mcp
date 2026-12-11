import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMemorealMcpService, isTransientError, sleepMs } from '../src/server.mjs';

describe('isTransientError', () => {
  it('returns true for retryable statuses 429 and 503', () => {
    assert.strictEqual(
      isTransientError(new Error('Memoreal Cloud API error (429): Too Many Requests')),
      true
    );
    assert.strictEqual(
      isTransientError(new Error('Memoreal Cloud API error (503): Service Unavailable')),
      true
    );
  });

  it('returns true for other retryable statuses (408, 500, 502, 504)', () => {
    for (const status of [408, 500, 502, 504]) {
      assert.strictEqual(
        isTransientError(new Error(`Memoreal Cloud API error (${status}): error`)),
        true,
        `status ${status} should be transient`
      );
    }
  });

  it('returns true for fetch/transport errors without an HTTP status', () => {
    assert.strictEqual(isTransientError(new TypeError('Failed to fetch')), true);
    assert.strictEqual(isTransientError(new Error('network timeout')), true);
  });

  it('returns false for non-retryable auth errors 401 and 403', () => {
    assert.strictEqual(
      isTransientError(new Error('Memoreal Cloud API error (401): Unauthorized')),
      false
    );
    assert.strictEqual(
      isTransientError(new Error('Memoreal Cloud API error (403): Forbidden')),
      false
    );
  });

  it('returns false when no error is provided', () => {
    assert.strictEqual(isTransientError(undefined), false);
    assert.strictEqual(isTransientError(null), false);
  });
});

describe('sleepMs', () => {
  it('resolves to undefined after the specified delay', async () => {
    const start = Date.now();
    const result = await sleepMs(25);
    assert.strictEqual(result, undefined);
    assert.ok(Date.now() - start >= 20, `expected sleepMs(25) to wait at least ~20ms`);
  });
});

describe('forwardCloudRpc', () => {
  function serviceWithFetch(fetchImpl) {
    return createMemorealMcpService({ fetchImpl, apiKey: 'test-key' });
  }

  function rpcResponse(status, ok, body) {
    return {
      ok,
      status,
      text: async () => JSON.stringify(body),
    };
  }

  it('succeeds on 200 with a single fetch call (no regression)', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      return rpcResponse(200, true, { result: { ok: true } });
    };
    const service = serviceWithFetch(fetchImpl);
    const res = await service.callTool('health', {});
    assert.deepStrictEqual(res, { ok: true });
    assert.strictEqual(calls, 1);
  });

  it('retries on 429 and succeeds on the second call', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      if (calls === 1) {
        return rpcResponse(429, false, { error: { message: 'Too Many Requests' } });
      }
      return rpcResponse(200, true, { result: { recovered: true } });
    };
    const service = serviceWithFetch(fetchImpl);
    const res = await service.callTool('health', {});
    assert.deepStrictEqual(res, { recovered: true });
    assert.strictEqual(calls, 2);
  });

  it('retries on 503 and succeeds on the second call', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      if (calls === 1) {
        return rpcResponse(503, false, { error: { message: 'Service Unavailable' } });
      }
      return rpcResponse(200, true, { result: { recovered: true } });
    };
    const service = serviceWithFetch(fetchImpl);
    const res = await service.callTool('health', {});
    assert.deepStrictEqual(res, { recovered: true });
    assert.strictEqual(calls, 2);
  });

  it('fails fast on 401 with a single fetch call', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      return rpcResponse(401, false, { error: { message: 'Unauthorized' } });
    };
    const service = serviceWithFetch(fetchImpl);
    await assert.rejects(
      service.callTool('health', {}),
      /Memoreal Cloud API error \(401\)/
    );
    assert.strictEqual(calls, 1);
  });
});
