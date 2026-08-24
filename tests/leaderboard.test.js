import assert from "node:assert/strict";
import test from "node:test";

import { createLeaderboardService, createRunRecord } from "../src/leaderboard.js";

test("createRunRecord produces the live leaderboard contract for an ended run", () => {
  assert.deepEqual(
    createRunRecord({
      username: "Nova_42",
      runId: "5a6a88fc-0ec8-4e31-8f16-72b452fb1f52",
      score: 12500,
      highestStage: 6,
      bestCombo: 4,
      outcome: "gameover",
      completedAt: "2026-08-24T01:00:00.000Z",
    }),
    {
      runId: "5a6a88fc-0ec8-4e31-8f16-72b452fb1f52",
      username: "Nova_42",
      score: 12500,
      highestStage: 6,
      bestCombo: 4,
      outcome: "gameover",
      completedAt: "2026-08-24T01:00:00.000Z",
    },
  );
});

test("remote leaderboard service submits ended runs to the same-origin API", async () => {
  const calls = [];
  const service = createLeaderboardService({
    fetcher: async (...args) => {
      calls.push(args);
      return Response.json({ data: { runId: "run-id", status: "created" } }, { status: 201 });
    },
  });
  const record = { runId: "run-id", username: "Nova_42", score: 100, highestStage: 1, bestCombo: 2, outcome: "gameover", completedAt: "2026-08-24T01:00:00.000Z" };

  assert.deepEqual(await service.submit(record), { runId: "run-id", status: "created" });
  assert.equal(calls[0][0], "/api/leaderboard/runs");
  assert.equal(calls[0][1].method, "POST");
  assert.deepEqual(JSON.parse(calls[0][1].body), record);
});

test("remote leaderboard service returns validated daily and all-time entries", async () => {
  const calls = [];
  const service = createLeaderboardService({
    fetcher: async (url) => {
      calls.push(url);
      return Response.json({
        data: {
          period: "daily",
          entries: [{ rank: 1, username: "Mira_7", score: 9000, highestStage: 4, bestCombo: 3, outcome: "gameover", completedAt: "2026-08-24T03:00:00.000Z" }],
        },
      });
    },
  });

  assert.deepEqual(await service.list({ period: "daily", limit: 8 }), [
    { rank: 1, username: "Mira_7", score: 9000, highestStage: 4, bestCombo: 3, outcome: "gameover", completedAt: "2026-08-24T03:00:00.000Z" },
  ]);
  assert.equal(calls[0], "/api/leaderboard?period=daily&limit=8");
});

test("remote leaderboard service rejects untrusted ranking response shapes", async () => {
  const service = createLeaderboardService({
    fetcher: async () => Response.json({ data: { period: "daily", entries: [{ rank: 1, username: "<img>", score: 9 }] } }),
  });

  await assert.rejects(() => service.list({ period: "daily", limit: 8 }), /Invalid leaderboard response/);
});
