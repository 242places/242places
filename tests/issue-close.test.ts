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

test('a closing keyword in a fenced or indented code block leaves the issue open', () => {
  assert.deepEqual(closingReferences('```\nCloses #5\n```\n\nCloses #99'), [99]);
  assert.deepEqual(closingReferences('```md\r\nCloses #5\r\n```\r\n\r\nCloses #99'), [99]);
  assert.deepEqual(closingReferences('~~~\nCloses #5\n```\nCloses #6\n~~~\nCloses #99'), [99]);
  assert.deepEqual(closingReferences('````\n```\nCloses #5\n```\nCloses #6\n````\nCloses #99'), [99]);
  assert.deepEqual(closingReferences('- ```\n  Closes #5\n  ```\n- Closes #99'), [99]);
  assert.deepEqual(closingReferences('Closes #99\n```\nCloses #5'), [99]);
  assert.deepEqual(closingReferences('Example:\n\n    Closes #5\n    Closes #6\n\nCloses #99'), [99]);
});

test('a closing keyword in inline code leaves the issue open', () => {
  assert.deepEqual(closingReferences('Write `Closes #8` to finish. Closes #99'), [99]);
  assert.deepEqual(closingReferences('``` Closes #5 ```\nCloses #99'), [99]);
  assert.deepEqual(closingReferences('``a ` Closes #8`` Closes #99'), [99]);
  assert.deepEqual(closingReferences('Closes `the bug` #8'), []);
  assert.deepEqual(closingReferences('A stray ` here.\n\nCloses #99\n\nAnother ` there.'), [99]);
});

test('a closing keyword in an HTML comment leaves the issue open', () => {
  assert.deepEqual(closingReferences('<!-- Closes #7 -->\nCloses #99'), [99]);
  assert.deepEqual(closingReferences('<!--\nCloses #7\n\n```\n-->\nCloses #99'), [99]);
  assert.deepEqual(closingReferences('Closes #99\n<!-- Closes #7'), [99]);
  assert.deepEqual(closingReferences('Uses `<!--` as a marker. Closes #99'), [99]);
});

test('a closing keyword in a quoted line leaves the issue open', () => {
  assert.deepEqual(closingReferences('> Closes #6\n\nCloses #99'), [99]);
  assert.deepEqual(closingReferences('> > Closes #6\n- > Closes #7\n\nCloses #99'), [99]);
  assert.deepEqual(closingReferences('- [x] Closes #98\n\nsize > 3, closes #99'), [98, 99]);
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
