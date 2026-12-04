import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOT,
  assignmentConfirmed,
  evaluateTake,
  isTakeCommand,
  takeMessage,
} from '../.github/scripts/issue-take.mjs';

const issue = (overrides = {}) => ({
  state: 'open',
  locked: false,
  assignees: [],
  labels: [],
  ...overrides,
});

test('only the exact /take command is accepted', () => {
  assert.equal(isTakeCommand('/take'), true);
  assert.equal(isTakeCommand('  /take\n'), true);
  assert.equal(isTakeCommand('/take now'), false);
  assert.equal(isTakeCommand('take'), false);
  assert.equal(isTakeCommand('/Taking'), false);
  assert.equal(isTakeCommand(''), false);
  assert.equal(isTakeCommand(undefined), false);
});

test('an open unassigned issue without a blocking label can be claimed', () => {
  assert.deepEqual(evaluateTake(issue(), 'alice'), {
    eligible: true,
    reason: 'eligible',
  });
  assert.deepEqual(
    evaluateTake(issue({ labels: [{ name: 'enhancement' }] }), 'alice'),
    { eligible: true, reason: 'eligible' },
  );
});

test('closed, locked, pull request and missing-login cases are refused', () => {
  assert.equal(evaluateTake(issue({ state: 'closed' }), 'alice').reason, 'closed');
  assert.equal(evaluateTake(issue({ locked: true }), 'alice').reason, 'locked');
  assert.equal(evaluateTake(issue({ pull_request: {} }), 'alice').reason, 'pull_request');
  assert.equal(evaluateTake(issue(), undefined).reason, 'missing');
});

test('an assigned issue is refused and names the current assignee', () => {
  assert.deepEqual(
    evaluateTake(issue({ assignees: [{ login: 'bob' }] }), 'alice'),
    { eligible: false, reason: 'assigned', assignee: 'bob' },
  );
  assert.deepEqual(
    evaluateTake(issue({ assignees: ['bob'] }), 'alice'),
    { eligible: false, reason: 'assigned', assignee: 'bob' },
  );
});

test('blocking labels are case insensitive', () => {
  assert.deepEqual(
    evaluateTake(issue({ labels: [{ name: 'Blocked' }] }), 'alice'),
    { eligible: false, reason: 'blocked', label: 'Blocked' },
  );
  assert.equal(
    evaluateTake(issue({ labels: ['wontfix'] }), 'alice').reason,
    'blocked',
  );
});

test('assignment is confirmed only when the response names the user', () => {
  assert.equal(
    assignmentConfirmed({ assignees: [{ login: 'alice' }] }, 'alice'),
    true,
  );
  assert.equal(assignmentConfirmed({ assignees: ['Alice'] }, 'alice'), true);
  assert.equal(
    assignmentConfirmed({ assignees: [{ login: 'bob' }] }, 'alice'),
    false,
  );
  assert.equal(assignmentConfirmed({ assignees: [] }, 'alice'), false);
  assert.equal(assignmentConfirmed({}, 'alice'), false);
  assert.equal(assignmentConfirmed(undefined, 'alice'), false);
});

test('messages are short, bilingual and tag the people concerned', () => {
  const success = takeMessage('alice', { eligible: true, reason: 'eligible' });
  assert.match(success, /^242\[take\]/);
  assert.match(success, /@alice/);
  assert.match(success, /assigned/);
  const assigned = takeMessage('alice', {
    eligible: false,
    reason: 'assigned',
    assignee: 'bob',
  });
  assert.match(assigned, /@alice/);
  assert.match(assigned, /@bob/);
  assert.doesNotMatch(assigned, /—|😀/);
  const failed = takeMessage('alice', {
    eligible: false,
    reason: 'assignment_failed',
  });
  assert.match(failed, /@alice/);
  assert.match(failed, /did not confirm/);
  assert.equal(BOT, '242[take]');
});
