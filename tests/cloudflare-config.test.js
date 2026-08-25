import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Cloudflare Pages invokes Functions only for API routes", async () => {
  const routes = JSON.parse(await readFile(new URL("../_routes.json", import.meta.url), "utf8"));
  assert.deepEqual(routes, { version: 1, include: ["/api/*"], exclude: [] });
});

test("Cloudflare Pages static responses receive release security headers", async () => {
  const headers = await readFile(new URL("../_headers", import.meta.url), "utf8");
  assert.match(headers, /Content-Security-Policy:.*default-src 'self'/);
  assert.match(headers, /connect-src 'self'/);
  assert.match(headers, /frame-ancestors 'none'/);
  assert.match(headers, /X-Content-Type-Options: nosniff/);
  assert.match(headers, /Permissions-Policy:/);
});

test("D1 migration defines idempotent runs and ranking indexes", async () => {
  const migration = await readFile(new URL("../migrations/0001_create_leaderboard_runs.sql", import.meta.url), "utf8");
  assert.match(migration, /run_id TEXT NOT NULL UNIQUE/);
  assert.match(migration, /username_key TEXT NOT NULL/);
  assert.match(migration, /CHECK \(score BETWEEN 0 AND 10000000\)/);
  assert.match(migration, /idx_leaderboard_runs_daily/);
  assert.match(migration, /idx_leaderboard_runs_username_best/);
});

test("D1 authority migration preserves legacy rows and adds verified replay metadata", async () => {
  const migration = await readFile(new URL("../migrations/0002_add_verified_runs.sql", import.meta.url), "utf8");

  assert.match(migration, /verification_status TEXT NOT NULL DEFAULT 'legacy_unverified'/);
  assert.match(migration, /engine_version INTEGER/);
  assert.match(migration, /transcript_hash TEXT/);
  assert.match(migration, /WHERE verification_status = 'verified'/);
});

test("Cloudflare operations runbook defines rate limits, secrets, and monitoring signals", async () => {
  const runbook = await readFile(new URL("../docs/cloudflare-operations.md", import.meta.url), "utf8");

  assert.match(runbook, /http\.request\.uri\.path eq "\/api\/leaderboard\/runs\/start"/);
  assert.match(runbook, /20 requests.*600 seconds/i);
  assert.match(runbook, /http\.request\.uri\.path eq "\/api\/leaderboard\/runs"/);
  assert.match(runbook, /10 requests.*600 seconds/i);
  assert.match(runbook, /RUN_SIGNING_SECRET/);
  assert.match(runbook, /leaderboard_replay/);
  assert.match(runbook, /replayDurationMs/);
  assert.match(runbook, /verification_status = 'verified'/);
});
