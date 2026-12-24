import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

import {
  handleBestScore,
  handleListLeaderboard,
  handleStartRun,
  handleSubmitRun,
} from "../server/leaderboard-api.js";

const baseURL = "http://127.0.0.1:4187";
const screenshotDir = "/tmp/raiku-bubble-screens";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
const RUN_SECRET = "e2e-only-run-signing-secret-with-32-bytes";
const RUN_ID = "5a6a88fc-0ec8-4e31-8f16-72b452fb1f52";

function createE2EDb(initialRows = []) {
  const rows = [...initialRows];
  return {
    rows,
    prepare(sql) {
      let bindings = [];
      return {
        bind(...values) {
          bindings = values;
          return this;
        },
        async run() {
          if (!/INSERT INTO bubble_runs/i.test(sql)) throw new Error("Unsupported E2E write");
          if (rows.some((row) => row.runId === bindings[0])) return { meta: { changes: 0 } };
          rows.push({
            runId: bindings[0], username: bindings[1], usernameKey: bindings[2], score: bindings[3],
            highestStage: bindings[4], bestCombo: bindings[5], outcome: bindings[6], completedAt: bindings[7],
            seed: bindings[8], engineVersion: bindings[9], transcriptHash: bindings[10], verificationStatus: bindings[11],
          });
          return { meta: { changes: 1 } };
        },
        async all() {
          const verified = rows
            .filter((row) => row.verificationStatus === "verified")
            .sort((left, right) => right.score - left.score)
            .slice(0, bindings.at(-1))
            .map(({ username, score, highestStage, bestCombo, outcome, completedAt }) => (
              { username, score, highestStage, bestCombo, outcome, completedAt }
            ));
          return { results: verified };
        },
        async first() {
          if (/transcript_hash AS transcriptHash/i.test(sql)) {
            const row = rows.find((entry) => entry.runId === bindings[0]);
            return row ? { transcriptHash: row.transcriptHash } : null;
          }
          const scores = rows
            .filter((row) => row.usernameKey === bindings[0] && row.verificationStatus === "verified")
            .map((row) => row.score);
          return { score: scores.length ? Math.max(...scores) : null };
        },
      };
    },
  };
}

function playwrightRequest(request) {
  const body = request.postData();
  return new Request(request.url(), {
    method: request.method(),
    headers: request.headers(),
    ...(body === null ? {} : { body }),
  });
}

async function fulfillWorkerResponse(route, response) {
  await route.fulfill({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  });
}

async function mockRunApi(page, { db = createE2EDb(), onSubmission = () => {} } = {}) {
  const env = { DB: db, RUN_SIGNING_SECRET: RUN_SECRET };
  await page.route("**/api/leaderboard/runs/start", async (route) => fulfillWorkerResponse(route, await handleStartRun({
    request: playwrightRequest(route.request()),
    env,
    now: () => new Date("2026-08-25T00:00:00.000Z"),
    randomUUID: () => RUN_ID,
    randomSeed: () => 20260825,
  })));
  await page.route("**/api/leaderboard/runs", async (route) => {
    onSubmission(JSON.parse(route.request().postData() ?? "{}"));
    await fulfillWorkerResponse(route, await handleSubmitRun({
      request: playwrightRequest(route.request()),
      env,
      now: () => new Date("2026-08-25T00:10:00.000Z"),
    }));
  });
  await page.route("**/api/leaderboard/best?*", async (route) => fulfillWorkerResponse(route, await handleBestScore({
    request: playwrightRequest(route.request()), env,
  })));
  await page.route("**/api/leaderboard?*", async (route) => fulfillWorkerResponse(route, await handleListLeaderboard({
    request: playwrightRequest(route.request()), env, now: () => new Date("2026-08-25T12:00:00.000Z"),
  })));
  return db;
}

