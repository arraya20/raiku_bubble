import {
  calculateAimPath,
  calculateShotScore,
  clampAimAngle,
  findConnectedCluster,
  findFloatingCells,
  getAimGuideDistance,
  getHexCellCenter,
  getHexRowLength,
  getRemainingAvatarIds,
  isBoardCleared,
  reconcileQueue,
  selectLandingCell,
  traceProjectileStep,
  wouldCreateMatch,
} from "./game.js?v=leaderboard-live-1";
import { AVATAR_PROFILES } from "./levels.js?v=leaderboard-live-1";
import { createFeedback } from "./feedback.js?v=leaderboard-live-1";
import {
  calculateBubbleShine,
  calculateSquareCoverCrop,
  createAvatarImageRegistry,
  isAvatarImageReady,
} from "./avatar-assets.js?v=leaderboard-live-1";

const WIDTH = 720;
const HEIGHT = 960;
const RADIUS = 31;
const LAUNCHER = { x: WIDTH / 2, y: 875 };

const randomItem = (items) => items[Math.floor(Math.random() * items.length)];
const cellKey = (row, col) => `${row}:${col}`;

function cellCenter(row, col) {
  return getHexCellCenter(row, col);
}

export class BubbleArena {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.callbacks = callbacks;
    this.board = [];
    this.projectile = null;
    this.level = null;
    this.currentAvatar = "nova";
    this.nextAvatar = "kai";
    this.aimAngle = -Math.PI / 2;
    this.aiming = false;
    this.paused = true;
    this.shots = 0;
    this.combo = 0;
    this.bestCombo = 1;
    this.cleared = 0;
    this.bankShot = false;
    this.particles = [];
    this.feedbackEvents = [];
    this.avatarImages = createAvatarImageRegistry(AVATAR_PROFILES);
    this.animationTime = 0;
    this.reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    this.lastFrame = performance.now();

    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.loop = this.loop.bind(this);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    requestAnimationFrame(this.loop);
  }

  start(level) {
    this.level = level;
    this.board = Array.from(
      { length: 13 },
      (_, row) => Array(getHexRowLength(row)).fill(null),
    );
    this.projectile = null;
    this.shots = 0;
    this.combo = 0;
    this.bestCombo = 1;
    this.cleared = 0;
    this.particles = [];
    this.feedbackEvents = [];
    this.aimAngle = -Math.PI / 2;

    for (let row = 0; row < level.rows; row += 1) {
      for (let col = 0; col < this.board[row].length; col += 1) {
        const isGap = row > 2 && Math.random() < 0.13;
        if (!isGap) {
          this.board[row][col] = this.makeBubble(this.pickSafeAvatar(row, col));
        }
      }
    }

    if (level.blocker) {
      const blockerRow = Math.min(3, level.rows - 1);
      for (const col of [2, 6]) {
        this.board[blockerRow][col] = {
          avatar: "blocker",
          health: level.blocker === "armored" ? 2 : 1,
        };
      }
    }

    this.refreshQueue(true);
    this.paused = false;
  }

  makeBubble(avatar) {
    return { avatar, health: 1 };
  }

  setPaused(paused) {
    this.paused = paused;
  }

  getPointer(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (WIDTH / rect.width),
      y: (event.clientY - rect.top) * (HEIGHT / rect.height),
    };
  }

  updateAim(event) {
    const pointer = this.getPointer(event);
    this.aimAngle = clampAimAngle(Math.atan2(pointer.y - LAUNCHER.y, pointer.x - LAUNCHER.x));
  }

  onPointerDown(event) {
    if (this.paused || this.projectile) return;
    this.canvas.setPointerCapture?.(event.pointerId);
    this.aiming = true;
    this.updateAim(event);
  }

  onPointerMove(event) {
    if (this.aiming) this.updateAim(event);
  }

  onPointerUp(event) {
    if (!this.aiming || this.paused || this.projectile) return;
    this.updateAim(event);
    this.aiming = false;
    this.fire();
  }

  fire() {
    const speed = 760;
    this.projectile = {
      avatar: this.currentAvatar,
      x: LAUNCHER.x,
      y: LAUNCHER.y,
      vx: Math.cos(this.aimAngle) * speed,
      vy: Math.sin(this.aimAngle) * speed,
    };
    this.currentAvatar = this.nextAvatar;
    this.nextAvatar = this.selectAvailableAvatar();
    this.shots += 1;
    this.bankShot = false;
    this.notifyQueue();
  }

  update(delta) {
    if (!this.projectile || this.paused) return;
    const bubble = this.projectile;
    const step = traceProjectileStep({
      position: { x: bubble.x, y: bubble.y },
      velocity: { x: bubble.vx, y: bubble.vy },
      delta,
      leftWall: RADIUS,
      rightWall: WIDTH - RADIUS,
      ceiling: RADIUS,
      obstacles: this.getObstacles(),
      collisionRadius: RADIUS * 1.85,
    });
    bubble.x = step.position.x;
    bubble.y = step.position.y;
    bubble.vx = step.velocity.x;
    bubble.vy = step.velocity.y;
    if (step.bounced) this.bankShot = true;
    if (step.collidedObstacle || step.hitCeiling) this.placeProjectile(step.collidedObstacle);
  }

  placeProjectile(collidedCell = null) {
    const bubble = this.projectile;
    const best = selectLandingCell({
      board: this.board,
      impact: bubble,
      collidedCell,
      centerForCell: cellCenter,
    });

    if (!best) {
      this.projectile = null;
      this.callbacks.onDanger?.();
      return;
    }

    this.board[best.row][best.col] = this.makeBubble(bubble.avatar);
    this.projectile = null;
    const cluster = findConnectedCluster(this.board, best.row, best.col);
    let dropped = new Set();

    if (cluster.size >= 3) {
      const feedbackCenter = this.clusterCenter(cluster);
      this.removeCells(cluster, true);
      dropped = findFloatingCells(this.board);
      this.removeCells(dropped, false);
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.cleared += cluster.size + dropped.size;
      const score = calculateShotScore({
        cleared: cluster.size,
        dropped: dropped.size,
        combo: this.combo,
        timeLeft: 0,
        bankShot: this.bankShot,
      });
      const feedback = createFeedback({
        cleared: cluster.size,
        combo: this.combo,
        color: AVATAR_PROFILES[bubble.avatar]?.accent ?? "#b4ff19",
      });
      this.feedbackEvents.push({ ...feedback, ...feedbackCenter, life: 1, duration: 1 });
      this.callbacks.onMatch?.({ cleared: cluster.size + dropped.size, score, combo: this.combo });
      this.callbacks.onFeedback?.(feedback);
    } else {
      this.combo = 0;
      this.hitAdjacentBlockers(best.row, best.col);
      this.callbacks.onMiss?.({ combo: this.combo });
    }

    this.refreshQueue();
    this.callbacks.onBoardChange?.({ remaining: this.countRemaining() });
    if (isBoardCleared(this.board)) {
      this.paused = true;
      this.callbacks.onComplete?.({ cleared: this.cleared, bestCombo: this.bestCombo });
      return;
    }

    if (this.hasBreachedDanger()) {
      this.paused = true;
      this.callbacks.onDanger?.();
    }
  }

  getObstacles() {
    const obstacles = [];
    for (let row = 0; row < this.board.length; row += 1) {
      for (let col = 0; col < this.board[row].length; col += 1) {
        if (this.board[row][col]) obstacles.push({ ...cellCenter(row, col), row, col });
      }
    }
    return obstacles;
  }

  hitAdjacentBlockers(row, col) {
    const neighbors = [[row, col - 1], [row, col + 1], [row - 1, col], [row + 1, col]];
    for (const [nextRow, nextCol] of neighbors) {
      const cell = this.board[nextRow]?.[nextCol];
      if (cell?.avatar !== "blocker") continue;
      cell.health -= 1;
      if (cell.health <= 0) this.board[nextRow][nextCol] = null;
    }
  }

  removeCells(cells, burst) {
    for (const key of cells) {
      const [row, col] = key.split(":").map(Number);
      const cell = this.board[row]?.[col];
      if (!cell) continue;
      const center = cellCenter(row, col);
      this.spawnParticles(center.x, center.y, cell.avatar, burst ? 9 : 5);
      this.board[row][col] = null;
    }
  }

  clusterCenter(cells) {
    const positions = [...cells].map((key) => {
      const [row, col] = key.split(":").map(Number);
      return cellCenter(row, col);
    });
    return positions.reduce((center, position) => ({
      x: center.x + position.x / positions.length,
      y: center.y + position.y / positions.length,
    }), { x: 0, y: 0 });
  }

  pickSafeAvatar(row, col) {
    const safeAvatars = this.level.avatarPool.filter((avatar) => !wouldCreateMatch(this.board, row, col, avatar));
    return randomItem(safeAvatars.length ? safeAvatars : this.level.avatarPool);
  }

  hasBreachedDanger() {
    return this.board.some((row, rowIndex) => rowIndex >= 11 && row.some(Boolean));
  }

  countRemaining() {
    return this.board.reduce((total, row) => total + row.filter(Boolean).length, 0);
  }

  selectAvailableAvatar() {
    const available = getRemainingAvatarIds(this.board);
    return available.length ? randomItem(available) : null;
  }

  refreshQueue(force = false) {
    const available = getRemainingAvatarIds(this.board);
    if (force) {
      this.currentAvatar = this.selectAvailableAvatar();
      this.nextAvatar = this.selectAvailableAvatar();
    } else {
      const queue = reconcileQueue(
        { current: this.currentAvatar, next: this.nextAvatar },
        available,
        randomItem,
      );
      this.currentAvatar = queue.current;
      this.nextAvatar = queue.next;
    }
    this.notifyQueue();
  }

  spawnParticles(x, y, avatar, count) {
    const color = AVATAR_PROFILES[avatar]?.accent ?? "#b4ff19";
    for (let index = 0; index < count; index += 1) {
      this.particles.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 210,
        vy: (Math.random() - 0.5) * 210,
        life: 0.65,
        color,
      });
    }
  }

  updateParticles(delta) {
    this.particles.forEach((particle) => {
      particle.x += particle.vx * delta;
      particle.y += particle.vy * delta;
      particle.vy += 180 * delta;
      particle.life -= delta;
    });
    this.particles = this.particles.filter((particle) => particle.life > 0);
  }

  updateFeedback(delta) {
    this.feedbackEvents.forEach((event) => {
      event.life -= delta;
    });
    this.feedbackEvents = this.feedbackEvents.filter((event) => event.life > 0);
  }

  notifyQueue() {
    this.callbacks.onQueue?.({ current: this.currentAvatar, next: this.nextAvatar });
  }

  loop(timestamp) {
    const delta = Math.min(0.03, (timestamp - this.lastFrame) / 1000);
    this.lastFrame = timestamp;
    this.animationTime = timestamp / 1000;
    this.update(delta);
    this.updateParticles(delta);
    this.updateFeedback(delta);
    this.draw();
    requestAnimationFrame(this.loop);
  }

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    this.drawBoard(ctx);
    this.drawAim(ctx);
    if (this.projectile) this.drawBubble(ctx, this.projectile.x, this.projectile.y, this.projectile.avatar);
    this.drawLauncher(ctx);
    this.drawParticles(ctx);
    this.drawFeedback(ctx);
  }

  drawBoard(ctx) {
    for (let row = 0; row < this.board.length; row += 1) {
      for (let col = 0; col < this.board[row].length; col += 1) {
        const bubble = this.board[row][col];
        if (!bubble) continue;
        const center = cellCenter(row, col);
        this.drawBubble(ctx, center.x, center.y, bubble.avatar, bubble.health);
      }
    }
  }

  drawAim(ctx) {
    if (this.projectile || this.paused) return;
    const path = calculateAimPath({
      origin: LAUNCHER,
      angle: this.aimAngle,
      maxDistance: getAimGuideDistance(this.level?.id ?? 1),
      leftWall: RADIUS,
      rightWall: WIDTH - RADIUS,
      obstacles: this.getObstacles(),
      collisionRadius: RADIUS * 1.85,
    });
    ctx.save();
    ctx.setLineDash([6, 13]);
    ctx.strokeStyle = "rgba(180,255,25,.34)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(path[0].x, path[0].y);
    for (const point of path.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.stroke();
    ctx.restore();
  }

  drawLauncher(ctx) {
    ctx.save();
    ctx.translate(LAUNCHER.x, LAUNCHER.y);
    ctx.rotate(this.aimAngle + Math.PI / 2);
    ctx.strokeStyle = "rgba(180,255,25,.58)";
    ctx.fillStyle = "rgba(180,255,25,.08)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-24, 12);
    ctx.lineTo(0, -57);
    ctx.lineTo(24, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    if (this.currentAvatar) this.drawBubble(ctx, LAUNCHER.x, LAUNCHER.y, this.currentAvatar, 1, 27);
  }

  drawBubble(ctx, x, y, avatar, health = 1, radius = RADIUS) {
    const profile = AVATAR_PROFILES[avatar];
    const color = profile?.accent ?? "#64755f";
    const initials = profile?.initials ?? (health > 1 ? "Ⅱ" : "◆");
    const gradient = ctx.createRadialGradient(x - radius * .35, y - radius * .4, 2, x, y, radius);
    gradient.addColorStop(0, `${color}cc`);
    gradient.addColorStop(.45, `${color}55`);
    gradient.addColorStop(1, "#090c09ee");
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = avatar === "blocker" ? 7 : 13;
    ctx.fillStyle = gradient;
    ctx.strokeStyle = `${color}bb`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    const artworkRadius = radius * .74;
    const image = this.avatarImages.get(avatar);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, artworkRadius, 0, Math.PI * 2);
    ctx.clip();
    if (isAvatarImageReady(image)) {
      const crop = calculateSquareCoverCrop(image);
      ctx.drawImage(
        image,
        crop.sx,
        crop.sy,
        crop.size,
        crop.size,
        x - artworkRadius,
        y - artworkRadius,
        artworkRadius * 2,
        artworkRadius * 2,
      );
    } else {
      ctx.fillStyle = "rgba(6,8,17,.72)";
      ctx.fillRect(x - artworkRadius, y - artworkRadius, artworkRadius * 2, artworkRadius * 2);
      ctx.fillStyle = "#f5f6ef";
      ctx.font = `500 ${radius * .38}px "DM Mono", monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initials, x, y + 1);
    }
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, artworkRadius, 0, Math.PI * 2);
    ctx.stroke();
    this.drawBubbleShine(ctx, x, y, radius, avatar);
    ctx.restore();
  }

  drawBubbleShine(ctx, x, y, radius, avatar) {
    if (avatar === "blocker") return;
    const shine = calculateBubbleShine({
      time: this.animationTime,
      avatar,
      x,
      y,
      reducedMotion: this.reducedMotion,
    });
    const sparkleX = x + (Math.cos(shine.angle) * radius * .66);
    const sparkleY = y + (Math.sin(shine.angle) * radius * .66);

    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(1.2, radius * .075);
    ctx.strokeStyle = `rgba(255,255,255,${shine.alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, radius * .62, -1.28, -.58);
    ctx.stroke();

    const glow = ctx.createRadialGradient(sparkleX, sparkleY, 0, sparkleX, sparkleY, radius * .2);
    glow.addColorStop(0, `rgba(255,255,255,${Math.min(1, shine.alpha + .24)})`);
    glow.addColorStop(.35, `rgba(220,255,133,${shine.alpha * .72})`);
    glow.addColorStop(1, "rgba(180,255,25,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sparkleX, sparkleY, radius * .2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawParticles(ctx) {
    ctx.save();
    for (const particle of this.particles) {
      ctx.globalAlpha = Math.max(0, particle.life / .65);
      ctx.fillStyle = particle.color;
      ctx.fillRect(particle.x, particle.y, 3, 3);
    }
    ctx.restore();
  }

  drawFeedback(ctx) {
    ctx.save();
    for (const event of this.feedbackEvents) {
      const progress = 1 - event.life / event.duration;
      const alpha = Math.min(1, event.life * 2.4);
      const radius = 42 + progress * (92 + event.intensity * 18);
      if (this.reducedMotion) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = event.color;
        ctx.font = `800 22px "DM Mono", monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(event.label, event.x, event.y - 36);
        continue;
      }
      ctx.globalAlpha = alpha * .72;
      ctx.strokeStyle = event.color;
      ctx.lineWidth = 3 - progress * 2;
      ctx.shadowColor = event.color;
      ctx.shadowBlur = 20;
      ctx.beginPath();
      ctx.arc(event.x, event.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.fillStyle = event.color;
      ctx.font = `800 ${20 + event.intensity * 5 + progress * 7}px "DM Mono", monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(event.label, event.x, event.y - 24 - progress * 56);
      ctx.globalAlpha = alpha * .8;
      for (let index = 0; index < event.intensity * 3; index += 1) {
        const angle = (Math.PI * 2 * index) / (event.intensity * 3) + progress * 2;
        const sparkleRadius = radius * (.55 + (index % 3) * .14);
        ctx.fillRect(
          event.x + Math.cos(angle) * sparkleRadius - 2,
          event.y + Math.sin(angle) * sparkleRadius - 2,
          4,
          4,
        );
      }
    }
    ctx.restore();
  }
}
