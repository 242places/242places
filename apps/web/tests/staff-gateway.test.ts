import assert from "node:assert/strict";
import { test } from "node:test";
import { staffGatewayTarget } from "../src/lib/staff-gateway.ts";

const env = { STAFF_GATEWAY: "1", API_INTERNAL_ORIGIN: "http://127.0.0.1:3001" };

test("the staff gateway is off by default, even with an API origin", () => {
  for (const path of ["/staff", "/staff/session", "/staff/auth/callback"]) {
    assert.equal(staffGatewayTarget(path, "", { API_INTERNAL_ORIGIN: env.API_INTERNAL_ORIGIN }), undefined, path);
    assert.equal(staffGatewayTarget(path, "", { ...env, STAFF_GATEWAY: "true" }), undefined, path);
  }
});

test("only staff paths are forwarded once the gateway is enabled", () => {
  for (const path of ["/", "/fr", "/staffish", "/v1/communes"]) {
    assert.equal(staffGatewayTarget(path, "", env), undefined, path);
  }
});

test("an enabled gateway keeps the path and query on the internal API origin", () => {
  assert.deepEqual(staffGatewayTarget("/staff/auth/callback", "?code=abc&state=xyz", env),
    { target: "http://127.0.0.1:3001/staff/auth/callback?code=abc&state=xyz" });
  assert.deepEqual(staffGatewayTarget("/staff/records/communes/00000000-0000-4000-8000-000000000001/publish", "", env),
    { target: "http://127.0.0.1:3001/staff/records/communes/00000000-0000-4000-8000-000000000001/publish" });
  assert.deepEqual(staffGatewayTarget("/staff", "", env), { target: "http://127.0.0.1:3001/staff" });
});

test("an enabled gateway without a usable origin answers 503 instead of guessing", () => {
  assert.deepEqual(staffGatewayTarget("/staff/session", "", { STAFF_GATEWAY: "1" }), { status: 503 });
  assert.deepEqual(staffGatewayTarget("/staff/session", "", { STAFF_GATEWAY: "1", API_INTERNAL_ORIGIN: "not a url" }), { status: 503 });
});
