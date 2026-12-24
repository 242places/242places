import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseAllowlist,
  triageViolations,
  type AllowlistEntry,
} from "./a11y/axe-policy.ts";

const violation = (
  id: string,
  impact: string | null,
  ...targets: string[]
) => ({
  id,
  impact,
  help: `${id} help`,
  helpUrl: `https://dequeuniversity.com/rules/axe/${id}`,
  nodes: targets.map((target) => ({ target: [target] })),
});

const entry = (overrides: Partial<AllowlistEntry> = {}): AllowlistEntry => ({
  rule: "color-contrast",
  target: ".hero",
  path: "/fr",
  reason: "Third-party widget contrast tracked upstream.",
  issue: "https://github.com/242places/242places/issues/71",
  ...overrides,
});

test("serious and critical violations block while lower impacts are advisory", () => {
  const result = triageViolations(
    [
      violation("color-contrast", "serious", ".hero"),
      violation("button-name", "critical", "#menu"),
      violation("region", "moderate", "main"),
      violation("heading-order", "minor", "h3"),
      violation("landmark-unique", null, "nav"),
    ],
    [],
    { path: "/fr", project: "desktop-light" },
  );
  assert.deepEqual(
    result.blocking.map((finding) => `${finding.impact}:${finding.rule}`),
    ["serious:color-contrast", "critical:button-name"],
  );
  assert.deepEqual(
    result.advisory.map((finding) => finding.rule),
    ["region", "heading-order", "landmark-unique"],
  );
  assert.deepEqual(result.allowed, []);
  assert.deepEqual(result.stale, []);
});

test("every affected node is reported with its own target", () => {
  const result = triageViolations(
    [violation("link-name", "serious", "a.first", "a.second")],
    [],
    { path: "/en", project: "desktop-dark" },
  );
  assert.deepEqual(
    result.blocking.map((finding) => finding.target),
    ["a.first", "a.second"],
  );
});

test("an allowlisted finding is accepted only on its rule, target and path", () => {
  const findings = [
    violation("color-contrast", "serious", ".hero"),
    violation("color-contrast", "serious", ".footer"),
  ];
  const onPath = triageViolations(findings, [entry()], {
    path: "/fr",
    project: "desktop-light",
  });
  assert.deepEqual(
    onPath.allowed.map((finding) => finding.target),
    [".hero"],
  );
  assert.deepEqual(
    onPath.blocking.map((finding) => finding.target),
    [".footer"],
  );

  const otherPath = triageViolations(findings, [entry()], {
    path: "/en",
    project: "desktop-light",
  });
  assert.equal(otherPath.allowed.length, 0);
  assert.equal(otherPath.blocking.length, 2);
});

test("an allowlist entry limited to some projects ignores the others", () => {
  const scoped = entry({ projects: ["desktop-dark"] });
  const findings = [violation("color-contrast", "serious", ".hero")];
  const light = triageViolations(findings, [scoped], {
    path: "/fr",
    project: "desktop-light",
  });
  assert.equal(light.blocking.length, 1);
  assert.deepEqual(light.stale, []);

  const dark = triageViolations(findings, [scoped], {
    path: "/fr",
    project: "desktop-dark",
  });
  assert.equal(dark.allowed.length, 1);
});

test("an applicable allowlist entry that no longer matches is reported as stale", () => {
  const unused = entry({ target: ".removed-widget" });
  const result = triageViolations([], [unused, entry({ path: "/en" })], {
    path: "/fr",
    project: "mobile-light",
  });
  assert.deepEqual(result.stale, [unused]);
});

test("the allowlist must document a reason and a tracking issue for each entry", () => {
  assert.deepEqual(parseAllowlist("[]"), []);
  assert.deepEqual(parseAllowlist(JSON.stringify([entry()])), [entry()]);
  assert.throws(
    () => parseAllowlist(JSON.stringify([entry({ reason: " " })])),
    /reason/,
  );
  assert.throws(
    () => parseAllowlist(JSON.stringify([entry({ issue: "" })])),
    /issue/,
  );
  assert.throws(
    () => parseAllowlist(JSON.stringify([{ ...entry(), path: undefined }])),
    /path/,
  );
  assert.throws(() => parseAllowlist("{}"), /array/);
});
