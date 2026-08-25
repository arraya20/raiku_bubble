import {
  calculateShotScore,
  findConnectedCluster,
  findFloatingCells,
  getHexCellCenter,
  getHexRowLength,
  getRemainingAvatarIds,
  isBoardCleared,
  selectLandingCell,
  traceProjectileStep,
  wouldCreateMatch,
} from "./game.js?v=server-authority-1";
import { LEVELS } from "./levels.js?v=server-authority-1";

export const ENGINE_VERSION = 1;
export const TICKS_PER_SECOND = 10;
export const MAX_RUN_ACTIONS = 1_000;
export const SHOT_TICKS = 10;
const ANGLE_SCALE = 10_000;
const MIN_AIM_ANGLE = -Math.PI + 0.2;
const MAX_AIM_ANGLE = -0.2;
const PROJECTILE_SPEED = 760;
const FIXED_STEP_SECONDS = 1 / 120;
const BUBBLE_RADIUS = 31;
const LAUNCHER = { x: 360, y: 875 };

function assertSeed(seed) {
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) {
    throw new Error("seed must be an unsigned non-zero integer");
  }
}

function nextRandom(run) {
  let value = run.rngState >>> 0;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  run.rngState = value >>> 0 || 0x9e3779b9;
  return run.rngState / 0x100000000;
}

function randomItem(run, items) {
  return items[Math.floor(nextRandom(run) * items.length)];
}

function makeBoard(run, level) {
  const board = Array.from(
    { length: 13 },
    (_, row) => Array(getHexRowLength(row)).fill(null),
  );

  for (let row = 0; row < level.rows; row += 1) {
    for (let col = 0; col < board[row].length; col += 1) {
      const isGap = row > 2 && nextRandom(run) < 0.13;
      if (isGap) continue;
      const safe = level.avatarPool.filter((avatar) => !wouldCreateMatch(board, row, col, avatar));
      board[row][col] = { avatar: randomItem(run, safe.length ? safe : level.avatarPool), health: 1 };
    }
  }

  if (level.blocker) {
    const blockerRow = Math.min(3, level.rows - 1);
    for (const col of [2, 6]) {
      board[blockerRow][col] = {
        avatar: "blocker",
        health: level.blocker === "armored" ? 2 : 1,
      };
    }
  }
  return board;
}

function remainingAvatars(board) {
  return [...new Set(board.flatMap((row) => row
    .map((cell) => cell?.avatar)
    .filter((avatar) => avatar && avatar !== "blocker")))];
}

function createLevelAttempt(run) {
  const config = run.levels[run.levelIndex];
  const board = makeBoard(run, config);
  const available = remainingAvatars(board);
  return {
    board,
    queue: {
      current: randomItem(run, available),
      next: randomItem(run, available),
    },
    timeRemainingTicks: config.timeLimit * TICKS_PER_SECOND,
    attemptScore: 0,
    cleared: 0,
    combo: 0,
    bestCombo: 1,
    shots: 0,
  };
}

export function quantizeAimAngle(angle) {
  if (!Number.isFinite(angle) || angle < MIN_AIM_ANGLE || angle > MAX_AIM_ANGLE) {
    throw new Error("angle must be a valid upward aim");
  }
  return Math.round(angle * ANGLE_SCALE);
}

export function createAuthoritativeRun({ seed, levels = LEVELS } = {}) {
  assertSeed(seed);
  if (!Array.isArray(levels) || levels.length === 0) throw new Error("levels are required");
  const run = {
    engineVersion: ENGINE_VERSION,
    seed,
    rngState: seed >>> 0,
    levels,
    levelIndex: 0,
    lives: 3,
    score: 0,
    bestCombo: 1,
    status: "playing",
    highestStage: 1,
    level: null,
  };
  run.level = createLevelAttempt(run);
  return run;
}

function applyTimeout(run, action) {
  run.lives -= 1;
  if (run.lives === 0) {
    run.status = "gameover";
    return;
  }
  run.level = createLevelAttempt(run);
}

function getObstacles(board) {
  const obstacles = [];
  for (let row = 0; row < board.length; row += 1) {
    for (let col = 0; col < board[row].length; col += 1) {
      if (board[row][col]) obstacles.push({ ...getHexCellCenter(row, col), row, col });
    }
  }
  return obstacles;
}

function removeCells(board, cells) {
  for (const key of cells) {
    const [row, col] = key.split(":").map(Number);
    board[row][col] = null;
  }
}

function hitAdjacentBlockers(board, row, col) {
  const neighbors = [[row, col - 1], [row, col + 1], [row - 1, col], [row + 1, col]];
  for (const [nextRow, nextCol] of neighbors) {
    const cell = board[nextRow]?.[nextCol];
    if (cell?.avatar !== "blocker") continue;
    cell.health -= 1;
    if (cell.health <= 0) board[nextRow][nextCol] = null;
  }
}

function hasBreachedDanger(board) {
  return board.some((row, rowIndex) => rowIndex >= 11 && row.some(Boolean));
}

function countRemaining(board) {
  return board.reduce((total, row) => total + row.filter(Boolean).length, 0);
}

function refreshQueue(run) {
  const available = getRemainingAvatarIds(run.level.board);
  if (!available.length) {
    run.level.queue = { current: null, next: null };
    return;
  }
  run.level.queue = {
    current: available.includes(run.level.queue.next) ? run.level.queue.next : randomItem(run, available),
    next: randomItem(run, available),
  };
}

