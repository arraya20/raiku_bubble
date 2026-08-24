import { BubbleArena } from "./arena.js?v=leaderboard-live-1";
import { AVATAR_PROFILES, LEVELS } from "./levels.js?v=leaderboard-live-1";
import { completeLevel, createRun, loseLife } from "./session.js?v=leaderboard-live-1";
import { getSoundProfile, triggerHaptic } from "./feedback.js?v=leaderboard-live-1";
import { getComboTimeBonus } from "./game.js?v=leaderboard-live-1";
import { createLeaderboardService, createRunRecord } from "./leaderboard.js?v=leaderboard-live-1";
import { createRandomUsername, loadStoredUsername, saveUsername, validateUsername } from "./player.js?v=leaderboard-live-1";
import { FeedbackSound } from "./sound.js?v=leaderboard-live-1";

const LEVEL_NAMES = [
  "Signal Calibration", "Wideband Drift", "Fourth Frequency", "Static Interference", "Falling Horizon",
  "Branch Protocol", "Armored Relay", "Narrow Channel", "Rapid Descent", "Command Nexus",
];

const RANKINGS = [
  ["01", "AL", "Alyx", "Sector 10", "84,920", "#b4ff19"],
  ["02", "RI", "Rin", "Sector 10", "79,340", "#ff2f92"],
  ["03", "SO", "Sora", "Sector 09", "71,880", "#e5ad2a"],
  ["04", "KA", "Kaito", "Sector 09", "68,210", "#8e7dff"],
  ["05", "EM", "Ember", "Sector 08", "64,750", "#69e9ff"],
  ["06", "LU", "Lune", "Sector 08", "61,440", "#b4ff19"],
  ["07", "ZE", "Zero", "Sector 07", "57,920", "#ff2f92"],
  ["08", "MI", "Miko", "Sector 07", "54,080", "#e5ad2a"],
];
const RANKING_COLORS = ["#b4ff19", "#ff2f92", "#e5ad2a", "#8e7dff", "#69e9ff"];

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const formatScore = (score) => Math.round(score).toLocaleString("en-US");
const padScore = (score) => Math.round(score).toString().padStart(6, "0");
const formatTime = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.ceil(seconds % 60)).padStart(2, "0")}`;

let run = createRun();
let attemptScore = 0;
let attemptCleared = 0;
let attemptRemaining = 0;
let attemptTotal = 0;
let timeLeft = LEVELS[0].timeLimit;
let paused = true;
let timerId = null;
let feedbackEnabled = true;
let username = loadStoredUsername();
let usernameTouched = false;
let leaderboardRequestId = 0;
const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
const feedbackSound = new FeedbackSound();
const leaderboard = createLeaderboardService();

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[character]);
}

function rankingMarkup(rows) {
  return rows.map(([rank, initials, name, sector, score, color]) => `
    <li>
      <span class="rank-number">${escapeHtml(rank)}</span>
      <span class="rank-avatar" style="--avatar-color:${escapeHtml(color)}">${escapeHtml(initials)}</span>
      <span class="rank-name">${escapeHtml(name)}<small>${escapeHtml(sector)}</small></span>
      <span class="rank-score">${escapeHtml(score)}</span>
    </li>
  `).join("");
}

function rankingRows(entries) {
  return entries.map((entry, index) => [
    String(entry.rank).padStart(2, "0"),
    entry.username.slice(0, 2).toUpperCase(),
    entry.username,
    `Sector ${String(entry.highestStage).padStart(2, "0")}`,
    formatScore(entry.score),
    RANKING_COLORS[index % RANKING_COLORS.length],
  ]);
}

function renderRankings() {
  $("#home-ranking").innerHTML = rankingMarkup(RANKINGS.slice(0, 5));
  $("#full-ranking").innerHTML = rankingMarkup(RANKINGS);
}

async function loadLeaderboard(period = "daily") {
  const requestId = ++leaderboardRequestId;
  $$(".tabs [data-period]").forEach((tab) => tab.classList.toggle("is-active", tab.dataset.period === period));
  $("#full-ranking").setAttribute("aria-busy", "true");
  try {
    const entries = await leaderboard.list({ period, limit: 8 });
    if (requestId !== leaderboardRequestId) return;
    const rows = rankingRows(entries);
    $("#full-ranking").innerHTML = rows.length
      ? rankingMarkup(rows)
      : '<li class="ranking-empty">NO RUN SIGNALS YET</li>';
    if (period === "daily" && rows.length) $("#home-ranking").innerHTML = rankingMarkup(rows.slice(0, 5));
  } catch {
    if (requestId === leaderboardRequestId) $("#full-ranking").innerHTML = rankingMarkup(RANKINGS);
  } finally {
    if (requestId === leaderboardRequestId) $("#full-ranking").removeAttribute("aria-busy");
  }
}

function openLeaderboard(period = "daily") {
  showScreen("leaderboard");
  loadLeaderboard(period);
}

function showScreen(name) {
  $$("[data-screen]").forEach((screen) => screen.classList.toggle("is-active", screen.dataset.screen === name));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderLives() {
  $$('[data-lives]').forEach((container) => {
    container.innerHTML = Array.from({ length: 3 }, (_, index) => `<i class="life ${index >= run.lives ? "is-lost" : ""}"></i>`).join("");
  });
}

function currentLevel() {
  return LEVELS[run.levelIndex];
}

function renderBriefing() {
  const level = currentLevel();
  const hazard = level.blocker === "armored" ? "ARMORED" : level.blocker ? "STATIC" : "NONE";
  $(".sector-number").textContent = String(level.id).padStart(2, "0");
  $("#briefing-title").textContent = LEVEL_NAMES[run.levelIndex];
  $("#briefing-time").textContent = formatTime(level.timeLimit);
  $("#briefing-target").textContent = "CLEAR ALL";
  $("#briefing-avatars").textContent = `${String(level.avatarPool.length).padStart(2, "0")} TYPES`;
  $("#briefing-hazard").textContent = hazard;
  $("[data-action='start'] b").textContent = String(level.id).padStart(2, "0");
  renderLives();
  showScreen("briefing");
}

function usernameMessage(value) {
  return validateUsername(value).valid ? "" : "Use 3–16 letters, numbers, or underscores.";
}

function renderOperatorBadge(value = username) {
  const badge = $("#operator-badge");
  badge.hidden = !value;
  $("#operator-name").textContent = value;
}

function updateUsernameForm() {
  const input = $("#operator-username");
  const { valid, value } = validateUsername(input.value);
  const message = valid || !usernameTouched ? "" : usernameMessage(value);
  $("#username-error").textContent = message;
  input.setAttribute("aria-invalid", String(Boolean(message)));
  $("#identity-form button[type='submit']").disabled = !valid;
  renderOperatorBadge(valid ? value : username);
}

function renderUsernameForm() {
  const input = $("#operator-username");
  input.value = username;
  usernameTouched = false;
  updateUsernameForm();
}

function renderGameHud() {
  const level = currentLevel();
  $("#mission-level").textContent = `LV.${String(level.id).padStart(2, "0")}`;
  $("#mission-name").textContent = LEVEL_NAMES[run.levelIndex];
  $("#level-number").textContent = String(level.id).padStart(2, "0");
  $("#cleared-count").textContent = attemptRemaining;
  $("#objective-bar").style.width = `${attemptTotal ? Math.min(100, (attemptTotal - attemptRemaining) / attemptTotal * 100) : 0}%`;
  $("#score").textContent = padScore(run.score + attemptScore);
  $("#timer").textContent = formatTime(timeLeft);
  $("#timer-bar").style.width = `${Math.min(100, Math.max(0, timeLeft / level.timeLimit * 100))}%`;
  $("#combo").textContent = `× ${Math.max(1, arena.combo)}`;
  $("#live-rank").textContent = Math.max(4, 24 - Math.floor((run.score + attemptScore) / 3500));
  renderLives();
}

function renderQueue({ next }) {
  if (!next) return;
  const profile = AVATAR_PROFILES[next];
  const image = $("#next-avatar-image");
  const initials = $("#next-bubble-initials");
  initials.textContent = profile.initials;
  initials.hidden = false;
  image.hidden = true;
  image.alt = `${profile.name} avatar`;
  image.onload = () => {
    image.hidden = false;
    initials.hidden = true;
  };
  image.onerror = () => {
    image.hidden = true;
    initials.hidden = false;
  };
  image.src = profile.imageSrc;
  $("#next-bubble").style.borderColor = profile.accent;
  $("#next-bubble").style.boxShadow = `inset 0 0 15px ${profile.accent}33, 0 0 20px ${profile.accent}22`;
  $("#next-name").textContent = profile.name.toUpperCase();
}

function pulseHud(feedback) {
  for (const selector of ["#score", "#combo"]) {
    const element = $(selector);
    element.classList.remove("is-celebrating", "intensity-1", "intensity-2", "intensity-3", "intensity-4");
    void element.offsetWidth;
    element.classList.add("is-celebrating", `intensity-${feedback.intensity}`);
  }
}

function renderFeedbackToggle() {
  const toggle = $(".sound-toggle");
  toggle.classList.toggle("is-muted", !feedbackEnabled);
  toggle.setAttribute("aria-label", feedbackEnabled ? "Disable sound and haptic feedback" : "Enable sound and haptic feedback");
}

function impactPulse(intensity) {
  if (reducedMotion) return;
  document.body.classList.remove("is-impacting", "impact-1", "impact-2", "impact-3", "impact-4");
  void document.body.offsetWidth;
  document.body.classList.add("is-impacting", `impact-${intensity}`);
}

function clearTimer() {
  if (timerId) window.clearInterval(timerId);
  timerId = null;
}

function startTimer() {
  clearTimer();
  let lastTick = performance.now();
  timerId = window.setInterval(() => {
    if (paused) {
      lastTick = performance.now();
      return;
    }
    const now = performance.now();
    timeLeft -= (now - lastTick) / 1000;
    lastTick = now;
    if (timeLeft <= 0) {
      timeLeft = 0;
      renderGameHud();
      failAttempt();
      return;
    }
    renderGameHud();
  }, 100);
}

function startLevel() {
  const level = currentLevel();
  attemptScore = 0;
  attemptCleared = 0;
  timeLeft = level.timeLimit;
  paused = false;
  $("#pause-overlay").hidden = true;
  showScreen("game");
  arena.start(level);
  attemptTotal = arena.countRemaining();
  attemptRemaining = attemptTotal;
  renderGameHud();
  startTimer();
}

function pauseGame(force) {
  if (!$('[data-screen="game"]').classList.contains("is-active")) return;
  paused = typeof force === "boolean" ? force : !paused;
  arena.setPaused(paused);
  $("#pause-overlay").hidden = !paused;
}

function failAttempt() {
  if (paused && !timerId) return;
  paused = true;
  arena.setPaused(true);
  clearTimer();
  run = loseLife(run);
  if (run.status === "gameover") {
    submitEndedRun("gameover", currentLevel().id);
    $("#final-score").textContent = formatScore(run.score);
    $("#final-rank").textContent = `#${Math.max(4, 24 - Math.floor(run.score / 3500))}`;
    $("#top-sector").textContent = String(currentLevel().id).padStart(2, "0");
    $("#final-combo").textContent = `×${run.bestCombo}`;
    renderLives();
    showScreen("gameover");
  } else {
    renderBriefing();
  }
}

