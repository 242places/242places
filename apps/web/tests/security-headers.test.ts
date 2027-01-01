import assert from "node:assert/strict";
import { test } from "node:test";
import { contentSecurityPolicy } from "../src/lib/security-headers.ts";
import nextConfig from "../next.config.ts";

test("site CSP binds inline scripts to a nonce and forbids inline execution", () => {
  const policy = contentSecurityPolicy("test-nonce");
  const scriptSrc = policy
    .split("; ")
    .find((directive) => directive.startsWith("script-src"));
  assert.equal(scriptSrc, "script-src 'self' 'nonce-test-nonce'");
  assert.doesNotMatch(scriptSrc ?? "", /'unsafe-inline'/);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /base-uri 'self'/);
  assert.match(policy, /frame-ancestors 'none'/);
});

test("development adds eval for bundler reloads without allowing inline scripts", () => {
  const scriptSrc = contentSecurityPolicy("test-nonce", true)
    .split("; ")
    .find((directive) => directive.startsWith("script-src"));
  assert.match(scriptSrc ?? "", /'unsafe-eval'/);
  assert.doesNotMatch(scriptSrc ?? "", /'unsafe-inline'/);
});

test("site config sends host-scoped HSTS and disables unused features", async () => {
  const groups = await nextConfig.headers!();
  const headers = new Map(
    groups.flatMap((group) =>
      group.headers.map((header) => [header.key, header.value]),
    ),
  );
  assert.equal(headers.get("Strict-Transport-Security"), "max-age=300");
  assert.doesNotMatch(
    headers.get("Strict-Transport-Security") ?? "",
    /includeSubDomains|preload/,
  );
  assert.equal(
    headers.get("Permissions-Policy"),
    "camera=(), microphone=(), geolocation=(self), payment=(), usb=()",
  );
});

test("only admin and contribution pages can load OpenStreetMap tile images", () => {
  for (const path of ["/fr/admin", "/en/admin/", "/fr/contribute", "/en/contribute/"]) {
    assert.ok(contentSecurityPolicy("nonce", false, path).split("; ").includes(
      "img-src 'self' data: blob: https://tile.openstreetmap.org",
    ));
  }
  for (const path of ["/fr", "/fr/admin/login", "/en/administrator", "/fr/contribute/status"]) {
    assert.doesNotMatch(contentSecurityPolicy("nonce", false, path), /openstreetmap/);
  }
});
