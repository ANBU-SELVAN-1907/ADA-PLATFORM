import test from "node:test";
import assert from "node:assert/strict";
import { paced } from "../lib/pacing.mjs";
test("rate limits back off, resume only the unfinished job and pace subsequent work", async () => {
  let t = 0;
  const seen = [];
  const invoke = paced({
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
    wait() {},
    send: async (id) => {
      seen.push([id, t]);
      if (seen.length === 2) throw Object.assign(Error(), { status: 429 });
      return id;
    },
  });
  for (let i = 0; i < 5; i++) assert.equal(await invoke(i), i);
  assert.deepEqual(seen, [
    [0, 0],
    [1, 0],
    [1, 62000],
    [2, 62000],
    [3, 62000],
    [4, 123500],
  ]);
});
test("persistent quota failure stops for user action, other errors never retry", async () => {
  for (const status of [429, 401, 403, 500]) {
    let t = 0,
      count = 0;
    const invoke = paced({
      now: () => t,
      sleep: async (ms) => {
        t += ms;
      },
      wait() {},
      send: async () => {
        count++;
        throw Object.assign(Error(), { status });
      },
    });
    await assert.rejects(invoke);
    assert.equal(count, status === 429 ? 3 : 1);
  }
});
