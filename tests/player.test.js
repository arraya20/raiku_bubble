import assert from "node:assert/strict";
import test from "node:test";

import {
  createRandomUsername,
  loadStoredUsername,
  saveUsername,
  validateUsername,
} from "../src/player.js";

test("validateUsername accepts 3–16 letter, number, and underscore names", () => {
  assert.deepEqual(validateUsername("Nova_42"), { valid: true, value: "Nova_42" });
  assert.equal(validateUsername("ab").valid, false);
  assert.equal(validateUsername("name with space").valid, false);
  assert.equal(validateUsername("name!").valid, false);
});

test("createRandomUsername always creates a valid operator username", () => {
  const username = createRandomUsername(() => 0);

  assert.equal(username, "Jungle_Nova_10");
  assert.equal(validateUsername(username).valid, true);
});

test("stored usernames are recovered safely and invalid values are ignored", () => {
  const storage = new Map([["raiku-bubble.username", "Kai_77"]]);
  const adapter = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };

  assert.equal(loadStoredUsername(adapter), "Kai_77");
  assert.equal(saveUsername("Mira_08", adapter), true);
  assert.equal(storage.get("raiku-bubble.username"), "Mira_08");
  storage.set("raiku-bubble.username", "invalid name");
  assert.equal(loadStoredUsername(adapter), "");
});
