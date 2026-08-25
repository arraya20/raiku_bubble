import assert from "node:assert/strict";
import test from "node:test";

import { createLeaderboardService, createRunSubmission } from "../src/leaderboard.js";

const CHALLENGE = {
  runId: "5a6a88fc-0ec8-4e31-8f16-72b452fb1f52",
  token: "signed.payload",
  engineVersion: 1,
  seed: 20260825,
  issuedAt: "2026-08-25T00:00:00.000Z",
  expiresAt: "2026-08-25T01:00:00.000Z",
};

test("createRunSubmission contains only identity, challenge, and actions", () => {
  assert.deepEqual(
    createRunSubmission({
      username: "Nova_42",
      token: "signed.payload",
      actions: [{ type: "timeout" }],
    }),
    {
      username: "Nova_42",
      token: "signed.payload",
      actions: [{ type: "timeout" }],
    },
  );
});

test("remote leaderboard service starts a server-issued run challenge", async () => {
  const calls = [];
  const service = createLeaderboardService({
    fetcher: async (...args) => {
      calls.push(args);
      return Response.json({ data: CHALLENGE }, { status: 201 });
    },
  });

  assert.deepEqual(await service.start(), CHALLENGE);
  assert.equal(calls[0][0], "/api/leaderboard/runs/start");
  assert.equal(calls[0][1].method, "POST");
});

test("remote leaderboard service submits action transcripts without client score", async () => {
  const calls = [];
  const service = createLeaderboardService({
    fetcher: async (...args) => {
      calls.push(args);
      return Response.json({
        data: {
          runId: CHALLENGE.runId,
          status: "created",
          verified: true,
          score: 0,
          highestStage: 1,
          bestCombo: 1,
          outcome: "gameover",
        },
      }, { status: 201 });
    },
  });
  const submission = createRunSubmission({
    username: "Nova_42",
    token: CHALLENGE.token,
    actions: [{ type: "timeout" }],
  });

  const result = await service.submit(submission);

  assert.equal(result.verified, true);
  assert.equal(calls[0][0], "/api/leaderboard/runs");
  assert.deepEqual(JSON.parse(calls[0][1].body), submission);
  assert.equal("score" in JSON.parse(calls[0][1].body), false);
});

test("remote leaderboard service returns only explicitly verified rankings", async () => {
  const service = createLeaderboardService({
    fetcher: async () => Response.json({
      data: {
        period: "daily",
        source: "verified",
        entries: [{ rank: 1, username: "Mira_7", score: 9000, highestStage: 4, bestCombo: 3, outcome: "gameover", completedAt: "2026-08-25T03:00:00.000Z" }],
      },
    }),
  });

  assert.deepEqual(await service.list({ period: "daily", limit: 8 }), {
    source: "verified",
    entries: [{ rank: 1, username: "Mira_7", score: 9000, highestStage: 4, bestCombo: 3, outcome: "gameover", completedAt: "2026-08-25T03:00:00.000Z" }],
  });
});

test("remote leaderboard service loads a verified personal best", async () => {
  const service = createLeaderboardService({
    fetcher: async (url) => {
      assert.equal(url, "/api/leaderboard/best?username=Nova_42");
      return Response.json({ data: { source: "verified", username: "Nova_42", score: 48250 } });
    },
  });

  assert.equal(await service.best("Nova_42"), 48250);
});

test("remote leaderboard service rejects untrusted or unverified response shapes", async () => {
  const service = createLeaderboardService({
    fetcher: async () => Response.json({
      data: { period: "daily", source: "demo", entries: [{ rank: 1, username: "Mira_7", score: 9 }] },
    }),
  });

  await assert.rejects(() => service.list({ period: "daily", limit: 8 }), /Invalid leaderboard response/);
});
