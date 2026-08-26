export const PROJECTILE_SPEED = 900;

const keyFor = (row, col) => `${row}:${col}`;

function valueAt(board, row, col) {
  const value = board[row]?.[col] ?? null;
  return typeof value === "object" && value !== null ? value.avatar : value;
}

export function getHexRowLength(row) {
  return row % 2 === 0 ? 9 : 10;
}

export function getHexCellCenter(row, col) {
  const xGap = 72;
  return {
    x: 72 + (col * xGap) - (row % 2 ? xGap / 2 : 0),
    y: 42 + (row * 61),
  };
}

export function getNeighbors(board, row, col) {
  const offset = row % 2 === 0 ? 1 : -1;
  const candidates = [
    [row, col - 1],
    [row, col + 1],
    [row - 1, col],
    [row + 1, col],
    [row - 1, col + offset],
    [row + 1, col + offset],
  ];

  return candidates.filter(([nextRow, nextCol]) => (
    nextRow >= 0
    && nextCol >= 0
    && nextRow < board.length
    && nextCol < (board[nextRow]?.length ?? 0)
  ));
}

export function findConnectedCluster(board, startRow, startCol) {
  const target = valueAt(board, startRow, startCol);
  if (!target) return new Set();

  const visited = new Set();
  const queue = [[startRow, startCol]];

  while (queue.length) {
    const [row, col] = queue.shift();
    const key = keyFor(row, col);
    if (visited.has(key) || valueAt(board, row, col) !== target) continue;
    visited.add(key);
    queue.push(...getNeighbors(board, row, col));
  }

  return visited;
}

export function findFloatingCells(board) {
  const anchored = new Set();
  const queue = [];

  for (let col = 0; col < (board[0]?.length ?? 0); col += 1) {
    if (valueAt(board, 0, col)) queue.push([0, col]);
  }

  while (queue.length) {
    const [row, col] = queue.shift();
    const key = keyFor(row, col);
    if (anchored.has(key) || !valueAt(board, row, col)) continue;
    anchored.add(key);
    queue.push(...getNeighbors(board, row, col));
  }

  const floating = new Set();
  board.forEach((row, rowIndex) => {
    row.forEach((cell, colIndex) => {
      const key = keyFor(rowIndex, colIndex);
      if (cell && !anchored.has(key)) floating.add(key);
    });
  });
  return floating;
}

export function calculateShotScore({ cleared, dropped, combo, timeLeft, bankShot }) {
  return (cleared * 100)
    + (dropped * 150)
    + (Math.max(0, combo) * 25)
    + (Math.max(0, timeLeft) * 5)
    + (bankShot ? 110 : 0);
}

export function clampAimAngle(angle) {
  const margin = 0.2;
  return Math.min(-margin, Math.max(-Math.PI + margin, angle));
}

function findSegmentCollision(start, end, obstacles, collisionRadius) {
  if (!Array.isArray(obstacles) || !Number.isFinite(collisionRadius) || collisionRadius <= 0) return null;

  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!length) return null;

  let closest = null;
  for (const obstacle of obstacles) {
    const toObstacleX = obstacle.x - start.x;
    const toObstacleY = obstacle.y - start.y;
    const projectedDistance = ((toObstacleX * dx) + (toObstacleY * dy)) / length;
    const closestX = start.x + ((dx / length) * projectedDistance);
    const closestY = start.y + ((dy / length) * projectedDistance);
    const perpendicularDistance = Math.hypot(obstacle.x - closestX, obstacle.y - closestY);
    if (perpendicularDistance > collisionRadius) continue;

    const hitDistance = projectedDistance - Math.sqrt((collisionRadius ** 2) - (perpendicularDistance ** 2));
    if (hitDistance < 0 || hitDistance > length || (closest && hitDistance >= closest.distance)) continue;
    closest = {
      distance: hitDistance,
      obstacle,
      point: {
        x: start.x + ((dx / length) * hitDistance),
        y: start.y + ((dy / length) * hitDistance),
      },
    };
  }
  return closest;
}

function stopAimPathAtFirstCollision(path, obstacles, collisionRadius) {
  for (let index = 0; index < path.length - 1; index += 1) {
    const collision = findSegmentCollision(path[index], path[index + 1], obstacles, collisionRadius);
    if (collision) return [...path.slice(0, index + 1), collision.point];
  }
  return path;
}

