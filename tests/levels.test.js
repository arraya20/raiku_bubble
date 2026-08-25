import assert from "node:assert/strict";
import test from "node:test";

import { AVATAR_PROFILES, LEVELS } from "../src/levels.js";

test("defines ten sequential levels with progressively shorter timers", () => {
  assert.equal(LEVELS.length, 10);
  assert.deepEqual(
    LEVELS.map((level) => level.id),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );
  assert.deepEqual(
    LEVELS.map((level) => level.timeLimit),
    [90, 85, 80, 75, 70, 65, 60, 55, 50, 45],
  );
});

test("each level requires every bubble to be cleared", () => {
  for (const level of LEVELS) {
    assert.equal(level.objective.type, "clearAll");
    assert.equal("dropEvery" in level, false);
    assert.ok(level.avatarPool.length >= 3);
    assert.ok(level.rows >= 3);
  }
});

test("every playable avatar maps to a local member artwork asset", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(AVATAR_PROFILES).map(([id, profile]) => [id, profile.imageSrc])),
    {
      nova: "./assets/avatars/nova.jpg?v=server-authority-1",
      kai: "./assets/avatars/kai.jpg?v=server-authority-1",
      mira: "./assets/avatars/mira.jpg?v=server-authority-1",
      zen: "./assets/avatars/zen.jpg?v=server-authority-1",
      luma: "./assets/avatars/luma.jpg?v=server-authority-1",
    },
  );
});

test("Kai uses the Fanta pink identity color instead of dark green", () => {
  assert.equal(AVATAR_PROFILES.kai.accent, "#ff2f92");
});

test("Zen and Luma use purple and light-blue identity colors", () => {
  assert.equal(AVATAR_PROFILES.zen.accent, "#8e7dff");
  assert.equal(AVATAR_PROFILES.luma.accent, "#69e9ff");
});
