import assert from "node:assert/strict";
import test from "node:test";

import {
  handleBestScore,
  handleListLeaderboard,
  handleStartRun,
  handleSubmitRun,
  validateRunPayload,
} from "../server/leaderboard-api.js";

const RUN_ID = "5a6a88fc-0ec8-4e31-8f16-72b452fb1f52";
const RUN_SECRET = "test-only-run-signing-secret-with-32-bytes";
const ACTIONS = [
  { type: "timeout" },
  { type: "timeout" },
  { type: "timeout" },
];

function createDb({ changes = 1, results = [], first = null, fail = false } = {}) {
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
        async first() {
          if (fail) throw new Error("private database failure");
          return first;
        },
      };
    },
  };
}

async function issueRun(overrides = {}) {
  const response = await handleStartRun({
    request: new Request("https://bubble.example/api/leaderboard/runs/start", { method: "POST" }),
    env: { RUN_SIGNING_SECRET: RUN_SECRET },
    now: () => new Date("2026-08-25T00:00:00.000Z"),
    randomUUID: () => RUN_ID,
    randomSeed: () => 20260825,
    ...overrides,
  });
  assert.equal(response.status, 201);
  return (await response.json()).data;
}

test("handleStartRun issues a signed, expiring deterministic challenge", async () => {
  const challenge = await issueRun();

  assert.equal(challenge.runId, RUN_ID);
  assert.equal(challenge.seed, 20260825);
  assert.equal(challenge.engineVersion, 1);
  assert.equal(challenge.issuedAt, "2026-08-25T00:00:00.000Z");
  assert.equal(challenge.expiresAt, "2026-08-25T01:00:00.000Z");
  assert.match(challenge.token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
});

test("run start fails closed when the signing secret is unavailable", async () => {
  const response = await handleStartRun({
    request: new Request("https://bubble.example/api/leaderboard/runs/start", { method: "POST" }),
    env: {},
  });

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: { code: "SERVICE_UNAVAILABLE", message: "Verified runs unavailable" },
  });
});

test("handleStartRun rate limits repeated challenge issuance per source IP", async () => {
  const ip = "rate-limit-ip-1";
  const requestFactory = () => new Request("https://bubble.example/api/leaderboard/runs/start", {
    method: "POST",
    headers: { "cf-connecting-ip": ip },
  });

  for (let index = 0; index < 20; index += 1) {
    const response = await handleStartRun({
      request: requestFactory(),
      env: { RUN_SIGNING_SECRET: RUN_SECRET },
    });
    assert.equal(response.status, 201);
  }

  const blocked = await handleStartRun({
    request: requestFactory(),
    env: { RUN_SIGNING_SECRET: RUN_SECRET },
  });

  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), {
    error: { code: "RATE_LIMITED", message: "Too many run challenge requests" },
  });
});

test("validateRunPayload accepts actions but rejects client-authored score fields", async () => {
  const challenge = await issueRun();
  const valid = { username: "Nova_42", token: challenge.token, actions: ACTIONS };

  assert.deepEqual(validateRunPayload(valid), { valid: true, data: valid });
  assert.equal(validateRunPayload({ ...valid, username: "<script>" }).valid, false);
  assert.equal(validateRunPayload({ ...valid, score: 9_999_999 }).valid, false);
  assert.equal(validateRunPayload({ ...valid, actions: [{ type: "timeout", elapsedTicks: 1 }] }).valid, false);
  assert.equal(validateRunPayload({ ...valid, actions: Array.from({ length: 1001 }, () => ACTIONS[0]) }).valid, false);
});

test("handleSubmitRun replays actions and persists only server-computed verified results", async () => {
  const challenge = await issueRun();
  const db = createDb();
  const logs = [];
  const response = await handleSubmitRun({
    request: new Request("https://bubble.example/api/leaderboard/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "Nova_42", token: challenge.token, actions: ACTIONS }),
    }),
    env: { DB: db, RUN_SIGNING_SECRET: RUN_SECRET },
    now: () => new Date("2026-08-25T00:10:00.000Z"),
    logger: { info: (event) => logs.push(event), error: (event) => logs.push(event) },
  });

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    data: {
      runId: RUN_ID,
      status: "created",
      verified: true,
      score: 0,
      highestStage: 1,
      bestCombo: 1,
      outcome: "gameover",
    },
  });
  assert.match(db.calls[0].sql, /verification_status/i);
  assert.match(db.calls[0].sql, /ON CONFLICT\s*\(run_id\)\s*DO NOTHING/i);
  assert.equal(db.calls[0].bindings.includes(9_999_999), false);
  assert.equal(db.calls[0].bindings.includes("verified"), true);
  assert.equal(logs.length, 1);
  assert.deepEqual(
    Object.fromEntries(Object.entries(logs[0]).filter(([key]) => key !== "replayDurationMs")),
    {
      event: "leaderboard_replay",
      status: "created",
      reasonCode: "VERIFIED",
      engineVersion: 1,
      outcome: "gameover",
    },
  );
  assert.equal(Number.isInteger(logs[0].replayDurationMs), true);
  assert.equal(JSON.stringify(logs[0]).includes("Nova_42"), false);
});

