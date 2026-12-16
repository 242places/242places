import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";

test("the site proxy enables the staff gateway without changing public CSP", t => {
  const previous = { STAFF_GATEWAY: process.env.STAFF_GATEWAY, API_INTERNAL_ORIGIN: process.env.API_INTERNAL_ORIGIN };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const staff = new NextRequest("http://example.test/staff/session?test=1");
  delete process.env.STAFF_GATEWAY;
  delete process.env.API_INTERNAL_ORIGIN;
  assert.equal(proxy(staff).headers.get("x-middleware-rewrite"), null);

  process.env.STAFF_GATEWAY = "1";
  assert.equal(proxy(staff).status, 503);
  process.env.API_INTERNAL_ORIGIN = "http://127.0.0.1:3001";
  const response = proxy(staff);
  assert.equal(response.headers.get("x-middleware-rewrite"), "http://127.0.0.1:3001/staff/session?test=1");
  assert.equal(response.headers.get("cache-control"), "no-store");

  const publicPage = proxy(new NextRequest("http://example.test/fr"));
  assert.match(publicPage.headers.get("content-security-policy") ?? "", /'nonce-/);
});
