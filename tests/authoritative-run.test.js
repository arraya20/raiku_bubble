import assert from "node:assert/strict";
import test from "node:test";

import {
  ENGINE_VERSION,
  applyAuthoritativeAction,
  createAuthoritativeRun,
  quantizeAimAngle,
  replayRun,
} from "../src/authoritative-run.js";

test("the same seed and transcript always produce the same terminal result", () => {
  const actions = [
    { type: "timeout" },
    { type: "timeout" },
    { type: "timeout" },
  ];

  const first = replayRun({ seed: 123456789, actions });
  const second = replayRun({ seed: 123456789, actions });

  assert.deepEqual(first, second);
  assert.deepEqual(first.result, {
    score: 0,
    highestStage: 1,
    bestCombo: 1,
    outcome: "gameover",
  });
});

test("seeded run state is stable and carries an explicit engine version", () => {
  const first = createAuthoritativeRun({ seed: 42 });
  const second = createAuthoritativeRun({ seed: 42 });

  assert.equal(first.engineVersion, ENGINE_VERSION);
  assert.deepEqual(first.level.board, second.level.board);
  assert.deepEqual(first.level.queue, second.level.queue);
});

test("aim angles are quantized into a bounded integer contract", () => {
  assert.equal(quantizeAimAngle(-Math.PI / 2), -15708);
  assert.throws(() => quantizeAimAngle(0), /valid upward aim/);
});

test("a shot is resolved by the deterministic engine rather than browser state", () => {
  const first = createAuthoritativeRun({ seed: 20260825 });
  const second = createAuthoritativeRun({ seed: 20260825 });
  const action = { type: "shot", angle: quantizeAimAngle(-Math.PI / 2) };

  const firstEvent = applyAuthoritativeAction(first, action);
  const secondEvent = applyAuthoritativeAction(second, action);

  assert.deepEqual(firstEvent, secondEvent);
  assert.deepEqual(first.level.board, second.level.board);
  assert.equal(first.level.shots, 1);
  assert.equal(first.level.timeRemainingTicks, 890);
  assert.ok(["match", "miss", "danger", "levelComplete"].includes(firstEvent.type));
});

test("a transcript can combine a deterministic shot with server-timed failures", () => {
  const result = replayRun({
    seed: 20260825,
    actions: [
      { type: "shot", angle: quantizeAimAngle(-Math.PI / 2) },
      { type: "timeout" },
      { type: "timeout" },
      { type: "timeout" },
    ],
  });

  assert.equal(result.result.outcome, "gameover");
  assert.equal(result.result.highestStage, 1);
});

test("a final clear computes the level result and victory entirely in the engine", () => {
  const levels = [{ id: 1, timeLimit: 90, rows: 1, avatarPool: ["nova"], objective: { type: "clearAll" }, blocker: null }];
  const run = createAuthoritativeRun({ seed: 11, levels });
  run.level.board.forEach((row) => row.fill(null));
  run.level.board[0][4] = { avatar: "nova", health: 1 };
  run.level.board[0][5] = { avatar: "nova", health: 1 };
  run.level.queue = { current: "nova", next: "nova" };

  const event = applyAuthoritativeAction(run, {
    type: "shot",
    angle: quantizeAimAngle(-Math.PI / 2),
  });

  assert.equal(event.type, "levelComplete");
  assert.equal(event.completedLevel, 1);
  assert.equal(event.levelScore, event.score + event.timeBonus);
  assert.equal(run.status, "victory");
  assert.equal(run.score, event.levelScore);
});

test("replay rejects actions after a terminal result", () => {
  assert.throws(() => replayRun({
    seed: 7,
    actions: [
      { type: "timeout" },
      { type: "timeout" },
      { type: "timeout" },
      { type: "timeout" },
    ],
  }), /terminal run/);
});

test("replay rejects client-authored timing fields and unbounded transcripts", () => {
  assert.throws(
    () => replayRun({ seed: 9, actions: [{ type: "timeout", elapsedTicks: 900 }] }),
    /invalid timeout action/,
  );
  assert.throws(
    () => replayRun({ seed: 9, actions: Array.from({ length: 1001 }, () => ({ type: "timeout" })) }),
    /too many actions/,
  );
});
