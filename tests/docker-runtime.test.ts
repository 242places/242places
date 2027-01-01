import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');

test('both stages use the same immutable Node base', () => {
  const stages = [...dockerfile.matchAll(/^FROM (\S+)/gm)].map(match => match[1]);
  assert.equal(stages.length, 2);
  assert.match(stages[0]!, /^node:[\w.-]+@sha256:[a-f0-9]{64}$/);
  assert.equal(stages[0], stages[1]);
});

test('runtime owns only the Next cache, not application files', () => {
  const runtime = dockerfile.split(' AS runtime')[1]!;
  assert.doesNotMatch(runtime, /^COPY --from=build \/app \/app$/m);
  assert.match(runtime, /COPY --from=build .*standalone/);
  assert.match(runtime, /apps\/web\/\.next\/static/);
  assert.match(runtime, /apps\/web\/public/);
  assert.doesNotMatch(runtime, /COPY --from=build \/app\/node_modules/);
  assert.match(runtime, /chown -R node:node apps\/web\/\.next\/cache\s+USER node/);
});