async function installTerminalFlowFixtures(page) {
  await page.route("**/src/main.js?*", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    await route.fulfill({
      response,
      contentType: "text/javascript; charset=utf-8",
      body: `${source}\n
globalThis.__raikuE2E = {
  forceTimeout() {
    if (!document.querySelector('[data-screen="game"]').classList.contains('is-active')) startLevel();
    timeLeft = 0;
    failAttempt();
  },
  prepareVictory() {
    clearTimer();
    arena.setPaused(true);
    challenge = null;
    transcript = [];
    authority = createAuthoritativeRun({
      seed: 11,
      levels: [{ id: 1, timeLimit: 90, rows: 1, avatarPool: ['nova'], objective: { type: 'clearAll' }, blocker: null }],
    });
    authority.level.board.forEach((row) => row.fill(null));
    authority.level.board[0][4] = { avatar: 'nova', health: 1 };
    authority.level.board[0][5] = { avatar: 'nova', health: 1 };
    authority.level.queue = { current: 'nova', next: 'nova' };
    syncRun();
    renderBriefing();
  },
};`,
    });
  });
}

async function waitForActiveScreen(page) {
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".screen.is-active")).opacity === "1");
}

await mkdir(screenshotDir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});

function monitorPageErrors(page) {
  const errors = [];
  const localOrigin = new URL(baseURL).origin;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (new URL(response.url()).origin === localOrigin && response.status() >= 400) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on("requestfailed", (request) => {
    if (new URL(request.url()).origin === localOrigin) {
      errors.push(`${request.failure()?.errorText ?? "request failed"} ${request.url()}`);
    }
  });
  return errors;
}

async function verifyDesktop() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = monitorPageErrors(page);
  const requestedPeriods = [];
  await mockRunApi(page);
  await page.route("**/api/leaderboard?*", async (route) => {
    const period = new URL(route.request().url()).searchParams.get("period");
    requestedPeriods.push(period);
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          period,
          source: "verified",
          entries: [{ rank: 1, username: "RemoteAce", score: 99000, highestStage: 10, bestCombo: 12, outcome: "victory", completedAt: "2026-08-24T03:00:00.000Z" }],
        },
      }),
    });
  });

  await page.goto(baseURL);
  await page.getByRole("heading", { name: /Match the faces/i }).waitFor();
  await waitForActiveScreen(page);
  const faviconHref = await page.locator('link[rel~="icon"]').getAttribute("href");
  assert.ok(faviconHref, "favicon link is missing");
  const faviconResponse = await page.request.get(new URL(faviconHref, baseURL).href);
  assert.equal(faviconResponse.status(), 200, "favicon must load without a resource error");
  const operatorBadge = page.getByLabel("Active operator");
  assert.equal(await operatorBadge.isVisible(), false);
  const feedbackToggle = page.getByRole("button", { name: "Disable sound and haptic feedback" });
  await feedbackToggle.click();
  await page.getByRole("button", { name: "Enable sound and haptic feedback" }).waitFor();
  await page.getByRole("button", { name: "Enable sound and haptic feedback" }).click();
  await feedbackToggle.waitFor();
  await page.screenshot({ path: `${screenshotDir}/desktop-home.png`, fullPage: true });
  console.log("desktop: home rendered");

  await page.getByRole("button", { name: "View rankings" }).click();
  await page.getByRole("heading", { name: "Top Operators" }).waitFor();
  await page.locator("#full-ranking .rank-name", { hasText: "RemoteAce" }).waitFor();
  await page.getByRole("tab", { name: "ALL TIME" }).click();
  await page.waitForFunction(() => document.querySelector(".tabs button:last-child").classList.contains("is-active"));
  // The home page loads the daily board once by itself.
  assert.deepEqual(requestedPeriods, ["daily", "daily", "allTime"]);
  await page.getByRole("button", { name: "Close leaderboard" }).click();
  await page.getByRole("heading", { name: /Match the faces/i }).waitFor();
  console.log("desktop: remote leaderboard rendered");

  const username = page.getByLabel("Operator username");
  await username.waitFor();
  await page.getByRole("button", { name: "Randomize username" }).click();
  const generatedUsername = await username.inputValue();
  assert.match(generatedUsername, /^[A-Za-z0-9_]{3,16}$/);
  await operatorBadge.waitFor();
  assert.equal(await page.locator("#operator-name").textContent(), generatedUsername);
  await page.getByRole("button", { name: /Enter the deck/i }).click();
  await page.getByRole("heading", { name: "Signal Calibration" }).waitFor();
  assert.equal(await page.locator("#operator-name").textContent(), generatedUsername);
  await page.getByRole("link", { name: "Raiku Bubble home" }).click();
  await username.waitFor();
  assert.equal(await username.inputValue(), generatedUsername);
  await page.getByRole("button", { name: /Enter the deck/i }).click();
  await page.getByRole("heading", { name: "Signal Calibration" }).waitFor();
  await page.getByText("CLEAR ALL", { exact: true }).waitFor();
  await waitForActiveScreen(page);
  console.log("desktop: briefing opened");
  await page.getByRole("button", { name: /Start sector/i }).click();

  const canvas = page.getByRole("application", { name: "Raiku Bubble play field" });
  await canvas.waitFor();
  await page.getByText("BUBBLES REMAINING", { exact: true }).waitFor();
  await page.waitForFunction(() => {
    const gameCanvas = document.querySelector("#game-canvas");
    const pixels = gameCanvas.getContext("2d").getImageData(0, 0, gameCanvas.width, gameCanvas.height).data;
    return pixels.some((channel) => channel !== 0);
  });
  await waitForActiveScreen(page);
  console.log("desktop: canvas rendered");
  await page.screenshot({ path: `${screenshotDir}/desktop-game.png`, fullPage: true });

  const box = await canvas.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.9);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.32, box.y + box.height * 0.25, { steps: 8 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Pause game" }).click();
  await page.getByText("TRANSMISSION PAUSED").waitFor();
  await page.screenshot({ path: `${screenshotDir}/desktop-pause.png`, fullPage: true });
  console.log("desktop: shot and pause verified");

  assert.deepEqual(errors, []);
  await context.close();
}

