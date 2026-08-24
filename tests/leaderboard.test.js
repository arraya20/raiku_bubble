import assert from "node:assert/strict";
import test from "node:test";

import { createRunRecord } from "../src/leaderboard.js";

test("createRunRecord produces the live leaderboard contract for an ended run", () => {
  assert.deepEqual(
    createRunRecord({
      username: "Nova_42",
      score: 12500,
      highestStage: 6,
      bestCombo: 4,
      outcome: "gameover",
      completedAt: "2026-08-24T01:00:00.000Z",
    }),
    {
      username: "Nova_42",
      score: 12500,
      highestStage: 6,
      bestCombo: 4,
      outcome: "gameover",
      completedAt: "2026-08-24T01:00:00.000Z",
    },
  );
});
