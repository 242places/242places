import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

export const REPORT_MARKER = "<!-- 242-gate-report -->";

const DEFAULT_CONFIG_URL = new URL("./pr-gate-config.json", import.meta.url);

export function loadGateConfig(overrides = {}) {
  const base = JSON.parse(readFileSync(DEFAULT_CONFIG_URL, "utf8"));
  return { ...base, ...overrides };
}

function normalizePath(filePath) {
  return String(filePath).replace(/\\/g, "/").replace(/^\.\//, "");
}

export function extractLinkedIssues(body, keywords = ["Refs", "Closes", "Fixes"]) {
  const text = String(body ?? "");
  const joined = keywords.join("|");
  const pattern = new RegExp(
    `\\b(${joined})\\b\\s*:?\\s*(?:[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+)?#(\\d+)|\\b(${joined})\\b\\s*:?\\s*https:\\/\\/github\\.com\\/[^\\s/]+\\/[^\\s/]+\\/issues\\/(\\d+)`,
    "gi",
  );
  const seen = new Set();
  const matches = [];
  for (const match of text.matchAll(pattern)) {
    const keyword = match[1] ?? match[3];
    const number = Number(match[2] ?? match[4]);
    if (!Number.isInteger(number) || seen.has(number)) continue;
    seen.add(number);
    matches.push({ keyword, number, raw: match[0] });
  }
  return matches;
}

function stripTemplateNoise(rawText, placeholders) {
  let text = rawText.replace(/<!--[\s\S]*?-->/g, "");
  for (const placeholder of placeholders) {
    text = text.replaceAll(placeholder, "");
  }
  return text.replace(/[\r\n\s]+/g, " ").trim();
}

function parseMarkdownSections(body) {
  const lines = String(body ?? "").split(/\r?\n/);
  const sections = [];
  let current = null;
  for (const line of lines) {
    const headingMatch = line.match(/^#{2,3}\s+(.+?)\s*#*\s*$/);
    if (headingMatch) {
      if (current) sections.push(current);
      current = { heading: headingMatch[1].trim().toLowerCase(), lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) sections.push(current);
  return sections;
}

export function validatePrSections(body, requiredSections) {
  const parsed = parseMarkdownSections(body);
  const missing = [];
  const empty = [];
  const present = [];
  for (const spec of requiredSections) {
    const found = parsed.find((sec) => spec.headings.includes(sec.heading));
    if (!found) {
      missing.push(spec.label);
      continue;
    }
    const cleaned = stripTemplateNoise(found.lines.join("\n"), spec.placeholders ?? []);
    if (!cleaned) empty.push(spec.label);
    else present.push(spec.label);
  }
  return { missing, empty, present };
}

function counterpartForDoc(file, pairedDocs) {
  const norm = normalizePath(file);
  for (const [enPath, frPath] of pairedDocs.exactPairs ?? []) {
    if (norm === enPath) return frPath;
    if (norm === frPath) return enPath;
  }
  const inPairedDir = (pairedDocs.directories ?? []).some((dir) => norm.startsWith(dir));
  if (!inPairedDir) return null;
  if (norm.endsWith(pairedDocs.frenchSuffix)) {
    return norm.slice(0, -pairedDocs.frenchSuffix.length) + pairedDocs.englishSuffix;
  }
  if (norm.endsWith(pairedDocs.englishSuffix)) {
    return norm.slice(0, -pairedDocs.englishSuffix.length) + pairedDocs.frenchSuffix;
  }
  return null;
}

export function findUnpairedDocs(changedFiles, pairedDocs) {
  const changedSet = new Set(changedFiles.map(normalizePath));
  const unpaired = [];
  for (const file of changedSet) {
    const expected = counterpartForDoc(file, pairedDocs);
    if (expected && !changedSet.has(expected)) {
      unpaired.push({ file, expectedCounterpart: expected });
    }
  }
  return unpaired;
}

export function classifyChangedAreas(changedFiles) {
  const areas = new Set();
  for (const raw of changedFiles) {
    const file = normalizePath(raw);
    if (file.startsWith("src/")) areas.add("core");
    else if (file.startsWith("apps/api/")) areas.add("api");
    else if (file.startsWith("apps/web/")) areas.add("web");
    else if (file.startsWith("docs/") || file.endsWith(".md")) areas.add("docs");
    else if (file.startsWith("tests/") || file.includes("/tests/")) areas.add("tests");
    else if (file.startsWith(".github/")) areas.add("ci");
    else if (file.startsWith("scripts/")) areas.add("scripts");
    else areas.add("other");
  }
  return [...areas];
}

function matchesAny(file, patterns) {
  return patterns.some((pattern) => new RegExp(pattern).test(file));
}

export function checkSourceWithoutTests(changedFiles, config) {
  const files = changedFiles.map(normalizePath);
  const hasTest = files.some((file) => matchesAny(file, config.testPatterns));
  const hasSource = files.some(
    (file) => !matchesAny(file, config.testPatterns) && matchesAny(file, config.sourcePatterns),
  );
  if (hasSource && !hasTest) {
    return {
      rule: "source-without-tests",
      message: "Source files changed without corresponding test changes.",
    };
  }
  return null;
}

function resolveFunctionName(node) {
  if (node.name && ts.isIdentifier(node.name)) return node.name.text;
  const parent = node.parent;
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return parent.name.text;
  }
  if (parent && ts.isPropertyAssignment(parent) && ts.isIdentifier(parent.name)) {
    return parent.name.text;
  }
  return "<anonymous>";
}

function isInspectableFunction(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

export function findLongFunctionsInSource(filePath, content, maxFunctionLines) {
  const scriptKind = filePath.endsWith(".tsx") || filePath.endsWith(".jsx")
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind);
  const findings = [];
  function visit(node) {
    if (isInspectableFunction(node) && node.body) {
      const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
      const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
      const length = end - start + 1;
      if (length > maxFunctionLines) {
        findings.push({
          rule: "function-length",
          path: filePath,
          line: start,
          length,
          message: `${filePath}:${start} function ${resolveFunctionName(node)} is ${length} lines (max ${maxFunctionLines}).`,
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return findings;
}

async function collectLengthWarnings(changedFiles, readFileFn, config) {
  if (!readFileFn) return [];
  const warnings = [];
  const exts = new Set(config.sourceExtensions ?? []);
  for (const raw of changedFiles) {
    const file = normalizePath(raw);
    if (!exts.has(extname(file)) || matchesAny(file, config.testPatterns)) continue;
    let content = null;
    try {
      content = await readFileFn(file);
    } catch {
      content = null;
    }
    if (typeof content === "string") {
      warnings.push(...findLongFunctionsInSource(file, content, config.maxFunctionLines));
    }
  }
  return warnings;
}

function checkObjectiveContract({ isRelease, prBody, changedFiles, config }) {
  const failures = [];
  const linkedIssues = extractLinkedIssues(prBody, config.issueKeywords);
  if (!isRelease && linkedIssues.length === 0) {
    failures.push({
      rule: "issue-link",
      message: `PR to ${config.exemptRelease?.head ?? "dev"} must reference an issue using ${config.issueKeywords.join(", ")} (e.g. Refs #79).`,
    });
  }
  const sections = validatePrSections(prBody, config.requiredSections);
  if (sections.missing.length > 0 || sections.empty.length > 0) {
    const parts = [];
    if (sections.missing.length > 0) parts.push(`missing: ${sections.missing.join(", ")}`);
    if (sections.empty.length > 0) parts.push(`empty: ${sections.empty.join(", ")}`);
    failures.push({
      rule: "pr-sections",
      message: `Required PR template sections incomplete (${parts.join("; ")}).`,
    });
  }
  for (const pair of findUnpairedDocs(changedFiles, config.pairedDocs)) {
    failures.push({
      rule: "docs-pairing",
      message: `Documentation change ${pair.file} must be paired with ${pair.expectedCounterpart}.`,
    });
  }
  return { failures, linkedIssues, sections };
}

export async function evaluatePrGate({
  eventName,
  event,
  changedFiles = [],
  readFile: readFileFn,
  fetchIssue,
  configOverrides = {},
}) {
  if (eventName !== "pull_request") {
    return { skipped: true, ok: true, isRelease: false, linkedIssues: [], areas: [], failures: [], warnings: [], metrics: {} };
  }
  const config = loadGateConfig(configOverrides);
  const pr = event.pull_request;
  const isRelease = pr.base?.ref === config.exemptRelease.base && pr.head?.ref === config.exemptRelease.head;
  const { failures, linkedIssues, sections } = checkObjectiveContract({ isRelease, prBody: pr.body ?? "", changedFiles, config });
  if (fetchIssue && linkedIssues.length > 0) {
    for (const issue of linkedIssues) {
      issue.details = await fetchIssue(issue.number).catch(() => null);
    }
  }
  const warnings = [];
  const testWarning = checkSourceWithoutTests(changedFiles, config);
  if (testWarning) warnings.push(testWarning);
  warnings.push(...(await collectLengthWarnings(changedFiles, readFileFn, config)));
  const failuresByRule = failures.reduce((acc, item) => ({ ...acc, [item.rule]: (acc[item.rule] ?? 0) + 1 }), {});
  return {
    skipped: false,
    ok: failures.length === 0,
    isRelease,
    linkedIssues,
    sections,
    areas: classifyChangedAreas(changedFiles),
    failures,
    warnings,
    metrics: { failuresByRule, warningCount: warnings.length },
  };
}

export function formatGateReport(result) {
  if (result.skipped) return `${REPORT_MARKER}\n## 242[gate]\n\nSkipped (not a pull_request event).\n`;
  const status = result.ok ? "PASSED" : "FAILED";
  const issueLine = result.isRelease
    ? "Release PR (`dev` -> `main`, issue link exempt)"
    : result.linkedIssues.length > 0
      ? result.linkedIssues.map((i) => `#${i.number}${i.details?.title ? ` (${i.details.title})` : ""}`).join(", ")
      : "None";
  const lines = [
    REPORT_MARKER,
    `## 242[gate] — ${status}`,
    "",
    `- **Linked issue(s)**: ${issueLine}`,
    `- **Changed areas**: ${result.areas.length > 0 ? result.areas.join(", ") : "none"}`,
    "",
  ];
  if (result.failures.length > 0) {
    lines.push("### Contract failures", ...result.failures.map((f) => `- [${f.rule}] ${f.message}`), "");
  }
  if (result.warnings.length > 0) {
    lines.push("### Warnings", ...result.warnings.map((w) => `- [${w.rule}] ${w.message}`), "");
  }
  if (result.failures.length === 0 && result.warnings.length === 0) {
    lines.push("All deterministic contract checks and heuristics passed.", "");
  }
  return lines.join("\n");
}

function githubHeaders(token) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "242-gate" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function upsertPrComment({
  fetchImpl = fetch,
  apiBase = "https://api.github.com",
  repo,
  prNumber,
  token,
  body,
}) {
  if (!token || !repo || !prNumber) return { action: "skipped", reason: "missing-token-or-target" };
  const headers = githubHeaders(token);
  const listRes = await fetchImpl(`${apiBase}/repos/${repo}/issues/${prNumber}/comments?per_page=100`, { headers });
  if (listRes.status === 401 || listRes.status === 403) return { action: "skipped", reason: `http-${listRes.status}` };
  if (!listRes.ok) throw new Error(`Failed to list PR comments: HTTP ${listRes.status}`);
  const comments = await listRes.json();
  const existing = Array.isArray(comments) ? comments.find((c) => typeof c.body === "string" && c.body.includes(REPORT_MARKER)) : null;
  const targetUrl = existing
    ? `${apiBase}/repos/${repo}/issues/comments/${existing.id}`
    : `${apiBase}/repos/${repo}/issues/${prNumber}/comments`;
  const writeRes = await fetchImpl(targetUrl, {
    method: existing ? "PATCH" : "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  });
  if (writeRes.status === 401 || writeRes.status === 403) return { action: "skipped", reason: `http-${writeRes.status}` };
  if (!writeRes.ok) throw new Error(`Failed to write PR comment: HTTP ${writeRes.status}`);
  return { action: existing ? "updated" : "created" };
}

async function resolveChangedFiles(event, { repo, prNumber, token, apiBase }) {
  const baseSha = event.pull_request?.base?.sha;
  const headSha = event.pull_request?.head?.sha;
  if (baseSha && headSha) {
    try {
      const output = execFileSync("git", ["diff", "--name-only", `${baseSha}...${headSha}`], { encoding: "utf8" });
      return output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    } catch {
      // Fall back to GitHub REST API when git history is unavailable.
    }
  }
  const files = [];
  for (let page = 1; page <= 3; page += 1) {
    const res = await fetch(`${apiBase}/repos/${repo}/pulls/${prNumber}/files?per_page=100&page=${page}`, {
      headers: githubHeaders(token),
    });
    if (!res.ok) break;
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    for (const item of batch) if (item.status !== "removed") files.push(item.filename);
    if (batch.length < 100) break;
  }
  return files;
}

export async function runPrGateCli(env = process.env) {
  const eventName = env.GITHUB_EVENT_NAME ?? "";
  if (eventName !== "pull_request" || !env.GITHUB_EVENT_PATH) {
    console.log("242[gate] skipped (not a pull_request event)");
    return;
  }
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  const repo = event.repository?.full_name;
  const prNumber = event.pull_request?.number;
  const token = env.GITHUB_TOKEN ?? "";
  const apiBase = env.GITHUB_API_URL ?? "https://api.github.com";
  const changedFiles = await resolveChangedFiles(event, { repo, prNumber, token, apiBase });
  const fetchIssue = repo
    ? async (num) => {
        const res = await fetch(`${apiBase}/repos/${repo}/issues/${num}`, { headers: githubHeaders(token) });
        return res.ok ? res.json() : null;
      }
    : undefined;
  const result = await evaluatePrGate({
    eventName,
    event,
    changedFiles,
    readFile: (file) => readFile(file, "utf8"),
    fetchIssue,
  });
  const report = formatGateReport(result);
  console.log(report);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${report}\n`);
  await upsertPrComment({ repo, prNumber, token, apiBase, body: report }).catch((err) => {
    console.warn(`242[gate] could not update PR comment: ${err.message}`);
  });
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runPrGateCli();
}
