import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const BOT = '242[take]';
export const BLOCKING_LABELS = new Set(['blocked', 'duplicate', 'invalid', 'wontfix']);

/** Accept only the exact /take command, ignoring surrounding whitespace. */
export function isTakeCommand(body) {
  return typeof body === 'string' && body.trim() === '/take';
}

function labelsOf(issue) {
  return (issue.labels ?? []).map((label) =>
    typeof label === 'string' ? label : label.name,
  );
}

function assigneesOf(issue) {
  return (issue.assignees ?? []).map((assignee) =>
    typeof assignee === 'string' ? assignee : assignee.login,
  );
}

/** Decide whether an issue can be claimed, using fresh API data. */
export function evaluateTake(issue, login) {
  if (!issue || !login) return { eligible: false, reason: 'missing' };
  if (issue.pull_request) return { eligible: false, reason: 'pull_request' };
  if (issue.state !== 'open') return { eligible: false, reason: 'closed' };
  if (issue.locked) return { eligible: false, reason: 'locked' };
  const assignees = assigneesOf(issue);
  if (assignees.length) {
    return { eligible: false, reason: 'assigned', assignee: assignees[0] };
  }
  const blocking = labelsOf(issue).find((name) =>
    BLOCKING_LABELS.has(String(name).toLowerCase()),
  );
  if (blocking) {
    return { eligible: false, reason: 'blocked', label: blocking };
  }
  return { eligible: true, reason: 'eligible' };
}

/** The assignee endpoint returns the updated issue. A 201 does not prove the user was assigned. */
export function assignmentConfirmed(response, login) {
  return assigneesOf(response ?? {}).some(
    (assignee) => String(assignee).toLowerCase() === login.toLowerCase(),
  );
}

/** Short human message, in French and English, tagging the commenter. */
export function takeMessage(login, decision) {
  const who = `@${login}`;
  switch (decision.reason) {
    case 'eligible':
      return `${BOT} Merci ${who}. Cette issue vous est maintenant assignée. / Thanks ${who}. This issue is now assigned to you.`;
    case 'assigned':
      return `${BOT} Merci ${who}. Cette issue est déjà assignée à @${decision.assignee}. Aucun changement. / Thanks ${who}. This issue is already assigned to @${decision.assignee}. No change made.`;
    case 'closed':
      return `${BOT} Merci ${who}. Cette issue est fermée, je ne peux pas l'assigner. / Thanks ${who}. This issue is closed, so I cannot assign it.`;
    case 'locked':
      return `${BOT} Merci ${who}. Cette issue est verrouillée, je ne peux pas l'assigner. / Thanks ${who}. This issue is locked, so I cannot assign it.`;
    case 'blocked':
      return `${BOT} Merci ${who}. Cette issue porte le label ${decision.label}, je ne peux pas l'assigner. / Thanks ${who}. This issue has the ${decision.label} label, so I cannot assign it.`;
    case 'assignment_failed':
      return `${BOT} Merci ${who}. GitHub n'a pas confirmé l'assignation, aucun changement n'a été appliqué. / Thanks ${who}. GitHub did not confirm the assignment, so no change was applied.`;
    default:
      return `${BOT} Cette demande ne peut pas être traitée. / This request cannot be processed.`;
  }
}

function api(args) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8' });
}

const FIELDS =
  '{state,locked,pull_request,assignees:[.assignees[].login],labels:[.labels[].name]}';

function readIssue(path) {
  return JSON.parse(api([path, '--jq', FIELDS]));
}

/** Assign the user, then trust only the issue returned by the API. */
function assign(path, login) {
  const response = JSON.parse(
    api(['--method', 'POST', `${path}/assignees`, '-f', `assignees[]=${login}`]),
  );
  return assignmentConfirmed(response, login);
}

function comment(path, body) {
  api(['--method', 'POST', `${path}/comments`, '-f', `body=${body}`]);
}

function run() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  const repository = process.env.REPOSITORY;
  if (!eventPath || !repository) return;
  const event = JSON.parse(readFileSync(eventPath, 'utf8'));
  if (!isTakeCommand(event.comment?.body)) return;
  const login = event.comment?.user?.login;
  if (!login || event.comment?.user?.type === 'Bot') return;
  const number = event.issue?.number;
  if (!number) return;

  const path = `repos/${repository}/issues/${number}`;
  let decision = evaluateTake(readIssue(path), login);
  let requestFailed = false;
  if (decision.eligible) {
    try {
      if (!assign(path, login)) {
        decision = { eligible: false, reason: 'assignment_failed' };
      }
    } catch (error) {
      requestFailed = true;
      decision = { eligible: false, reason: 'assignment_failed' };
      console.error(
        `${BOT} assignment request failed for ${repository}#${number}`,
        error,
      );
    }
  }
  comment(path, takeMessage(login, decision));
  console.log(`${BOT} ${decision.reason} for ${repository}#${number}`);
  if (requestFailed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run();
}
