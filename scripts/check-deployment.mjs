import { pathToFileURL } from 'node:url';

/** Fastify falls back to this budget when API_RATE_LIMIT_MAX is not set. */
export const DEVELOPMENT_DEFAULT = 60;
/** Smallest production budget: one client at 10 requests per second is not throttled. */
export const MINIMUM_BUDGET = 600;
/** Lightweight public route used to read the rate-limit headers. */
export const PROBE_PATH = '/v1/communes';

/** Return the problems found in an `X-RateLimit-Limit` header value; an empty list means it passes. */
export function rateLimitProblems(header, minimum = MINIMUM_BUDGET) {
  if (header === null || header === undefined || header === '') return ['X-RateLimit-Limit header is missing'];
  if (!/^[1-9]\d*$/.test(header)) return [`X-RateLimit-Limit is not a positive integer: ${header}`];
  const value = Number(header);
  if (value === DEVELOPMENT_DEFAULT) return [`X-RateLimit-Limit is still the ${DEVELOPMENT_DEFAULT} development default; set API_RATE_LIMIT_MAX`];
  if (value < minimum) return [`X-RateLimit-Limit is ${value}, below the documented minimum of ${minimum}`];
  return [];
}

/** Send one request to the deployed site and check its rate-limit budget. */
export async function checkDeployment(origin, { minimum = MINIMUM_BUDGET, fetch: request = fetch } = {}) {
  const url = new URL(PROBE_PATH, origin);
  const response = await request(url, { headers: { accept: 'application/json' } });
  await response.arrayBuffer();
  const header = response.headers.get('x-ratelimit-limit');
  const problems = response.status === 200 ? [] : [`${url.pathname} returned HTTP ${response.status}`];
  return { url: url.href, header, problems: [...problems, ...rateLimitProblems(header, minimum)] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const origin = process.argv[2] ?? process.env.SITE_URL;
  if (!origin) {
    console.error('Usage: node scripts/check-deployment.mjs <site-url>   (or set SITE_URL)');
    process.exit(2);
  }
  const minimum = process.env.API_RATE_LIMIT_MIN === undefined ? MINIMUM_BUDGET : Number(process.env.API_RATE_LIMIT_MIN);
  if (!Number.isSafeInteger(minimum) || minimum < 1) {
    console.error('API_RATE_LIMIT_MIN must be a positive integer');
    process.exit(2);
  }
  const result = await checkDeployment(origin, { minimum });
  if (result.problems.length) {
    console.error(`Deployment check failed for ${result.url}:\n- ${result.problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`Deployment check passed: ${result.url} X-RateLimit-Limit=${result.header} (minimum ${minimum})`);
}
