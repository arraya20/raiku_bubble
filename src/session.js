export function createRun() {
  return {
    levelIndex: 0,
    lives: 3,
    score: 0,
    bestCombo: 1,
    status: "briefing",
  };
}

export function loseLife(run) {
  const lives = Math.max(0, run.lives - 1);
  return {
    ...run,
    lives,
    status: lives === 0 ? "gameover" : "briefing",
  };
}

export function completeLevel(run, result) {
  const finalLevel = run.levelIndex >= 9;
  return {
    ...run,
    levelIndex: finalLevel ? run.levelIndex : run.levelIndex + 1,
    score: run.score + result.score,
    bestCombo: Math.max(run.bestCombo, result.bestCombo),
    status: finalLevel ? "victory" : "briefing",
  };
}
