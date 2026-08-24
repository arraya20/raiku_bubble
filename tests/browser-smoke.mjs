import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const baseURL = "http://127.0.0.1:4187";
const screenshotDir = "/tmp/raiku-bubble-screens";
const localChromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  || (existsSync(localChromePath) ? localChromePath : undefined);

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
  await page.route("**/api/leaderboard?*", async (route) => {
    const period = new URL(route.request().url()).searchParams.get("period");
    requestedPeriods.push(period);
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          period,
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
  await page.getByRole("button", { name: "ALL TIME" }).click();
  await page.waitForFunction(() => document.querySelector(".tabs button:last-child").classList.contains("is-active"));
  assert.deepEqual(requestedPeriods, ["daily", "allTime"]);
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

  const canvas = page.getByRole("img", { name: "Raiku Bubble play field" });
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
  await page.getByRole("img", { name: "Raiku Bubble play field" }).waitFor();
  await waitForActiveScreen(page);
  await page.screenshot({ path: `${screenshotDir}/mobile-game.png`, fullPage: true });
  console.log("mobile: game rendered");

  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  await context.close();
}

try {
  await verifyDesktop();
  await verifyMobile();
  console.log(`Browser smoke checks passed. Screenshots: ${screenshotDir}`);
} finally {
  await browser.close();
}