function completeAttempt(details) {
  if (paused) return;
  paused = true;
  arena.setPaused(true);
  clearTimer();
  const timeBonus = Math.ceil(timeLeft) * 50;
  const result = {
    score: attemptScore + timeBonus,
    bestCombo: details.bestCombo,
    cleared: details.cleared,
    timeBonus,
    completedLevel: currentLevel().id,
  };
  run = completeLevel(run, result);
  $("#result-level").textContent = String(result.completedLevel).padStart(2, "0");
  $("#result-score").textContent = formatScore(result.score);
  $("#result-cleared").textContent = result.cleared;
  $("#result-time").textContent = `+${formatScore(timeBonus)}`;
  $("#result-combo").textContent = `×${details.bestCombo}`;
  const victory = run.status === "victory";
  if (victory) submitEndedRun("victory", result.completedLevel);
  $("[data-action='continue'] span").textContent = victory ? "VIEW FINAL RANKING" : "CONTINUE TO SECTOR";
  $("#next-level-label").textContent = victory ? "✓" : String(currentLevel().id).padStart(2, "0");
  showScreen("result");
}

const arena = new BubbleArena($("#game-canvas"), {
  onQueue: renderQueue,
  onMatch({ cleared, score, combo }) {
    attemptCleared += cleared;
    attemptScore += score;
    timeLeft += getComboTimeBonus(combo);
    renderGameHud();
  },
  onBoardChange({ remaining }) {
    attemptRemaining = remaining;
    renderGameHud();
  },
  onFeedback(feedback) {
    pulseHud(feedback);
    impactPulse(feedback.intensity);
    feedbackSound.play(getSoundProfile(feedback.intensity), feedbackEnabled);
    triggerHaptic(reducedMotion ? [20] : feedback.haptic, feedbackEnabled);
  },
  onComplete: completeAttempt,
  onDanger: failAttempt,
});

