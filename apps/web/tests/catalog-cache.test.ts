import assert from "node:assert/strict";
import { test } from "node:test";
import { createCatalogCache } from "../src/lib/catalog-cache.ts";

test("a rejected load is evicted and the next call retries", async () => {
  let calls = 0;
  const catalog = createCatalogCache(async () => {
    calls += 1;
    if (calls === 1) throw new Error("transient");
    return { id: calls };
  });

  await assert.rejects(catalog(), /transient/);
  assert.deepEqual(await catalog(), { id: 2 });
  assert.equal(calls, 2);
});

test("a synchronous load failure is also evicted", async () => {
  let calls = 0;
  const catalog = createCatalogCache(() => {
    calls += 1;
    if (calls === 1) throw new Error("sync failure");
    return Promise.resolve({ id: calls });
  });

  await assert.rejects(catalog(), /sync failure/);
  assert.deepEqual(await catalog(), { id: 2 });
});

test("concurrent first calls share one load", async () => {
  let calls = 0;
  let release!: (value: { id: number }) => void;
  const catalog = createCatalogCache(
    () =>
      new Promise<{ id: number }>((resolve) => {
        calls += 1;
        release = resolve;
      }),
  );

  const first = catalog();
  const second = catalog();
  assert.equal(calls, 1);

  release({ id: 7 });
  assert.deepEqual(await first, { id: 7 });
  assert.deepEqual(await second, { id: 7 });
  assert.equal(calls, 1);
});

test("concurrent callers share one rejection and one retry", async () => {
  let calls = 0;
  const catalog = createCatalogCache(async () => {
    calls += 1;
    if (calls === 1) throw new Error("shared failure");
    return { id: calls };
  });

  const first = catalog();
  const second = catalog();
  await assert.rejects(first, /shared failure/);
  await assert.rejects(second, /shared failure/);
  assert.equal(calls, 1);

  assert.deepEqual(await catalog(), { id: 2 });
  assert.equal(calls, 2);
});

test("a resolved load stays cached", async () => {
  let calls = 0;
  const catalog = createCatalogCache(async () => {
    calls += 1;
    return { id: 1 };
  });

  assert.deepEqual(await catalog(), { id: 1 });
  assert.deepEqual(await catalog(), { id: 1 });
  assert.equal(calls, 1);
});