function resolveImpact(board, angle) {
  let projectile = {
    x: LAUNCHER.x,
    y: LAUNCHER.y,
    vx: Math.cos(angle) * PROJECTILE_SPEED,
    vy: Math.sin(angle) * PROJECTILE_SPEED,
  };
  let bankShot = false;

  for (let stepIndex = 0; stepIndex < 2_400; stepIndex += 1) {
    const step = traceProjectileStep({
      position: projectile,
      velocity: { x: projectile.vx, y: projectile.vy },
      delta: FIXED_STEP_SECONDS,
      leftWall: BUBBLE_RADIUS,
      rightWall: 720 - BUBBLE_RADIUS,
      ceiling: BUBBLE_RADIUS,
      obstacles: getObstacles(board),
      collisionRadius: BUBBLE_RADIUS * 1.85,
    });
    projectile = {
      x: step.position.x,
      y: step.position.y,
      vx: step.velocity.x,
      vy: step.velocity.y,
    };
    bankShot ||= step.bounced;
    if (step.collidedObstacle || step.hitCeiling) {
      return { impact: projectile, collidedCell: step.collidedObstacle, bankShot };
    }
  }
  throw new Error("shot simulation exceeded its step limit");
}

function finishFailedAttempt(run) {
  run.lives -= 1;
  if (run.lives === 0) {
    run.status = "gameover";
  } else {
    run.level = createLevelAttempt(run);
  }
}

function finishClearedLevel(run) {
  const timeBonus = Math.ceil(run.level.timeRemainingTicks / TICKS_PER_SECOND) * 50;
  const levelScore = run.level.attemptScore + timeBonus;
  run.score += levelScore;
  run.bestCombo = Math.max(run.bestCombo, run.level.bestCombo);
  if (run.levelIndex === run.levels.length - 1) {
    run.status = "victory";
    return { timeBonus, levelScore };
  }
  run.levelIndex += 1;
  run.highestStage = run.levelIndex + 1;
  run.level = createLevelAttempt(run);
  return { timeBonus, levelScore };
}

function applyShot(run, action) {
  const allowedFields = ["type", "angle"];
  if (Object.keys(action).some((field) => !allowedFields.includes(field))) throw new Error("invalid shot action");
  if (!Number.isInteger(action.angle)
    || action.angle < Math.round(MIN_AIM_ANGLE * ANGLE_SCALE)
    || action.angle > Math.round(MAX_AIM_ANGLE * ANGLE_SCALE)) {
    throw new Error("invalid shot angle");
  }
  if (run.level.timeRemainingTicks <= SHOT_TICKS) throw new Error("insufficient authoritative time for shot");
  run.level.timeRemainingTicks -= SHOT_TICKS;
  run.level.shots += 1;

  const avatar = run.level.queue.current;
  const { impact, collidedCell, bankShot } = resolveImpact(run.level.board, action.angle / ANGLE_SCALE);
  const landing = selectLandingCell({
    board: run.level.board,
    impact,
    collidedCell,
    centerForCell: getHexCellCenter,
  });
  if (!landing) {
    finishFailedAttempt(run);
    return { type: "danger" };
  }

  run.level.board[landing.row][landing.col] = { avatar, health: 1 };
  const cluster = findConnectedCluster(run.level.board, landing.row, landing.col);
  let event = { type: "miss", cleared: 0, score: 0, combo: 0 };
  if (cluster.size >= 3) {
    removeCells(run.level.board, cluster);
    const dropped = findFloatingCells(run.level.board);
    removeCells(run.level.board, dropped);
    run.level.combo += 1;
    run.level.bestCombo = Math.max(run.level.bestCombo, run.level.combo);
    const cleared = cluster.size + dropped.size;
    const score = calculateShotScore({
      cleared: cluster.size,
      dropped: dropped.size,
      combo: run.level.combo,
      timeLeft: 0,
      bankShot,
    });
    run.level.cleared += cleared;
    run.level.attemptScore += score;
    run.level.timeRemainingTicks += (run.level.combo + 1) * TICKS_PER_SECOND;
    event = { type: "match", cleared, score, combo: run.level.combo };
  } else {
    run.level.combo = 0;
    hitAdjacentBlockers(run.level.board, landing.row, landing.col);
  }

  refreshQueue(run);
  event.remaining = countRemaining(run.level.board);
  if (isBoardCleared(run.level.board)) {
    event.type = "levelComplete";
    event.completedLevel = run.levelIndex + 1;
    event.levelBestCombo = run.level.bestCombo;
    event.levelCleared = run.level.cleared;
    Object.assign(event, finishClearedLevel(run));
  } else if (hasBreachedDanger(run.level.board)) {
    finishFailedAttempt(run);
    event.type = "danger";
  }
  return event;
}

export function applyAuthoritativeAction(run, action) {
  if (!action || typeof action !== "object" || Array.isArray(action)) throw new Error("invalid run action");
  if (run.status !== "playing") throw new Error("actions cannot follow a terminal run");
  if (action.type === "timeout") {
    if (Object.keys(action).some((field) => field !== "type")) throw new Error("invalid timeout action");
    applyTimeout(run, action);
    return { type: run.status === "gameover" ? "gameover" : "lifeLost" };
  }
  if (action.type === "shot") return applyShot(run, action);
  throw new Error("unsupported run action");
}

export function replayRun({ seed, actions, levels = LEVELS } = {}) {
  if (!Array.isArray(actions)) throw new Error("actions must be an array");
  if (actions.length > MAX_RUN_ACTIONS) throw new Error("too many actions");
  const state = createAuthoritativeRun({ seed, levels });
  for (const action of actions) applyAuthoritativeAction(state, action);
  if (state.status === "playing") throw new Error("run transcript is not terminal");
  return {
    state,
    result: {
      score: state.score,
      highestStage: state.highestStage,
      bestCombo: state.bestCombo,
      outcome: state.status,
    },
  };
}
