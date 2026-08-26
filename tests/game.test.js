import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateAimPath,
  calculateShotScore,
  clampAimAngle,
  findConnectedCluster,
  findFloatingCells,
  getAimGuideDistance,
  getComboTimeBonus,
  getHexCellCenter,
  getHexRowLength,
  getNeighbors,
  getRemainingAvatarIds,
  isBoardCleared,
  PROJECTILE_SPEED,
  reconcileQueue,
  selectLandingCell,
  traceProjectileStep,
  wouldCreateMatch,
} from "../src/game.js";

test("uses the shared faster projectile speed for gameplay and authoritative replay", () => {
  assert.equal(PROJECTILE_SPEED, 820);
});

test("calculateAimPath continues the guide after one wall bounce", () => {
  const path = calculateAimPath({
    origin: { x: 360, y: 875 },
    angle: -2.4,
    maxDistance: 480,
    leftWall: 31,
    rightWall: 689,
  });

  assert.equal(path.length, 3);
  assert.equal(path[1].x, 31);
  assert.ok(path[2].x > path[1].x);
  assert.ok(path[2].y < path[1].y);
});

test("calculateAimPath stops at the first bubble the projectile will hit", () => {
  const path = calculateAimPath({
    origin: { x: 360, y: 875 },
    angle: -Math.PI / 2,
    maxDistance: 720,
    leftWall: 31,
    rightWall: 689,
    obstacles: [{ x: 360, y: 500 }],
    collisionRadius: 50,
  });

  assert.deepEqual(path, [
    { x: 360, y: 875 },
    { x: 360, y: 550 },
  ]);
});

test("traceProjectileStep hits the nearest bubble along the shot, not board iteration order", () => {
  const result = traceProjectileStep({
    position: { x: 360, y: 875 },
    velocity: { x: 0, y: -760 },
    delta: 0.5,
    leftWall: 31,
    rightWall: 689,
    ceiling: 31,
    collisionRadius: 50,
    obstacles: [
      { x: 360, y: 500, row: 0, col: 0 },
      { x: 360, y: 650, row: 3, col: 4 },
    ],
  });

  assert.deepEqual(result.collidedObstacle, { x: 360, y: 650, row: 3, col: 4 });
  assert.equal(result.position.y, 700);
});

test("selectLandingCell only snaps beside the bubble that was actually hit", () => {
  const board = [
    [{ avatar: "nova" }, null, null],
    [null, null, null],
    [null, null, null],
  ];
  const centers = new Map([
    ["0:1", { x: 72, y: 0 }],
    ["1:0", { x: 36, y: 61 }],
    ["2:2", { x: 0, y: 58 }],
  ]);

  const landing = selectLandingCell({
    board,
    impact: { x: 0, y: 58 },
    collidedCell: { row: 0, col: 0 },
    centerForCell: (row, col) => centers.get(`${row}:${col}`) ?? { x: 999, y: 999 },
  });

  assert.deepEqual(landing, { row: 1, col: 0, center: { x: 36, y: 61 } });
});

test("alternating hex rows expose both lower corner slots", () => {
  const board = [
    Array(getHexRowLength(0)).fill(null),
    Array(getHexRowLength(1)).fill(null),
  ];

  assert.equal(board[0].length, 9);
  assert.equal(board[1].length, 10);
  assert.deepEqual(getHexCellCenter(0, 0), { x: 72, y: 42 });
  assert.deepEqual(getHexCellCenter(1, 0), { x: 36, y: 103 });
  assert.deepEqual(getHexCellCenter(1, 1), { x: 108, y: 103 });
  assert.deepEqual(
    getNeighbors(board, 0, 0).sort(),
    [[0, 1], [1, 0], [1, 1]].sort(),
  );
});

test("a lower-left impact lands in the left corner instead of snapping right", () => {
  const board = Array.from(
    { length: 6 },
    (_, row) => Array(getHexRowLength(row)).fill(null),
  );
  board[4][0] = { avatar: "mira" };

  const landing = selectLandingCell({
    board,
    impact: { x: 31, y: 340 },
    collidedCell: { row: 4, col: 0 },
    centerForCell: getHexCellCenter,
  });

  assert.deepEqual(landing, { row: 5, col: 0, center: { x: 36, y: 347 } });
});

test("getAimGuideDistance shortens the guide by one dash cycle per stage", () => {
  assert.equal(getAimGuideDistance(1), 720);
  assert.equal(getAimGuideDistance(2), 701);
  assert.equal(getAimGuideDistance(10), 549);
});

test("getComboTimeBonus grants one extra second beyond the active combo", () => {
  assert.equal(getComboTimeBonus(1), 2);
  assert.equal(getComboTimeBonus(2), 3);
  assert.equal(getComboTimeBonus(5), 6);
  assert.equal(getComboTimeBonus(0), 0);
});

test("findConnectedCluster returns touching avatars with the same member id", () => {
  const board = [
    ["nova", "nova", "kai"],
    ["kai", "nova", "kai"],
    [null, "mira", null],
  ];

  const cluster = findConnectedCluster(board, 0, 0);

  assert.deepEqual(
    [...cluster].sort(),
    ["0:0", "0:1", "1:1"],
  );
});

test("findFloatingCells identifies bubbles disconnected from the ceiling", () => {
  const board = [
    ["nova", null, null, null],
    ["nova", null, null, null],
    [null, null, null, "mira"],
  ];

  const floating = findFloatingCells(board);

  assert.deepEqual([...floating], ["2:3"]);
});

test("calculateShotScore rewards clears, drops, combo, time, and bank shots", () => {
  assert.equal(
    calculateShotScore({ cleared: 4, dropped: 2, combo: 3, timeLeft: 18, bankShot: true }),
    975,
  );
});

test("clampAimAngle prevents downward and nearly horizontal shots", () => {
  assert.equal(clampAimAngle(-3.1), -Math.PI + 0.2);
  assert.equal(clampAimAngle(-Math.PI / 2), -Math.PI / 2);
  assert.equal(clampAimAngle(-0.05), -0.2);
});

test("isBoardCleared only succeeds when no bubble or blocker remains", () => {
  assert.equal(isBoardCleared([[null, null], [null, null]]), true);
  assert.equal(isBoardCleared([[null, { avatar: "nova" }], [null, null]]), false);
  assert.equal(isBoardCleared([[null], [{ avatar: "blocker" }]]), false);
});

test("getRemainingAvatarIds only returns playable avatars still on the board", () => {
  const board = [
    [{ avatar: "pink" }, { avatar: "blocker" }, { avatar: "neon" }],
    ["pink", null, { avatar: "neon" }],
  ];

  assert.deepEqual(getRemainingAvatarIds(board), ["pink", "neon"]);
});

test("wouldCreateMatch detects a third connected avatar before it is placed", () => {
  const board = [
    ["neon", "neon", null],
    [null, null, null],
  ];

  assert.equal(wouldCreateMatch(board, 1, 0, "neon"), true);
  assert.equal(wouldCreateMatch(board, 1, 0, "pink"), false);
});

test("reconcileQueue preserves valid launcher and preview avatars", () => {
  const queue = reconcileQueue(
    { current: "pink", next: "neon" },
    ["pink", "neon"],
    () => "pink",
  );

  assert.deepEqual(queue, { current: "pink", next: "neon" });
});

test("reconcileQueue only replaces queue avatars that are no longer on the board", () => {
  const queue = reconcileQueue(
    { current: "purple", next: "neon" },
    ["pink", "neon"],
    () => "pink",
  );

  assert.deepEqual(queue, { current: "pink", next: "neon" });
});
