import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVELOPMENT_DEFAULT, MINIMUM_BUDGET, PROBE_PATH, checkDeployment, rateLimitProblems } from '../scripts/check-deployment.mjs';
import { assertLocalOrigin, loadProblems, percentile, summarize } from '../scripts/load-test-api.mjs';

test('deployment check rejects the development default, a low budget and a missing header', () => {
  assert.equal(DEVELOPMENT_DEFAULT, 60);
  assert.equal(MINIMUM_BUDGET, 600);
  assert.match(rateLimitProblems('60')[0]!, /development default/);
  assert.match(rateLimitProblems('599')[0]!, /below the documented minimum of 600/);
  assert.match(rateLimitProblems(null)[0]!, /missing/);
  assert.match(rateLimitProblems('6e2')[0]!, /not a positive integer/);
  assert.deepEqual(rateLimitProblems('600'), []);
  assert.deepEqual(rateLimitProblems('1200'), []);
  assert.deepEqual(rateLimitProblems('120', 100), []);
});

test('deployment check reads the header from one request to the probe path', async () => {
  const requested: string[] = [];
  const respond = (status: number, limit: string | null) => async (url: URL) => {
    requested.push(url.href);
    return new Response('{}', { status, headers: limit === null ? {} : { 'x-ratelimit-limit': limit } });
  };
  const passed = await checkDeployment('https://example.test/fr', { fetch: respond(200, '600') });
  assert.deepEqual(passed, { url: `https://example.test${PROBE_PATH}`, header: '600', problems: [] });
  const stale = await checkDeployment('https://example.test', { fetch: respond(200, '60') });
  assert.match(stale.problems.join(), /development default/);
  const down = await checkDeployment('https://example.test', { fetch: respond(503, null) });
  assert.deepEqual(down.problems.map(problem => problem.split(' ')[0]), ['/v1/communes', 'X-RateLimit-Limit']);
  assert.equal(requested.length, 3);
});

test('load test summary fails on any 429, failed request or slow p95', () => {
  assert.equal(percentile([], 95), null);
  assert.equal(percentile([5, 1, 3, 2, 4], 95), 5);
  assert.equal(percentile(Array.from({ length: 100 }, (_, index) => index + 1), 95), 95);
  const healthy = summarize(Array.from({ length: 20 }, () => ({ status: 200, ms: 12 })));
  assert.deepEqual(healthy, { total: 20, statuses: { 200: 20 }, rateLimited: 0, errors: 0, p95: 12 });
  assert.deepEqual(loadProblems(healthy), []);
  const throttled = summarize([{ status: 200, ms: 10 }, { status: 429, ms: 2 }, { status: null, ms: 1 }]);
  assert.deepEqual(loadProblems(throttled), ['1 responses were 429', '1 requests failed']);
  assert.match(loadProblems(summarize([{ status: 200, ms: 300 }]))[0]!, /p95 latency 300 ms/);
  assert.match(loadProblems(summarize([{ status: 404, ms: 1 }]))[0]!, /unexpected statuses: 404×1/);
});

test('load test refuses any origin other than loopback', () => {
  for (const origin of ['http://127.0.0.1:3000', 'http://localhost:3000', 'http://[::1]:3000']) assertLocalOrigin(origin);
  for (const origin of ['https://two42places.onrender.com', 'http://10.0.0.5:3000', 'http://127.0.0.1.example.com']) {
    assert.throws(() => assertLocalOrigin(origin), /only loopback origins/);
  }
});
