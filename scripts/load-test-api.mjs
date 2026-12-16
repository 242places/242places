import { spawn } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Local load test for the API rate-limit budget. It starts the built site on loopback, so it never
 * touches the shared production service. Run `npm run build:site` first.
 */
export const PATHS = ['/v1/communes', '/v1/departments', '/v1/districts', '/v1/search?q=bacongo', '/v1/coverage'];
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Nearest-rank percentile of a list of numbers. */
export function percentile(values, rank) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((rank / 100) * sorted.length) - 1)];
}

/** Summarize `{status, ms}` results: `status` is null for a network error. */
export function summarize(results) {
  const statuses = {};
  for (const { status } of results) statuses[status ?? 'error'] = (statuses[status ?? 'error'] ?? 0) + 1;
  const ms = results.filter(result => result.status !== null).map(result => result.ms);
  return {
    total: results.length, statuses,
    rateLimited: statuses[429] ?? 0, errors: statuses.error ?? 0,
    p95: percentile(ms, 95),
  };
}

/** Problems that fail the test; an empty list means the budget holds. */
export function loadProblems(summary, { maxP95 = 300 } = {}) {
  const problems = [];
  if (summary.rateLimited) problems.push(`${summary.rateLimited} responses were 429`);
  if (summary.errors) problems.push(`${summary.errors} requests failed`);
  const unexpected = Object.entries(summary.statuses).filter(([status]) => !['200', '429', 'error'].includes(status));
  if (unexpected.length) problems.push(`unexpected statuses: ${unexpected.map(([status, count]) => `${status}×${count}`).join(', ')}`);
  if (summary.p95 === null || summary.p95 >= maxP95) problems.push(`p95 latency ${summary.p95} ms is not below ${maxP95} ms`);
  return problems;
}

/** Refuse anything other than a loopback origin, so the test cannot run against production. */
export function assertLocalOrigin(origin) {
  const { hostname } = new URL(origin);
  if (!LOCAL_HOSTS.has(hostname)) throw new Error(`Refusing to load-test ${origin}: only loopback origins are allowed`);
}

function readInteger(env, name, fallback) {
  if (env[name] === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(env[name])) throw new Error(`${name} must be a positive integer`);
  return Number(env[name]);
}

async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

function portOpen(port) {
  return new Promise(resolve => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

/** Wait for a TCP port to accept connections. HTTP probes would consume the budget under test. */
async function waitForPort(port, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await portOpen(port)) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`Port ${port} did not open within ${timeoutMs} ms`);
}

/** Send `rate` requests per second for `seconds`, without waiting for earlier responses. */
export async function runLoad(origin, { rate, seconds, paths = PATHS }) {
  assertLocalOrigin(origin);
  const total = rate * seconds, interval = 1000 / rate, started = performance.now(), pending = [];
  for (let index = 0; index < total; index++) {
    const delay = started + index * interval - performance.now();
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    const begin = performance.now();
    pending.push(fetch(new URL(paths[index % paths.length], origin))
      .then(async response => { await response.arrayBuffer(); return { status: response.status, ms: performance.now() - begin }; })
      .catch(() => ({ status: null, ms: performance.now() - begin })));
  }
  return Promise.all(pending);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const limit = readInteger(process.env, 'API_RATE_LIMIT_MAX', 600);
  const rate = readInteger(process.env, 'LOAD_TEST_RATE', 10);
  const seconds = readInteger(process.env, 'LOAD_TEST_SECONDS', 60);
  const maxP95 = readInteger(process.env, 'LOAD_TEST_MAX_P95_MS', 300);
  // The gateway's rewrite origin is fixed at build time, so the API keeps its configured port.
  const port = await freePort(), apiPort = Number(process.env.API_INTERNAL_PORT ?? 3001);
  if (await portOpen(apiPort)) {
    console.error(`Port ${apiPort} is already in use; stop the other server first`);
    process.exit(1);
  }
  const origin = `http://127.0.0.1:${port}`;
  const root = fileURLToPath(new URL('../', import.meta.url));
  const child = spawn(process.execPath, ['scripts/serve-site.mjs'], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, PORT: String(port), API_RATE_LIMIT_MAX: String(limit) },
  });
  const exited = new Promise(resolve => child.once('exit', resolve));
  let code = 1;
  try {
    await Promise.all([waitForPort(port), waitForPort(apiPort)]);
    console.log(`Load test: ${rate} req/s for ${seconds} s (${rate * seconds} requests) against ${origin}, API_RATE_LIMIT_MAX=${limit}`);
    const summary = summarize(await runLoad(origin, { rate, seconds }));
    const problems = loadProblems(summary, { maxP95 });
    console.log(JSON.stringify({ limit, rate, seconds, ...summary, p95: summary.p95 === null ? null : Math.round(summary.p95) }, null, 2));
    if (problems.length) console.error(`Load test failed:\n- ${problems.join('\n- ')}`);
    else { console.log(`Load test passed: 0 responses were 429 and p95 is below ${maxP95} ms`); code = 0; }
  } catch (error) {
    console.error(error.message);
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
    await exited;
  }
  process.exit(code);
}