async function verifyMobile() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = monitorPageErrors(page);
  await mockRunApi(page);

  await page.goto(baseURL);
  await page.getByRole("heading", { name: /Match the faces/i }).waitFor();
  await waitForActiveScreen(page);
  await page.getByLabel("Operator username").fill("Mira_08");
  await page.getByRole("button", { name: /Enter the deck/i }).click();
  await page.getByRole("heading", { name: "Signal Calibration" }).waitFor();
  await waitForActiveScreen(page);
  const navLayout = await page.evaluate(() => {
    const brand = document.querySelector(".brand").getBoundingClientRect();
    const operator = document.querySelector(".operator-badge").getBoundingClientRect();
    const sound = document.querySelector(".sound-toggle").getBoundingClientRect();
    return {
      brandOperatorGap: operator.left - brand.right,
      operatorSoundGap: sound.left - operator.right,
    };
  });
  assert.ok(navLayout.brandOperatorGap >= 8, `mobile brand/operator overlap: ${navLayout.brandOperatorGap}px`);
  assert.ok(navLayout.operatorSoundGap >= 8, `mobile operator/sound overlap: ${navLayout.operatorSoundGap}px`);
  await page.screenshot({ path: `${screenshotDir}/mobile-briefing.png`, fullPage: true });
  console.log("mobile: briefing rendered");

  await page.getByRole("button", { name: /Start sector/i }).click();
  await page.getByRole("application", { name: "Raiku Bubble play field" }).waitFor();
  await waitForActiveScreen(page);
  await page.screenshot({ path: `${screenshotDir}/mobile-game.png`, fullPage: true });
  console.log("mobile: game rendered");

  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  await context.close();
}

async function verifyInvalidApiPayload() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await mockRunApi(page);
  await page.goto(baseURL);

  const result = await page.evaluate(async () => {
    const response = await fetch("/api/leaderboard/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "Nova_42", score: 9_999_999, actions: [] }),
    });
    return { status: response.status, body: await response.json() };
  });

  assert.equal(result.status, 422);
  assert.equal(result.body.error.code, "VALIDATION_ERROR");
  console.log("api: invalid payload rejected by live handler");
  await context.close();
}

