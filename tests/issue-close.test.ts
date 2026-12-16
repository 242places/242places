import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT,
  closeMessage,
  closingReferences,
  evaluateClose,
  shouldProcess,
} from '../.github/scripts/issue-close.mjs';

test('closing keywords link issues and Refs does not', () => {
  assert.deepEqual(closingReferences('Closes #12'), [12]);
  assert.deepEqual(closingReferences('fixes #3, Resolves #40 and closed #7'), [3, 7, 40]);
  assert.deepEqual(closingReferences('Close #1\nFix #2\nresolve #3\nFIXED #4\nResolved: #5'), [1, 2, 3, 4, 5]);
  assert.deepEqual(closingReferences('Refs #12'), []);
  assert.deepEqual(closingReferences('Refs #12\n\nCloses #99'), [99]);
});

test('several references to the same issue close it once', () => {
  assert.deepEqual(closingReferences('Closes #9. Fixes #9. Resolves #8'), [8, 9]);
});

test('keywords inside other words, other repositories and malformed numbers are ignored', () => {
  assert.deepEqual(closingReferences('prefixes #3'), []);
  assert.deepEqual(closingReferences('unresolved #4 and disclosed #5'), []);
  assert.deepEqual(closingReferences('Closes other/repo#6'), []);
  assert.deepEqual(closingReferences('Closes #7a'), []);
  assert.deepEqual(closingReferences('Closes #0'), []);
  assert.deepEqual(closingReferences('Closes the bug in #8'), []);
  assert.deepEqual(closingReferences(null), []);
  assert.deepEqual(closingReferences(undefined), []);
});

test('only a pull request merged into dev is processed', () => {
  assert.equal(shouldProcess({ merged: true, base: { ref: 'dev' } }), true);
  assert.equal(shouldProcess({ merged: false, base: { ref: 'dev' } }), false);
  assert.equal(shouldProcess({ merged: true, base: { ref: 'main' } }), false);
  assert.equal(shouldProcess({ merged: true }), false);
  assert.equal(shouldProcess(undefined), false);
});

test('only open issues are closed', () => {
  assert.deepEqual(evaluateClose({ state: 'open' }), { close: true, reason: 'open' });
  assert.deepEqual(evaluateClose({ state: 'closed' }), { close: false, reason: 'closed' });
  assert.deepEqual(evaluateClose({ state: 'open', pull_request: { url: 'x' } }), { close: false, reason: 'pull_request' });
  assert.deepEqual(evaluateClose(undefined), { close: false, reason: 'missing' });
});

test('the comment names the pull request and the merge commit', () => {
  const message = closeMessage(96, '4053406aa94fb9d1c0e4b46e8d5cd73f4a1b2c3d');
  assert.ok(message.startsWith(BOT));
  assert.match(message, /#96/);
  assert.match(message, /4053406/);
  assert.doesNotMatch(message, /4053406a/);
  assert.match(closeMessage(5, null), /Closed by #5, merged into `dev`\./);
});