export function traceProjectileStep({
  position,
  velocity,
  delta,
  leftWall,
  rightWall,
  ceiling,
  obstacles,
  collisionRadius,
}) {
  let point = { ...position };
  let nextVelocity = { ...velocity };
  let remainingDistance = Math.hypot(velocity.x, velocity.y) * delta;
  let bounced = false;

  for (let iteration = 0; iteration < 4 && remainingDistance > 0; iteration += 1) {
    const speed = Math.hypot(nextVelocity.x, nextVelocity.y);
    const direction = { x: nextVelocity.x / speed, y: nextVelocity.y / speed };
    const end = {
      x: point.x + (direction.x * remainingDistance),
      y: point.y + (direction.y * remainingDistance),
    };
    const obstacleCollision = findSegmentCollision(point, end, obstacles, collisionRadius);
    let event = obstacleCollision
      ? { type: "obstacle", distance: obstacleCollision.distance, obstacle: obstacleCollision.obstacle }
      : { type: "move", distance: remainingDistance };

    const ceilingDistance = direction.y < 0 ? (ceiling - point.y) / direction.y : Infinity;
    if (ceilingDistance >= 0 && ceilingDistance < event.distance) {
      event = { type: "ceiling", distance: ceilingDistance };
    }

    const wall = direction.x < 0 ? leftWall : rightWall;
    const wallDistance = direction.x === 0 ? Infinity : (wall - point.x) / direction.x;
    if (wallDistance >= 0 && wallDistance < event.distance) {
      event = { type: "wall", distance: wallDistance };
    }

    point = {
      x: point.x + (direction.x * event.distance),
      y: point.y + (direction.y * event.distance),
    };
    remainingDistance -= event.distance;

    if (event.type === "obstacle") {
      return {
        position: point,
        velocity: nextVelocity,
        collidedObstacle: event.obstacle,
        hitCeiling: false,
        bounced,
      };
    }
    if (event.type === "ceiling") {
      return {
        position: point,
        velocity: nextVelocity,
        collidedObstacle: null,
        hitCeiling: true,
        bounced,
      };
    }
    if (event.type === "move") break;

    nextVelocity.x *= -1;
    bounced = true;
  }

  return {
    position: point,
    velocity: nextVelocity,
    collidedObstacle: null,
    hitCeiling: false,
    bounced,
  };
}

export function selectLandingCell({ board, impact, collidedCell, centerForCell }) {
  const coordinates = collidedCell
    ? getNeighbors(board, collidedCell.row, collidedCell.col)
    : (board[0] ?? []).map((_, col) => [0, col]);
  let best = null;
  let bestDistance = Infinity;

  for (const [row, col] of coordinates) {
    if (board[row]?.[col]) continue;
    const center = centerForCell(row, col);
    const distance = Math.hypot(impact.x - center.x, impact.y - center.y);
    if (distance >= bestDistance) continue;
    best = { row, col, center };
    bestDistance = distance;
  }
  return best;
}

export function calculateAimPath({ origin, angle, maxDistance, leftWall, rightWall, obstacles, collisionRadius }) {
  const direction = { x: Math.cos(angle), y: Math.sin(angle) };
  const wallX = direction.x < 0 ? leftWall : rightWall;
  const distanceToWall = (wallX - origin.x) / direction.x;

  if (!Number.isFinite(distanceToWall) || distanceToWall >= maxDistance) {
    return stopAimPathAtFirstCollision([
      origin,
      {
        x: origin.x + (direction.x * maxDistance),
        y: origin.y + (direction.y * maxDistance),
      },
    ], obstacles, collisionRadius);
  }

  const bounce = {
    x: wallX,
    y: origin.y + (direction.y * distanceToWall),
  };
  const remainingDistance = maxDistance - distanceToWall;
  return stopAimPathAtFirstCollision([
    origin,
    bounce,
    {
      x: bounce.x - (direction.x * remainingDistance),
      y: bounce.y + (direction.y * remainingDistance),
    },
  ], obstacles, collisionRadius);
}

export function getAimGuideDistance(levelId) {
  return 720 - ((levelId - 1) * 19);
}

export function getComboTimeBonus(combo) {
  return combo > 0 ? combo + 1 : 0;
}

export function isBoardCleared(board) {
  return board.every((row) => row.every((cell) => cell === null));
}

export function getRemainingAvatarIds(board) {
  const ids = new Set();
  for (const row of board) {
    for (const cell of row) {
      const id = typeof cell === "object" && cell !== null ? cell.avatar : cell;
      if (id && id !== "blocker") ids.add(id);
    }
  }
  return [...ids];
}

export function wouldCreateMatch(board, row, col, avatar) {
  if (board[row]?.[col]) return false;
  board[row][col] = avatar;
  const createsMatch = findConnectedCluster(board, row, col).size >= 3;
  board[row][col] = null;
  return createsMatch;
}

export function reconcileQueue(queue, availableAvatars, pickAvatar) {
  if (!availableAvatars.length) return { current: null, next: null };
  const pick = () => pickAvatar(availableAvatars);
  return {
    current: availableAvatars.includes(queue.current) ? queue.current : pick(),
    next: availableAvatars.includes(queue.next) ? queue.next : pick(),
  };
}
