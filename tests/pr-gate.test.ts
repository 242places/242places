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
          { id: 10, user: { login: "reviewer" }, body: "Unrelated reviewer note" },
          { id: 11, user: { login: "babacleven" }, body: "Quoted `<!-- 242-gate-report -->` in reply" },
          { id: 42, user: { login: "github-actions[bot]" }, body: "<!-- 242-gate-report -->\nOld report" },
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

test("comment lookup paginates past 100 comments before deciding to create or update", async () => {
  const calls: Array<{ url: string; method: string }> = [];
  const page1 = Array.from({ length: 100 }, (_, i) => ({
    id: i + 1,
    user: { login: "contributor" },
    body: `Comment ${i + 1}`,
  }));
  const page2 = [{ id: 101, user: { login: "github-actions[bot]" }, body: "<!-- 242-gate-report -->\nOld summary" }];
  const fakeFetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ url, method });
    if (method === "GET") {
      if (url.includes("page=2")) return new Response(JSON.stringify(page2), { status: 200 });
      return new Response(JSON.stringify(page1), { status: 200 });
    }
    return new Response(JSON.stringify({ id: 101 }), { status: 200 });
  };

  const outcome = await upsertPrComment({
    fetchImpl: fakeFetch,
    repo: "242places/242places",
    prNumber: 99,
    token: "ghs_test",
    body: "<!-- 242-gate-report -->\nNew summary",
  });

  assert.equal(outcome.action, "updated");
  assert.equal(calls.length, 3);
  assert.equal(calls[2]?.method, "PATCH");
  assert.match(calls[2]?.url ?? "", /\/issues\/comments\/101$/);
});

test("issue-link failure reports actual base branch instead of hardcoding dev", async () => {
  const bodyWithoutIssue = validBody.replace("Refs #79\n\n", "");
  const result = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent({ base: "main", head: "fix/hotfix", body: bodyWithoutIssue }),
    changedFiles: ["tests/pr-gate.test.ts"],
  });
  assert.equal(result.ok, false);
  const failure = result.failures.find((f) => f.rule === "issue-link");
  assert.ok(failure);
  assert.match(failure.message, /PR to main must reference an issue/);
});

test("API file fallback keeps removed files for EN/FR pairing and flags truncated lists", async () => {
  const { resolveChangedFilesFromApi } = await import("../.github/scripts/pr-gate.mjs");
  const warnings: string[] = [];
  const fakeFetch = async (url: string) => {
    if (url.includes("page=1")) {
      return new Response(
        JSON.stringify([
          { filename: "docs/api.fr.md", status: "removed" },
          ...Array.from({ length: 99 }, (_, i) => ({ filename: `src/f${i}.ts`, status: "modified" })),
        ]),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify(Array.from({ length: 100 }, (_, i) => ({ filename: `src/g${i}.ts`, status: "modified" }))),
      { status: 200 },
    );
  };
  const files = await resolveChangedFilesFromApi({
    fetchImpl: fakeFetch,
    apiBase: "https://api.github.com",
    repo: "242places/242places",
    prNumber: 99,
    token: "ghs_test",
    maxPages: 2,
    warn: (msg: string) => warnings.push(msg),
  });
  assert.ok(files.includes("docs/api.fr.md"));
  assert.equal(files.length, 200);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /truncated|200/i);
});

test("linked issue verification fails on missing issue or pull request, warns on API errors", async () => {
  const missingResult = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent(),
    changedFiles: ["tests/pr-gate.test.ts"],
    fetchIssue: async () => ({ ok: false, status: 404, data: null }),
  });
  assert.equal(missingResult.ok, false);
  assert.ok(
    missingResult.failures.some(
      (f) => f.rule === "issue-link" && /#79.*does not exist/i.test(f.message),
    ),
  );

  const prInsteadResult = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent(),
    changedFiles: ["tests/pr-gate.test.ts"],
    fetchIssue: async () => ({
      ok: true,
      status: 200,
      data: { number: 79, title: "Some PR", pull_request: { url: "..." } },
    }),
  });
  assert.equal(prInsteadResult.ok, false);
  assert.ok(
    prInsteadResult.failures.some(
      (f) => f.rule === "issue-link" && /#79.*pull request/i.test(f.message),
    ),
  );

  const forbiddenResult = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent(),
    changedFiles: ["tests/pr-gate.test.ts"],
    fetchIssue: async () => ({ ok: false, status: 403, data: null }),
  });
  assert.equal(forbiddenResult.ok, true);
  assert.ok(
    forbiddenResult.warnings.some((w) => w.rule === "issue-verification"),
  );
});

