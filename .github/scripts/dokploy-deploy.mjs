import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const repository = '242places/242places';
const panelOrigin = 'https://dokploy.242places.com';
const imagePattern = /^ghcr\.io\/242places\/242places@sha256:[0-9a-f]{64}$/;

async function requestJson(fetchImpl, url, headers, body) {
  const response = await fetchImpl(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`API request failed with HTTP ${response.status}`);
  }
  if (response.status === 204) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    throw new Error('API returned an invalid JSON response.');
  }
}

export async function deployApprovedImage(env, { fetchImpl = fetch, sleep = delay } = {}) {
  const branch = env.GITHUB_REF_NAME;
  if (env.GITHUB_EVENT_NAME !== 'push' || env.GITHUB_REPOSITORY !== repository || !['dev', 'main'].includes(branch)) {
    throw new Error('Deployment requires a push to a protected release or integration branch.');
  }
  if (env.DOKPLOY_ENABLED !== 'true') {
    return 'disabled';
  }
  if (!/^[0-9a-f]{40}$/.test(env.GITHUB_SHA ?? '') || !imagePattern.test(env.DEPLOY_IMAGE ?? '')) {
    throw new Error('Deployment requires a commit SHA and an immutable 242Places image digest.');
  }
  if (env.DOKPLOY_URL !== panelOrigin ||
      ![env.GITHUB_TOKEN, env.DOKPLOY_API_KEY, env.DOKPLOY_APPLICATION_ID, env.DOKPLOY_ENVIRONMENT_ID,
        env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT, env.GHCR_READ_USER, env.GHCR_READ_TOKEN].every(value => value?.trim())) {
    throw new Error('Required deployment environment configuration is missing or invalid.');
  }

  const ref = await requestJson(fetchImpl, `https://api.github.com/repos/${repository}/git/ref/heads/${branch}`, {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
  });
  if (ref.object?.sha !== env.GITHUB_SHA) {
    return 'superseded';
  }

  const identity = await fetchImpl('https://api.github.com/user', {
    headers: { Authorization: 'Bearer ' + env.GHCR_READ_TOKEN },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!identity.ok || identity.headers.get('x-oauth-scopes')?.trim() !== 'read:packages' ||
      (await identity.json()).login?.toLowerCase() !== env.GHCR_READ_USER.toLowerCase()) {
    throw new Error('Expected the configured registry user with only read:packages access.');
  }

  const headers = { 'x-api-key': env.DOKPLOY_API_KEY, Accept: 'application/json' };
  const applicationId = env.DOKPLOY_APPLICATION_ID;
  const application = await requestJson(fetchImpl, `${panelOrigin}/api/application.one?applicationId=${encodeURIComponent(applicationId)}`, headers);
  if (application.environmentId !== env.DOKPLOY_ENVIRONMENT_ID) {
    throw new Error('The configured application belongs to a different Dokploy environment.');
  }

  await requestJson(fetchImpl, `${panelOrigin}/api/application.saveDockerProvider`, headers, {
    applicationId,
    dockerImage: env.DEPLOY_IMAGE,
    username: env.GHCR_READ_USER,
    password: env.GHCR_READ_TOKEN,
    registryUrl: 'https://ghcr.io',
  });
  const title = `CI ${branch} ${env.GITHUB_SHA.slice(0, 12)} run ${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`;
  await requestJson(fetchImpl, `${panelOrigin}/api/application.deploy`, headers, {
    applicationId,
    title,
    description: `Approved GitHub Actions image ${env.DEPLOY_IMAGE}`,
  });

  for (let attempt = 0; attempt < 90; attempt++) {
    const deployments = await requestJson(fetchImpl, `${panelOrigin}/api/deployment.all?applicationId=${encodeURIComponent(applicationId)}`, headers);
    const deployment = deployments.find((entry) => entry.title === title);
    if (deployment?.status === 'done') {
      return 'done';
    }
    if (deployment && !['running', 'queued', 'pending'].includes(deployment.status)) {
      throw new Error('Dokploy reported an unsuccessful deployment.');
    }
    await sleep(10_000);
  }
  throw new Error('Timed out while waiting for the Dokploy deployment.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const status = await deployApprovedImage(process.env);
    const messages = {
      disabled: 'Dokploy deployment is disabled for this environment. The approved image was published without deployment.',
      superseded: 'This CI run was superseded by a newer branch head. Deployment skipped.',
      done: 'Dokploy deployment completed.',
    };
    console.log(messages[status]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