test("handleSubmitRun rejects expired or invalid transcripts before touching D1", async () => {
  const challenge = await issueRun();
  const db = createDb();
  const expired = await handleSubmitRun({
    request: new Request("https://bubble.example/api/leaderboard/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "Nova_42", token: challenge.token, actions: ACTIONS }),
    }),
    env: { DB: db, RUN_SIGNING_SECRET: RUN_SECRET },
    now: () => new Date("2026-08-25T02:00:00.000Z"),
  });
  const invalidReplay = await handleSubmitRun({
    request: new Request("https://bubble.example/api/leaderboard/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "Nova_42", token: challenge.token, actions: [{ type: "shot", angle: 0 }] }),
    }),
    env: { DB: db, RUN_SIGNING_SECRET: RUN_SECRET },
    now: () => new Date("2026-08-25T00:10:00.000Z"),
  });

  assert.equal(expired.status, 410);
  assert.equal(invalidReplay.status, 422);
  assert.equal(db.calls.length, 0);
});

test("handleListLeaderboard returns verified rows only", async () => {
  const db = createDb({
    results: [
      { username: "Nova_42", score: 12500, highestStage: 6, bestCombo: 4, outcome: "gameover", completedAt: "2026-08-25T02:00:00.000Z" },
    ],
  });
  const response = await handleListLeaderboard({
    request: new Request("https://bubble.example/api/leaderboard?period=daily&limit=2"),
    env: { DB: db },
    now: () => new Date("2026-08-25T12:00:00.000Z"),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    data: {
      period: "daily",
      source: "verified",
      entries: [
        { rank: 1, username: "Nova_42", score: 12500, highestStage: 6, bestCombo: 4, outcome: "gameover", completedAt: "2026-08-25T02:00:00.000Z" },
      ],
    },
  });
  assert.match(db.calls[0].sql, /verification_status = 'verified'/i);
  assert.deepEqual(db.calls[0].bindings, ["2026-08-25T00:00:00.000Z", 50]);
});

test("handleBestScore derives a username's all-time best from verified runs", async () => {
  const db = createDb({ first: { score: 48250 } });
  const response = await handleBestScore({
    request: new Request("https://bubble.example/api/leaderboard/best?username=Nova_42"),
    env: { DB: db },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    data: { source: "verified", username: "Nova_42", score: 48250 },
  });
  assert.match(db.calls[0].sql, /verification_status = 'verified'/i);
  assert.deepEqual(db.calls[0].bindings, ["nova_42"]);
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

test("the longest list is cached and cut to size, and a stored run clears it", async () => {
  const items = new Map();
  globalThis.caches = { default: {
    match: async (key) => items.get(key)?.clone(),
    put: async (key, response) => { items.set(key, response); },
    delete: async (key) => items.delete(key),
  } };
  try {
    const db = createDb({ results: ["Nova_1", "Nova_2", "Nova_3"].map((username) => ({ username, score: 0 })) });
    const env = { DB: db, RUN_SIGNING_SECRET: RUN_SECRET };
    const now = () => new Date("2026-08-25T00:10:00.000Z");
    const count = async (query) => {
      const response = await handleListLeaderboard({ request: new Request(`https://bubble.example/api/leaderboard?${query}`), env, now });
      return (await response.json()).data.entries.length;
    };
    const reads = () => db.calls.filter((call) => /personal_bests/u.test(call.sql)).length;
    assert.equal(await count("period=daily&limit=2"), 2);
    assert.equal(await count("period=daily&limit=10"), 3);
    assert.equal(reads(), 1);
    await count("period=allTime");
    assert.equal(items.size, 2);

    const challenge = await issueRun();
    const response = await handleSubmitRun({
      request: new Request("https://bubble.example/api/leaderboard/runs", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.8" },
        body: JSON.stringify({ username: "Nova_42", token: challenge.token, actions: ACTIONS }),
      }),
      env, now, logger: { info() {}, error() {} },
    });
    assert.equal(response.status, 201);
    assert.equal(items.size, 0);
  } finally { delete globalThis.caches; }
});
