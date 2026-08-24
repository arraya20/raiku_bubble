import assert from "node:assert/strict";
import test from "node:test";

import { handleListLeaderboard, handleSubmitRun, validateRunPayload } from "../server/leaderboard-api.js";

const validRun = {
  runId: "5a6a88fc-0ec8-4e31-8f16-72b452fb1f52",
  username: "Nova_42",
  score: 12500,
  highestStage: 6,
  bestCombo: 4,
  outcome: "gameover",
  completedAt: "2026-08-24T01:00:00.000Z",
};

function createDb({ changes = 1, results = [], fail = false } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const call = { sql, bindings: [] };
      calls.push(call);
      return {
        bind(...bindings) {
          call.bindings = bindings;
          return this;
        },
        async run() {
          if (fail) throw new Error("private database failure");
          return { success: true, meta: { changes } };
        },
        async all() {
          if (fail) throw new Error("private database failure");
          return { success: true, results };
        },
      };
    },
  };
}

test("validateRunPayload accepts only the public run contract", () => {
  assert.deepEqual(validateRunPayload(validRun), { valid: true, data: validRun });
  assert.equal(validateRunPayload({ ...validRun, username: "<script>" }).valid, false);
  assert.equal(validateRunPayload({ ...validRun, score: 10_000_001 }).valid, false);
  assert.equal(validateRunPayload({ ...validRun, highestStage: 11 }).valid, false);
  assert.equal(validateRunPayload({ ...validRun, outcome: "admin" }).valid, false);
});

test("handleSubmitRun binds validated values and creates one idempotent run", async () => {
  const db = createDb();
  const request = new Request("https://bubble.example/api/leaderboard/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(validRun),
  });

  const response = await handleSubmitRun({ request, env: { DB: db }, now: () => new Date("2026-08-24T02:00:00.000Z") });

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { data: { runId: validRun.runId, status: "created" } });
  assert.match(db.calls[0].sql, /ON CONFLICT\s*\(run_id\)\s*DO NOTHING/i);
  assert.deepEqual(db.calls[0].bindings, [
    validRun.runId,
    validRun.username,
    "nova_42",
    validRun.score,
    validRun.highestStage,
    validRun.bestCombo,
    validRun.outcome,
    "2026-08-24T02:00:00.000Z",
  ]);
});

test("handleSubmitRun treats an existing runId as a successful duplicate", async () => {
  const db = createDb({ changes: 0 });
  const response = await handleSubmitRun({
    request: new Request("https://bubble.example/api/leaderboard/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validRun),
    }),
    env: { DB: db },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { runId: validRun.runId, status: "duplicate" } });
});

test("handleSubmitRun rejects oversized or invalid requests before touching D1", async () => {
  const db = createDb();
  const oversized = await handleSubmitRun({
    request: new Request("https://bubble.example/api/leaderboard/runs", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": "3000" },
      body: JSON.stringify(validRun),
    }),
    env: { DB: db },
  });
  const invalid = await handleSubmitRun({
    request: new Request("https://bubble.example/api/leaderboard/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...validRun, username: "no spaces allowed" }),
    }),
    env: { DB: db },
  });

  assert.equal(oversized.status, 413);
  assert.equal(invalid.status, 422);
  assert.equal(db.calls.length, 0);
});

test("handleListLeaderboard validates filters and returns ranked public rows", async () => {
  const db = createDb({
    results: [
      { username: "Nova_42", score: 12500, highestStage: 6, bestCombo: 4, outcome: "gameover", completedAt: "2026-08-24T02:00:00.000Z" },
      { username: "Mira", score: 9000, highestStage: 4, bestCombo: 3, outcome: "gameover", completedAt: "2026-08-24T03:00:00.000Z" },
    ],
  });
  const response = await handleListLeaderboard({
    request: new Request("https://bubble.example/api/leaderboard?period=daily&limit=2"),
    env: { DB: db },
    now: () => new Date("2026-08-24T12:00:00.000Z"),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    data: {
      period: "daily",
      entries: [
        { rank: 1, username: "Nova_42", score: 12500, highestStage: 6, bestCombo: 4, outcome: "gameover", completedAt: "2026-08-24T02:00:00.000Z" },
        { rank: 2, username: "Mira", score: 9000, highestStage: 4, bestCombo: 3, outcome: "gameover", completedAt: "2026-08-24T03:00:00.000Z" },
      ],
    },
  });
  assert.match(db.calls[0].sql, /ROW_NUMBER\(\) OVER \(PARTITION BY username_key/i);
  assert.deepEqual(db.calls[0].bindings, ["2026-08-24T00:00:00.000Z", 2]);
});

test("handlers return stable public errors without leaking database details", async () => {
  const messages = [];
  const response = await handleListLeaderboard({
    request: new Request("https://bubble.example/api/leaderboard?period=allTime"),
    env: { DB: createDb({ fail: true }) },
    logger: { error: (message) => messages.push(message) },
  });

  assert.equal(response.status, 500);
  const body = await response.json();
  assert.deepEqual(body, { error: { code: "INTERNAL_ERROR", message: "Leaderboard service unavailable" } });
  assert.equal(JSON.stringify(body).includes("private database failure"), false);
  assert.equal(messages.length, 1);
});