function submitEndedRun(outcome, highestStage) {
  if (!username) return;
  const record = createRunRecord({
    username,
    score: run.score,
    highestStage,
    bestCombo: run.bestCombo,
    outcome,
  });
  leaderboard.submit(record).catch(() => {});
}

function beginRun() {
  clearTimer();
  arena.setPaused(true);
  run = createRun();
  renderBriefing();
}

function handleAction(action, control) {
  if (action === "home") {
    clearTimer();
    paused = true;
    arena.setPaused(true);
    showScreen("home");
    renderUsernameForm();
  } else if (action === "retry") {
    showScreen("home");
    renderUsernameForm();
    requestAnimationFrame(() => $("#operator-username").focus());
  } else if (action === "randomize") {
    $("#operator-username").value = createRandomUsername();
    usernameTouched = true;
    updateUsernameForm();
  } else if (action === "leaderboard") {
    openLeaderboard("daily");
  } else if (action === "leaderboard-period") {
    loadLeaderboard(control.dataset.period);
  } else if (action === "start") {
    startLevel();
  } else if (action === "continue") {
    if (run.status === "victory") openLeaderboard("daily");
    else renderBriefing();
  } else if (action === "pause") {
    pauseGame();
  } else if (action === "feedback") {
    feedbackEnabled = !feedbackEnabled;
    renderFeedbackToggle();
  }
}

document.addEventListener("click", (event) => {
  const control = event.target.closest("[data-action]");
  if (!control) return;
  event.preventDefault();
  handleAction(control.dataset.action, control);
});

document.addEventListener("pointerdown", () => feedbackSound.enable(), { once: true });

$("#identity-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("#operator-username");
  if (!validateUsername(input.value).valid) {
    usernameTouched = true;
    updateUsernameForm();
    input.focus();
    return;
  }
  username = input.value;
  saveUsername(username);
  renderOperatorBadge();
  beginRun();
});

$("#operator-username").addEventListener("input", () => {
  usernameTouched = true;
  updateUsernameForm();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseGame(true);
});
window.addEventListener("blur", () => pauseGame(true));
$("#pause-overlay").addEventListener("click", () => pauseGame(false));

renderRankings();
renderLives();
renderFeedbackToggle();
renderUsernameForm();
