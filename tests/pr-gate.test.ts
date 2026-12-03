import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluatePrGate,
  formatGateReport,
  upsertPrComment,
} from "../.github/scripts/pr-gate.mjs";

const validBody = [
  "Refs #79",
  "",
  "## Behavior / Comportement",
  "Adds deterministic PR contract checks.",
  "",
  "## Validation / Vérification",
  "Ran npm test and verified all scenarios pass.",
  "",
  "## Compatibility / Compatibilité",
  "Additive CI workflow only; no breaking changes.",
].join("\n");

function makePrEvent({
  base = "dev",
  head = "feat/242-gate",
  body = validBody,
  headRepo = "contributor/242places",
  baseRepo = "242places/242places",
} = {}) {
  return {
    repository: { full_name: baseRepo },
    pull_request: {
      number: 99,
      body,
      base: { ref: base, sha: "base123" },
      head: { ref: head, sha: "head456", repo: { full_name: headRepo } },
    },
  };
}

test("PR to dev without a linked issue fails with a clear message", async () => {
  const bodyWithoutIssue = validBody.replace("Refs #79\n\n", "");
  const result = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent({ body: bodyWithoutIssue }),
    changedFiles: ["src/index.ts", "tests/index.test.ts"],
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.failures.some(
      (f) => f.rule === "issue-link" && /Refs|Closes|Fixes/i.test(f.message),
    ),
  );
});

test("release PR from dev to main is exempt from issue link requirement", async () => {
  const bodyWithoutIssue = validBody.replace("Refs #79\n\n", "");
  const result = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent({
      base: "main",
      head: "dev",
      headRepo: "242places/242places",
      body: bodyWithoutIssue,
    }),
    changedFiles: ["package.json"],
  });
  assert.equal(result.ok, true);
  assert.equal(result.isRelease, true);
  assert.equal(result.failures.length, 0);
});

test("PR missing or emptying Behavior, Validation or Compatibility fails", async () => {
  const emptyValidationBody = [
    "Closes #79",
    "",
    "## Behavior / Comportement",
    "Updated something.",
    "",
    "## Validation / Vérification",
    "List checks actually run and material limits. For behavior changes, include the red/green evidence. / Indiquer les vérifications exécutées et limites. Pour les comportements, préciser la preuve rouge/vert.",
    "",
    "## Compatibility / Compatibilité",
    "No breaking changes.",
  ].join("\n");

  const emptyResult = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent({ body: emptyValidationBody }),
    changedFiles: ["tests/pr-gate.test.ts"],
  });
  assert.equal(emptyResult.ok, false);
  assert.ok(
    emptyResult.failures.some(
      (f) => f.rule === "pr-sections" && /Validation/i.test(f.message),
    ),
  );

  const missingSectionBody = [
    "Fixes #79",
    "",
    "## Behavior",
    "Added check.",
  ].join("\n");
  const missingResult = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent({ body: missingSectionBody }),
    changedFiles: ["tests/pr-gate.test.ts"],
  });
  assert.equal(missingResult.ok, false);
  assert.ok(
    missingResult.failures.some(
      (f) =>
        f.rule === "pr-sections" &&
        /Validation/i.test(f.message) &&
        /Compatibility/i.test(f.message),
    ),
  );
});

test("docs change without its EN/FR counterpart fails, paired docs pass", async () => {
  const unpaired = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent(),
    changedFiles: ["docs/api.md"],
  });
  assert.equal(unpaired.ok, false);
  assert.ok(
    unpaired.failures.some(
      (f) => f.rule === "docs-pairing" && f.message.includes("docs/api.fr.md"),
    ),
  );

  const paired = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent(),
    changedFiles: ["docs/api.md", "docs/api.fr.md"],
  });
  assert.equal(paired.ok, true);
  assert.equal(paired.failures.length, 0);
});

test("source change without test change produces a warning, not a failure", async () => {
  const result = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent(),
    changedFiles: ["src/index.ts"],
    readFile: async () => "export const x = 1;\n",
  });
  assert.equal(result.ok, true);
  assert.equal(result.failures.length, 0);
  assert.ok(
    result.warnings.some((w) => w.rule === "source-without-tests"),
  );
});

test("function above configured length is reported with path:line as a warning", async () => {
  const bodyLines = Array.from({ length: 12 }, (_, i) => `  const v${i} = ${i};`).join("\n");
  const sampleCode = [
    "export const ok = true;",
    "",
    "export function overlyLongHelper() {",
    bodyLines,
    "  return v0;",
    "}",
    "",
  ].join("\n");

  const result = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent(),
    changedFiles: ["src/sample.ts", "tests/sample.test.ts"],
    readFile: async (file) => (file === "src/sample.ts" ? sampleCode : ""),
    configOverrides: { maxFunctionLines: 10 },
  });
  assert.equal(result.ok, true);
  const warning = result.warnings.find((w) => w.rule === "function-length");
  assert.ok(warning);
  assert.match(warning.message, /src\/sample\.ts:3/);
  const report = formatGateReport(result);
  assert.match(report, /src\/sample\.ts:3/);
});

test("summary comment is updated on later pushes rather than duplicated", async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const fakeFetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ url, method, body: init.body ? String(init.body) : undefined });
    if (method === "GET") {
      return new Response(
        JSON.stringify([
          { id: 10, body: "Unrelated reviewer note" },
          { id: 42, body: "<!-- 242-gate-report -->\nOld report" },
        ]),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ id: 42 }), { status: 200 });
  };

  const outcome = await upsertPrComment({
    fetchImpl: fakeFetch,
    repo: "242places/242places",
    prNumber: 99,
    token: "ghs_test",
    body: "<!-- 242-gate-report -->\nUpdated report",
  });

  assert.equal(outcome.action, "updated");
  assert.equal(calls.length, 2);
  assert.equal(calls[1]?.method, "PATCH");
  assert.match(calls[1]?.url ?? "", /\/issues\/comments\/42$/);
});

test("fork PR dry run without write token skips commenting without failing", async () => {
  const noTokenOutcome = await upsertPrComment({
    fetchImpl: async () => {
      throw new Error("should not be called");
    },
    repo: "242places/242places",
    prNumber: 99,
    token: "",
    body: "<!-- 242-gate-report -->\nReport",
  });
  assert.equal(noTokenOutcome.action, "skipped");

  const forbiddenOutcome = await upsertPrComment({
    fetchImpl: async (_url: string, init: RequestInit = {}) => {
      if ((init.method ?? "GET") === "GET") {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify({ message: "Resource not accessible by integration" }), {
        status: 403,
      });
    },
    repo: "242places/242places",
    prNumber: 99,
    token: "ghs_readonly_fork",
    body: "<!-- 242-gate-report -->\nReport",
  });
  assert.equal(forbiddenOutcome.action, "skipped");
});
