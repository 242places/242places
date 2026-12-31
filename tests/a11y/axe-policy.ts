/**
 * Accessibility policy for the public site scan (#71).
 *
 * Serious and critical axe violations fail CI. Lower impacts are reported as
 * advisory. A documented allowlist can accept a known finding on one page, and
 * an entry that no longer matches anything fails so the list cannot go stale.
 */

/** axe impacts that fail the accessibility job. */
export const BLOCKING_IMPACTS: ReadonlySet<string> = new Set([
  "serious",
  "critical",
]);

/** The subset of an axe-core result this policy reads. */
export type AxeViolation = {
  id: string;
  impact?: string | null;
  help: string;
  helpUrl: string;
  nodes: ReadonlyArray<{ target: ReadonlyArray<string | ReadonlyArray<string>> }>;
};

/** One accepted finding. `projects` limits it to some Playwright projects. */
export type AllowlistEntry = {
  rule: string;
  target: string;
  path: string;
  reason: string;
  issue: string;
  projects?: string[];
};

/** One violation on one DOM node. */
export type Finding = {
  rule: string;
  impact: string;
  target: string;
  help: string;
  helpUrl: string;
};

/** Where a scan ran: the page path and the Playwright project name. */
export type ScanScope = { path: string; project: string };

export type Triage = {
  blocking: Finding[];
  advisory: Finding[];
  allowed: Finding[];
  stale: AllowlistEntry[];
};

const REQUIRED_FIELDS = ["rule", "target", "path", "reason", "issue"] as const;

/** Parse and validate the allowlist file. Every entry must be documented. */
export function parseAllowlist(text: string): AllowlistEntry[] {
  const entries: unknown = JSON.parse(text);
  if (!Array.isArray(entries)) {
    throw new Error("The accessibility allowlist must be a JSON array");
  }
  entries.forEach(assertEntry);
  return entries as AllowlistEntry[];
}

function assertEntry(entry: Record<string, unknown>, index: number): void {
  for (const field of REQUIRED_FIELDS) {
    const value = entry?.[field];
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`Allowlist entry ${index} needs a non-empty "${field}"`);
    }
  }
}

/** Split axe violations into blocking, advisory and allowlisted findings. */
export function triageViolations(
  violations: ReadonlyArray<AxeViolation>,
  allowlist: ReadonlyArray<AllowlistEntry>,
  scope: ScanScope,
): Triage {
  const entries = allowlist.filter((entry) => appliesTo(entry, scope));
  const used = new Set<AllowlistEntry>();
  const result: Triage = { blocking: [], advisory: [], allowed: [], stale: [] };
  for (const finding of violations.flatMap(toFindings)) {
    const match = entries.find((entry) => matches(entry, finding));
    if (match) used.add(match);
    bucketFor(result, finding, Boolean(match)).push(finding);
  }
  result.stale = entries.filter((entry) => !used.has(entry));
  return result;
}

function toFindings(violation: AxeViolation): Finding[] {
  return violation.nodes.map((node) => ({
    rule: violation.id,
    impact: violation.impact ?? "unknown",
    target: node.target.flat().join(" "),
    help: violation.help,
    helpUrl: violation.helpUrl,
  }));
}

function appliesTo(entry: AllowlistEntry, scope: ScanScope): boolean {
  return (
    entry.path === scope.path &&
    (entry.projects === undefined || entry.projects.includes(scope.project))
  );
}

function matches(entry: AllowlistEntry, finding: Finding): boolean {
  return entry.rule === finding.rule && entry.target === finding.target;
}

function bucketFor(result: Triage, finding: Finding, allowed: boolean): Finding[] {
  if (allowed) return result.allowed;
  return BLOCKING_IMPACTS.has(finding.impact) ? result.blocking : result.advisory;
}

/** One readable line per finding, for test failures and CI summaries. */
export function describeFinding(finding: Finding): string {
  return `[${finding.impact}] ${finding.rule} at "${finding.target}": ${finding.help} (${finding.helpUrl})`;
}
