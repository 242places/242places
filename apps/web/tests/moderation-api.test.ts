import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ModerationError, recordDecision, safeSourceUrl,
} from "../src/components/moderation/api.ts";

test("only explicit http or https source links are clickable", () => {
  assert.equal(safeSourceUrl("https://example.org/geography"), "https://example.org/geography");
  assert.equal(safeSourceUrl("Journal officiel, page 12"), undefined);
  assert.equal(safeSourceUrl("javascript:alert(1)"), undefined);
  assert.equal(safeSourceUrl("https://test:secret@example.org"), undefined);
  assert.equal(safeSourceUrl("//example.org/geography"), undefined);
});

test("a decision forwards protection and concurrency fields and reports an HTTP conflict", async (context) => {
  const fetch = context.mock.method(globalThis, "fetch", async () =>
    new Response(null, { status: 409 }),
  );
  const decision = { decision: "approve", reason: "Checked", revision: 5, requestId: "request-id" } as const;
  await assert.rejects(
    recordDecision("entry", decision, "csrf-token"),
    (error: unknown) => error instanceof ModerationError && error.status === 409,
  );
  const [path, options] = fetch.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.equal(path, "/staff/contributions/entry/decision");
  assert.equal(options.method, "POST");
  assert.equal(options.cache, "no-store");
  assert.equal(new Headers(options.headers).get("x-242places-csrf"), "csrf-token");
  assert.deepEqual(JSON.parse(String(options.body)), decision);
});
