import test from 'node:test';
import assert from 'node:assert/strict';
import { deployApprovedImage } from './dokploy-deploy.mjs';

const sha = 'a'.repeat(40);
const image = `ghcr.io/242places/242places@sha256:${'b'.repeat(64)}`;
const env = {
  GITHUB_EVENT_NAME: 'push',
  GITHUB_REPOSITORY: '242places/242places',
  GITHUB_REF_NAME: 'dev',
  GITHUB_SHA: sha,
  GITHUB_RUN_ID: '123',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_TOKEN: 'github-test',
  DOKPLOY_ENABLED: 'true',
  DOKPLOY_URL: 'https://dokploy.242places.com',
  DOKPLOY_API_KEY: 'dokploy-test',
  DOKPLOY_APPLICATION_ID: 'app-dev',
  DOKPLOY_ENVIRONMENT_ID: 'env-dev',
  DEPLOY_IMAGE: image,
  GHCR_READ_USER: 'reader',
  GHCR_READ_TOKEN: 'synthetic-reader',
};

const json = (body) => Response.json(body);
const neverFetch = () => assert.fail('An API request was not expected');

test('closed deployment gate makes no network requests', async () => {
  assert.equal(await deployApprovedImage({ ...env, DOKPLOY_ENABLED: 'false' }, { fetchImpl: neverFetch }), 'disabled');
});

test('pull requests and mutable image tags are rejected', async () => {
  await assert.rejects(deployApprovedImage({ ...env, GITHUB_EVENT_NAME: 'pull_request' }, { fetchImpl: neverFetch }));
  await assert.rejects(deployApprovedImage({ ...env, DEPLOY_IMAGE: 'ghcr.io/242places/242places:latest' }, { fetchImpl: neverFetch }));
  await assert.rejects(deployApprovedImage({ ...env, DOKPLOY_URL: 'https://other.example' }, { fetchImpl: neverFetch }));
});

test('a stale CI run cannot deploy', async () => {
  const fetchImpl = async (url, options) => {
    assert.equal(new URL(url).hostname, 'api.github.com');
    assert.equal(options.headers.Authorization, 'Bearer github-test');
    return json({ object: { sha: 'c'.repeat(40) } });
  };
  assert.equal(await deployApprovedImage(env, { fetchImpl }), 'superseded');
});

test('an application associated with the wrong environment is rejected', async () => {
  const fetchImpl = async (url) => url.endsWith('/user')
    ? Response.json({ login: 'reader' }, { headers: { 'x-oauth-scopes': 'read:packages' } })
    : new URL(url).hostname === 'api.github.com'
    ? json({ object: { sha } })
    : json({ environmentId: 'env-production' });
  await assert.rejects(deployApprovedImage(env, { fetchImpl }), /environment/i);
});

test('deploys precisely the approved image and waits for a successful deployment', async () => {
  const calls = [];
  let deploymentTitle;
  let pollCount = 0;
  const fetchImpl = async (url, options) => {
    const parsed = new URL(url);
    calls.push(parsed.pathname);
    assert.equal(options.redirect, 'error');
    if (parsed.pathname === '/user') {
      assert.equal(parsed.origin, 'https://api.github.com');
      assert.equal(options.headers.Authorization, 'Bearer synthetic-reader');
      return Response.json({ login: 'reader' }, { headers: { 'x-oauth-scopes': 'read:packages' } });
    }
    if (parsed.hostname === 'api.github.com') {
      assert.equal(options.headers.Authorization, 'Bearer github-test');
      assert.equal(options.headers['x-api-key'], undefined);
      return json({ object: { sha } });
    }
    assert.equal(parsed.hostname, 'dokploy.242places.com');
    assert.equal(options.headers['x-api-key'], 'dokploy-test');
    assert.equal(options.headers.Authorization, undefined);
    if (parsed.pathname.endsWith('application.one')) return json({ environmentId: 'env-dev' });
    if (parsed.pathname.endsWith('application.saveDockerProvider')) {
      const body = JSON.parse(options.body);
      assert.equal(body.applicationId, 'app-dev');
      assert.equal(body.dockerImage, image);
      assert.equal(body.username, 'reader');
      assert.equal(body.password, 'synthetic-reader');
      assert.equal(body.registryUrl, 'https://ghcr.io');
      return json({});
    }
    if (parsed.pathname.endsWith('application.deploy')) {
      const body = JSON.parse(options.body);
      assert.equal(body.applicationId, 'app-dev');
      deploymentTitle = body.title;
      return json({});
    }
    if (parsed.pathname.endsWith('deployment.all')) {
      pollCount++;
      return json([{ title: deploymentTitle, status: pollCount === 1 ? 'running' : 'done' }]);
    }
    assert.fail(`Unexpected path ${parsed.pathname}`);
  };
  const result = await deployApprovedImage(env, { fetchImpl, sleep: async () => {} });
  assert.equal(result, 'done');
  assert.equal(pollCount, 2);
  assert.deepEqual(calls, [
    '/repos/242places/242places/git/ref/heads/dev',
    '/user',
    '/api/application.one',
    '/api/application.saveDockerProvider',
    '/api/application.deploy',
    '/api/deployment.all',
    '/api/deployment.all',
  ]);
});

test('missing registry credentials cannot clear a provider or deploy', async () => {
  for (const key of ['GHCR_READ_USER','GHCR_READ_TOKEN']) {
    await assert.rejects(deployApprovedImage({ ...env, [key]: '' }, { fetchImpl: neverFetch }), /configuration/);
  }
});

test('rejects broad or mismatched registry credentials before contacting Dokploy', async () => {
  for (const [login, scopes] of [['reader', 'read:packages, repo'], ['other', 'read:packages']]) {
    const fetchImpl = async url => {
      assert.equal(new URL(url).hostname, 'api.github.com');
      return url.endsWith('/user') ? Response.json({ login }, { headers: { 'x-oauth-scopes': scopes } }) : json({ object: { sha } });
    };
    await assert.rejects(deployApprovedImage(env, { fetchImpl }), /read:packages/);
  }
});
