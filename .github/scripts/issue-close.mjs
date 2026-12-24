import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const BOT = '242[close]';
export const BASE_BRANCH = 'dev';

// GitHub's closing keywords. `Refs` is deliberately absent: it links without closing.
const KEYWORD = /(?<![\p{L}\p{N}_-])(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?[ \t]+#(\d+)(?![\p{L}\p{N}_])/giu;

const ITEM = String.raw`^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*`;

// Text shown rather than said. One left-to-right pass, so whichever region opens first wins.
// An unclosed comment or fence runs to the end: leaving an issue open is the safe mistake.
const EXAMPLES = new RegExp([
  String.raw`<!--[\s\S]*?(?:-->|$(?![\s\S]))`,
  // Fenced code block
  ITEM + '(?<fence>`{3,}(?=[^`\\n]*$)|~{3,})' + String.raw`[\s\S]*?(?:^[ \t]*\k<fence>[\x60~]*[ \t]*$|$(?![\s\S]))`,
  // Indented code block, after a blank line or at the start
  String.raw`(?<=(?<![\s\S])|^[ \t]*\n)(?: {4}|\t).*(?:\n(?: {4}|\t).*)*`,
  // Quoted line
  ITEM + '>.*$',
  // Inline code, within one paragraph
  '(?<![`\\\\])(?<ticks>`+)(?!`)(?:(?!\\n[ \\t]*\\n)[\\s\\S])*?(?<!`)\\k<ticks>(?!`)',
].join('|'), 'gmu');

/** Removes code, quotes and HTML comments. The line break left behind cannot join a keyword to a number. */
function withoutExamples(body) {
  return body.replace(/\r\n?/g, '\n').replace(EXAMPLES, '\n');
}

/** Issue numbers linked with a closing keyword, in ascending order and without duplicates. */
export function closingReferences(body) {
  if (typeof body !== 'string') return [];
  const numbers = new Set();
  for (const match of withoutExamples(body).matchAll(KEYWORD)) {
    const number = Number(match[1]);
    if (Number.isSafeInteger(number) && number > 0) numbers.add(number);
  }
  return [...numbers].sort((a, b) => a - b);
}

/** Only a pull request that was merged into `dev` closes issues. */
export function shouldProcess(pullRequest) {
  return pullRequest?.merged === true && pullRequest?.base?.ref === BASE_BRANCH;
}

/** Decide whether a referenced number is an open issue, using fresh API data. */
export function evaluateClose(issue) {
  if (!issue) return { close: false, reason: 'missing' };
  if (issue.pull_request) return { close: false, reason: 'pull_request' };
  if (issue.state !== 'open') return { close: false, reason: 'closed' };
  return { close: true, reason: 'open' };
}

/** Short message in French and English naming the pull request and its merge commit. */
export function closeMessage(pullNumber, mergeSha) {
  const commit = String(mergeSha ?? '').slice(0, 7);
  const where = commit ? `\`${BASE_BRANCH}\` (${commit})` : `\`${BASE_BRANCH}\``;
  return `${BOT} Fermée par #${pullNumber}, fusionnée dans ${where}. / Closed by #${pullNumber}, merged into ${where}.`;
}

function api(args) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function readIssue(path) {
  try {
    return JSON.parse(api([path, '--jq', '{state,pull_request}']));
  } catch (error) {
    if (String(error.stderr ?? '').includes('HTTP 404')) return undefined;
    throw error;
  }
}

function closeIssue(path, body) {
  api(['--method', 'PATCH', path, '-f', 'state=closed', '-f', 'state_reason=completed']);
  api(['--method', 'POST', `${path}/comments`, '-f', `body=${body}`]);
}

function run() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  const repository = process.env.REPOSITORY;
  if (!eventPath || !repository) return;
  const pullRequest = JSON.parse(readFileSync(eventPath, 'utf8')).pull_request;
  if (!shouldProcess(pullRequest)) return;

  const message = closeMessage(pullRequest.number, pullRequest.merge_commit_sha);
  for (const number of closingReferences(pullRequest.body)) {
    const path = `repos/${repository}/issues/${number}`;
    try {
      const decision = evaluateClose(readIssue(path));
      if (decision.close) closeIssue(path, message);
      console.log(`${BOT} #${number}: ${decision.close ? 'closed' : `skipped (${decision.reason})`}`);
    } catch (error) {
      process.exitCode = 1;
      console.error(`${BOT} #${number}: request failed`, error.message);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run();
}
