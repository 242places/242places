import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createPublishedEditionReader } from "../src/lib/published-edition-reader.ts";

test("the web reader shares concurrent reads and revalidates its verified edition without reloading the body", async () => {
  const digest = (body: string) => createHash("sha256").update(body).digest("hex");
  const token = "f".repeat(64);
  let active = "edition-a";
  let requests = 0;
  let bodies = 0;
  let corrupt = false;
  const get = createPublishedEditionReader("http://api.test", token, digest, async (url, options) => {
    requests++;
    assert.equal(String(url), "http://api.test/internal/edition");
    assert.equal(options?.redirect, "error");
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("authorization"), "Bearer " + token);
    const body = JSON.stringify({ metadata: { datasetVersion: active } });
    const sha = digest(body);
    const etag = `"${sha}"`;
    if (headers.get("if-none-match") === etag) return new Response(null, { status: 304 });
    bodies++;
    return new Response(corrupt ? "{}" : body, {
      headers: { etag, "x-242places-edition": active, "x-content-sha256": sha },
    });
  });
  const [first, shared] = await Promise.all([get(), get()]);
  assert.equal(first, shared);
  assert.equal(first.metadata.datasetVersion, "edition-a");
  assert.equal(requests, 1);
  assert.equal(await get(), first);
  assert.equal(bodies, 1);
  active = "edition-b";
  corrupt = true;
  await assert.rejects(get(), /integrity/);
  corrupt = false;
  assert.equal((await get()).metadata.datasetVersion, "edition-b");
  active = "edition-a";
  assert.equal((await get()).metadata.datasetVersion, "edition-a");
});
