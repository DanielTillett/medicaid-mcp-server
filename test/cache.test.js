const { test } = require("node:test");
const assert = require("node:assert/strict");
const { cache } = require("../build/cache-manager.js");

test("overlapping misses share one load and a failure permits a fresh load", async () => {
  let calls = 0;
  const load = async () => [++calls];
  const rows = await Promise.all([
    cache.get("key", load),
    cache.get("key", load),
  ]);
  assert.deepEqual(rows, [[1], [1]]);
  await assert.rejects(
    cache.get("other", async () => {
      throw Error("offline");
    }),
  );
  assert.deepEqual(await cache.get("other", load), [2]);
});

test("cancelling the first subscriber leaves the shared download running", async () => {
  const { callers } = require("../build/cache-manager.js");
  const caller = new AbortController();
  const gate = Promise.withResolvers();
  const first = callers.run(caller.signal, () =>
    cache.get("shared", () => gate.promise),
  );
  const second = cache.get("shared", () => assert.fail("second download"));
  caller.abort();
  await assert.rejects(first, { name: "AbortError" });
  gate.resolve(["ok"]);
  assert.deepEqual(await second, ["ok"]);
});
