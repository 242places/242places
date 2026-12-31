import { appendFileSync, readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import {
  describeFinding,
  parseAllowlist,
  triageViolations,
  type Triage,
} from "./axe-policy.ts";

/** Bacongo: the same checked-in stable place ID as tests/site.test.mjs. */
const PLACE_ID = "05d80510-ca0a-4fee-ae4f-44f17e3a8173";
const LOCALES = ["fr", "en"] as const;
const PAGES = [
  "",
  "/congo",
  "/project",
  "/explore?q=Bacongo&resource=arrondissements",
  `/places/${PLACE_ID}`,
  `/explore?mode=pois&parent=${PLACE_ID}`,
];
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const allowlist = parseAllowlist(
  readFileSync(new URL("./allowlist.json", import.meta.url), "utf8"),
);

for (const locale of LOCALES) {
  for (const page of PAGES) {
    const path = `/${locale}${page}`;
    test(`${path} has no serious or critical accessibility violation`, async ({
      page: browserPage,
    }, testInfo) => {
      const violations = await scan(browserPage, path);
      const result = triageViolations(violations, allowlist, {
        path,
        project: testInfo.project.name,
      });
      await record(testInfo, path, result);
      expect(result.stale, "stale allowlist entries").toEqual([]);
      expect(result.blocking.map(describeFinding)).toEqual([]);
    });
  }
}

async function scan(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: "networkidle" });
  expect(response?.status(), `HTTP status of ${path}`).toBe(200);
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    .analyze();
  return violations;
}

/** Keep advisory findings visible without failing the job. */
async function record(testInfo: TestInfo, path: string, result: Triage) {
  await testInfo.attach("axe-triage.json", {
    body: JSON.stringify(result, null, 2),
    contentType: "application/json",
  });
  for (const finding of result.advisory) {
    testInfo.annotations.push({
      type: "advisory",
      description: describeFinding(finding),
    });
  }
  writeStepSummary(`${testInfo.project.name} ${path}`, result);
}

function writeStepSummary(title: string, result: Triage) {
  const summary = process.env.GITHUB_STEP_SUMMARY;
  const findings = [...result.blocking, ...result.advisory];
  if (!summary || findings.length === 0) return;
  const lines = findings.map((finding) => `- ${describeFinding(finding)}`);
  appendFileSync(summary, `#### ${title}\n\n${lines.join("\n")}\n\n`);
}