test("function length warnings are scoped to functions overlapping diff lines", async () => {
  const { parseUnifiedDiffLines } = await import("../.github/scripts/pr-gate.mjs");
  const untouchedLong = [
    "export function untouchedLong() {",
    ...Array.from({ length: 12 }, (_, i) => `  const a${i} = ${i};`),
    "  return a0;",
    "}",
  ];
  const editedLong = [
    "export function editedLong() {",
    ...Array.from({ length: 12 }, (_, i) => `  const b${i} = ${i};`),
    "  return b0;",
    "}",
  ];
  const sampleCode = [...untouchedLong, "", ...editedLong, ""].join("\n");
  const diffOutput = [
    "diff --git a/src/sample.ts b/src/sample.ts",
    "--- a/src/sample.ts",
    "+++ b/src/sample.ts",
    "@@ -20,0 +20,1 @@",
    "+  const touched = true;",
  ].join("\n");

  const changedLinesByFile = parseUnifiedDiffLines(diffOutput);
  const result = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent(),
    changedFiles: ["src/sample.ts", "tests/sample.test.ts"],
    changedLinesByFile,
    readFile: async (file) => (file === "src/sample.ts" ? sampleCode : ""),
    configOverrides: { maxFunctionLines: 10 },
  });

  assert.equal(result.ok, true);
  const lengthWarnings = result.warnings.filter((w) => w.rule === "function-length");
  assert.equal(lengthWarnings.length, 1);
  assert.match(lengthWarnings[0]?.message ?? "", /src\/sample\.ts:17/);
  assert.match(lengthWarnings[0]?.message ?? "", /editedLong/);
});

test("upsertPrComment ignores human comments quoting the report marker", async () => {
  const calls: Array<{ url: string; method: string }> = [];
  const fakeFetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ url, method });
    if (method === "GET") {
      return new Response(
        JSON.stringify([
          { id: 55, user: { login: "babacleven" }, body: "Fixed <!-- 242-gate-report --> handling." },
        ]),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ id: 56 }), { status: 201 });
  };

  const outcome = await upsertPrComment({
    fetchImpl: fakeFetch,
    repo: "242places/242places",
    prNumber: 99,
    token: "ghs_test",
    body: "<!-- 242-gate-report -->\nReport",
  });

  assert.equal(outcome.action, "created");
  assert.equal(calls[1]?.method, "POST");
});

test("cross-repository issue references are rejected while current-repo references pass", async () => {
  const crossShorthand = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent({ body: validBody.replace("Refs #79", "Refs other-org/other-repo#47") }),
    changedFiles: ["tests/pr-gate.test.ts"],
  });
  assert.equal(crossShorthand.ok, false);
  assert.ok(
    crossShorthand.failures.some(
      (f) => f.rule === "issue-link" && /other-org\/other-repo/i.test(f.message),
    ),
  );

  const crossUrl = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent({
      body: validBody.replace("Refs #79", "Refs https://github.com/other-org/other-repo/issues/47"),
    }),
    changedFiles: ["tests/pr-gate.test.ts"],
  });
  assert.equal(crossUrl.ok, false);
  assert.ok(
    crossUrl.failures.some(
      (f) => f.rule === "issue-link" && /other-org\/other-repo/i.test(f.message),
    ),
  );

  const sameRepoUrl = await evaluatePrGate({
    eventName: "pull_request",
    event: makePrEvent({
      body: validBody.replace("Refs #79", "Refs https://github.com/242places/242places/issues/79"),
    }),
    changedFiles: ["tests/pr-gate.test.ts"],
  });
  assert.equal(sameRepoUrl.ok, true);
});