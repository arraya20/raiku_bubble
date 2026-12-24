import test from "node:test";
import assert from "node:assert/strict";
import { forget, remember } from "../server/board-cache.js";

const request = new Request("https://game.example/api/leaderboard?period=daily");

function createCache() {
  const items = new Map();
  return {
    items,
    match: async (key) => items.get(key)?.clone(),
    put: async (key, response) => { items.set(key, response); },
    delete: async (key) => items.delete(key),
  };
}

test("a board is read once and then answered from the cache for half a minute", async () => {
  const cache = createCache();
  let reads = 0;
  const load = async () => { reads += 1; return [{ username: "Ryku", score: reads }]; };
  assert.deepEqual(await remember({ request, name: "daily", cache }, load), [{ username: "Ryku", score: 1 }]);
  assert.deepEqual(await remember({ request, name: "daily", cache }, load), [{ username: "Ryku", score: 1 }]);
  assert.equal(reads, 1);
  assert.equal([...cache.items.values()][0].headers.get("cache-control"), "public, s-maxage=30");
  await remember({ request, name: "all", cache }, load);
  assert.equal(reads, 2);
});

test("a stored run clears the named boards only", async () => {
  const cache = createCache();
  for (const name of ["daily", "all", "other"]) await remember({ request, name, cache }, async () => []);
  await forget({ request, names: ["daily", "all"], cache });
  assert.deepEqual([...cache.items.keys()], ["https://game.example/__board/other"]);
});

test("a missing or failing cache never breaks the board", async () => {
  const broken = async () => { throw new Error("cache down"); };
  const cache = { match: broken, put: broken, delete: broken };
  assert.deepEqual(await remember({ request, name: "daily", cache }, async () => [1]), [1]);
  assert.deepEqual(await remember({ request, name: "daily", cache: null }, async () => [1]), [1]);
  await forget({ request, names: ["daily"], cache });
  await forget({ request, names: ["daily"], cache: null });
});

test("a failed database read is not cached", async () => {
  const cache = createCache();
  await assert.rejects(remember({ request, name: "daily", cache }, async () => { throw new Error("D1"); }));
  assert.equal(cache.items.size, 0);
});
