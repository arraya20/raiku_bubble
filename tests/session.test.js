import assert from "node:assert/strict";
import test from "node:test";

import { completeLevel, createRun, loseLife } from "../src/session.js";

test("createRun begins at level one with three lives and no score", () => {
  assert.deepEqual(createRun(), {
    levelIndex: 0,
    lives: 3,
    score: 0,
    bestCombo: 1,
    status: "briefing",
  });
});

test("loseLife retries the active level while lives remain", () => {
  const run = { ...createRun(), levelIndex: 4, lives: 3, score: 1200 };

  assert.deepEqual(loseLife(run), { ...run, lives: 2, status: "briefing" });
});

test("loseLife ends the run when the last life is consumed", () => {
  const run = { ...createRun(), lives: 1 };

  assert.equal(loseLife(run).status, "gameover");
});

test("completeLevel adds score and advances to the next briefing", () => {
  const run = { ...createRun(), score: 500, bestCombo: 2 };

  assert.deepEqual(completeLevel(run, { score: 900, bestCombo: 4 }), {
    ...run,
    levelIndex: 1,
    score: 1400,
    bestCombo: 4,
    status: "briefing",
  });
});

test("completeLevel marks a level ten clear as victory", () => {
  const run = { ...createRun(), levelIndex: 9 };

  assert.equal(completeLevel(run, { score: 900, bestCombo: 2 }).status, "victory");
});

test("a complete ten-stage run advances sequentially and ends in victory", () => {
  let run = createRun();

  for (let stage = 1; stage <= 10; stage += 1) {
    run = completeLevel(run, { score: stage * 100, bestCombo: stage });
    assert.equal(run.levelIndex, Math.min(stage, 9));
    assert.equal(run.status, stage === 10 ? "victory" : "briefing");
  }

  assert.equal(run.score, 5_500);
  assert.equal(run.bestCombo, 10);
  assert.equal(run.lives, 3);
});