async function verifyGameOverAndLiveSubmit() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const submissions = [];
  const db = createE2EDb();
  await installTerminalFlowFixtures(page);
  await mockRunApi(page, { db, onSubmission: (submission) => submissions.push(submission) });
  await page.goto(baseURL);
  await page.getByLabel("Operator username").fill("Nova_42");
  await page.getByRole("button", { name: /Enter the deck/i }).click();
  await page.getByRole("heading", { name: "Signal Calibration" }).waitFor();

  await page.evaluate(() => globalThis.__raikuE2E.forceTimeout());
  await page.evaluate(() => globalThis.__raikuE2E.forceTimeout());
  await page.evaluate(() => globalThis.__raikuE2E.forceTimeout());

  await page.getByRole("heading", { name: "Run Terminated" }).waitFor();
  // The board reloads right after a verified run and replaces its announcement, so wait for the stored run.
  for (let tries = 0; db.rows.length === 0 && tries < 100; tries += 1) await page.waitForTimeout(50);
  assert.equal(submissions.length, 1);
  assert.equal("score" in submissions[0], false);
  assert.deepEqual(submissions[0].actions, [
    { type: "timeout" },
    { type: "timeout" },
    { type: "timeout" },
  ]);
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].score, 0);
  assert.equal(db.rows[0].verificationStatus, "verified");
  console.log("game over: verified transcript submitted live");
  await context.close();
}

async function verifyVictoryFlow() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await installTerminalFlowFixtures(page);
  await mockRunApi(page);
  await page.goto(baseURL);
  await page.getByLabel("Operator username").fill("Mira_08");
  await page.getByRole("button", { name: /Enter the deck/i }).click();
  await page.getByRole("heading", { name: "Signal Calibration" }).waitFor();
  await page.evaluate(() => globalThis.__raikuE2E.prepareVictory());
  await page.getByRole("button", { name: /Start sector/i }).click();

  const canvas = page.getByRole("application", { name: "Raiku Bubble play field" });
  await canvas.focus();
  await page.keyboard.press("Space");
  await page.getByText("VIEW FINAL RANKING", { exact: true }).waitFor();
  assert.equal(await page.locator("#game-announcer").textContent(), "Victory. Offline score 4875 is not ranked.");
  console.log("victory: deterministic final clear reached result screen");
  await context.close();
}

async function verifyKeyboardNavigation() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await mockRunApi(page);
  await page.goto(baseURL);
  const username = page.getByLabel("Operator username");
  await username.fill("Kai_09");
  await username.focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Randomize username");
  await page.keyboard.press("Tab");
  assert.match(await page.evaluate(() => document.activeElement.textContent), /ENTER THE DECK/);
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Signal Calibration" }).waitFor();
  await page.keyboard.press("Tab");
  assert.match(await page.evaluate(() => document.activeElement.textContent), /START SECTOR/);
  await page.keyboard.press("Enter");

  const canvas = page.getByRole("application", { name: "Raiku Bubble play field" });
  await canvas.waitFor();
  await page.waitForFunction(() => document.activeElement.id === "game-canvas");
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector("#game-announcer").textContent.startsWith("Aim "));
  await page.keyboard.press("p");
  await page.getByText("TRANSMISSION PAUSED").waitFor();
  await page.keyboard.press("p");
  assert.equal(await page.locator("#pause-overlay").isHidden(), true);
  console.log("keyboard: home, briefing, aim, and pause navigation verified");
  await context.close();
}

async function verifyButtonRipple() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(baseURL);
  const randomizeButton = page.getByRole("button", { name: "Randomize username" });
  await randomizeButton.hover();
  await page.waitForFunction(() => Number.parseFloat(getComputedStyle(
    document.querySelector("button[data-action='randomize']"),
    "::before",
  ).opacity) > 0.9);
  console.log("buttons: hover ripple rendered");
  await context.close();
}

try {
  await verifyDesktop();
  await verifyMobile();
  await verifyInvalidApiPayload();
  await verifyGameOverAndLiveSubmit();
  await verifyVictoryFlow();
  await verifyKeyboardNavigation();
  await verifyButtonRipple();
  console.log(`Browser smoke checks passed. Screenshots: ${screenshotDir}`);
} finally {
  await browser.close();
}
