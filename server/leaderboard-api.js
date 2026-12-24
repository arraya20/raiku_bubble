import { ENGINE_VERSION, MAX_RUN_ACTIONS, replayRun } from "../src/authoritative-run.js";
import { forget, remember } from "./board-cache.js";

const MAX_BODY_BYTES = 65_536;
const RUN_TTL_MS = 60 * 60 * 1_000;
const MAX_LIST_LIMIT = 50;
const START_RATE_LIMIT = { limit: 20, windowMs: 600_000 };
const SUBMIT_RATE_LIMIT = { limit: 10, windowMs: 600_000 };
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RUN_FIELDS = new Set(["username", "token", "actions"]);
const TOKEN_FIELDS = new Set(["runId", "seed", "engineVersion", "issuedAt", "expiresAt"]);
const RATE_LIMIT_STATE = globalThis.__leaderboardRateLimitState ??= new Map();

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "x-content-type-options": "nosniff",
};

function jsonResponse(body, status = 200, cacheControl = "no-store", request = null) {
  const response = Response.json(body, {
    status,
    headers: { ...JSON_HEADERS, "cache-control": cacheControl },
  });
  if (request) {
    try {
      response.headers.set("access-control-allow-origin", new URL(request.url).origin);
    } catch {
      // ignore invalid request URLs
    }
  }
  return response;
}

function apiError(status, code, message, request = null) {
  return jsonResponse({ error: { code, message } }, status, "no-store", request);
}

function isIntegerBetween(value, minimum, maximum) {
  return Number.isInteger(value) && value >= minimum && value <= maximum;
}

function isIsoTimestamp(value) {
  if (typeof value !== "string" || value.length > 40) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error("invalid base64url");
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

async function importSigningKey(secret, cryptoImpl) {
  return cryptoImpl.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function issueToken(claims, secret, cryptoImpl = globalThis.crypto) {
  const payloadBytes = new TextEncoder().encode(JSON.stringify(claims));
  const signature = await cryptoImpl.subtle.sign("HMAC", await importSigningKey(secret, cryptoImpl), payloadBytes);
  return `${encodeBase64Url(payloadBytes)}.${encodeBase64Url(new Uint8Array(signature))}`;
}

function validateClaims(claims) {
  return claims
    && typeof claims === "object"
    && !Array.isArray(claims)
    && Object.keys(claims).length === TOKEN_FIELDS.size
    && Object.keys(claims).every((field) => TOKEN_FIELDS.has(field))
    && UUID_PATTERN.test(claims.runId ?? "")
    && isIntegerBetween(claims.seed, 1, 0xffffffff)
    && claims.engineVersion === ENGINE_VERSION
    && isIsoTimestamp(claims.issuedAt)
    && isIsoTimestamp(claims.expiresAt)
    && Date.parse(claims.expiresAt) - Date.parse(claims.issuedAt) === RUN_TTL_MS;
}

async function verifyToken(token, secret, cryptoImpl = globalThis.crypto) {
  try {
    const [payloadPart, signaturePart, extra] = token.split(".");
    if (!payloadPart || !signaturePart || extra) return null;
    const payloadBytes = decodeBase64Url(payloadPart);
    const signatureBytes = decodeBase64Url(signaturePart);
    const validSignature = await cryptoImpl.subtle.verify(
      "HMAC",
      await importSigningKey(secret, cryptoImpl),
      signatureBytes,
      payloadBytes,
    );
    if (!validSignature) return null;
    const claims = JSON.parse(new TextDecoder().decode(payloadBytes));
    return validateClaims(claims) ? claims : null;
  } catch {
    return null;
  }
}

async function hashTranscript(actions, cryptoImpl = globalThis.crypto) {
  const bytes = new TextEncoder().encode(JSON.stringify(actions));
  const digest = await cryptoImpl.subtle.digest("SHA-256", bytes);
  return encodeBase64Url(new Uint8Array(digest));
}

function isRunActionShape(action) {
  if (!action || typeof action !== "object" || Array.isArray(action)) return false;
  if (action.type === "timeout") {
    return Object.keys(action).length === 1;
  }
  if (action.type === "shot") {
    return Object.keys(action).length === 2 && Number.isInteger(action.angle);
  }
  return false;
}

export function validateRunPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return { valid: false };
  if (Object.keys(payload).length !== RUN_FIELDS.size || Object.keys(payload).some((field) => !RUN_FIELDS.has(field))) {
    return { valid: false };
  }
  if (!USERNAME_PATTERN.test(payload.username ?? "")) return { valid: false };
  if (typeof payload.token !== "string" || payload.token.length < 32 || payload.token.length > 2_048) return { valid: false };
  if (!Array.isArray(payload.actions) || payload.actions.length === 0 || payload.actions.length > MAX_RUN_ACTIONS) return { valid: false };
  if (!payload.actions.every(isRunActionShape)) return { valid: false };
  return { valid: true, data: payload };
}

async function readJsonBody(request) {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return { error: apiError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json", request) };
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return { error: apiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large", request) };
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return { error: apiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large", request) };
  }

  try {
    return { data: JSON.parse(text) };
  } catch {
    return { error: apiError(400, "INVALID_JSON", "Request body must be valid JSON", request) };
  }
}

function clientIp(request) {
  const forwarded = request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-real-ip")
    ?? request.headers.get("x-forwarded-for")
    ?? "";
  return forwarded.split(",")[0].trim() || "anonymous";
}

function enforceRateLimit({ request, key, limit, windowMs, logger = console }) {
  const ip = clientIp(request);
  const now = Date.now();
  const bucketKey = `${key}:${ip}`;
  const recent = RATE_LIMIT_STATE.get(bucketKey) ?? [];
  const valid = recent.filter((timestamp) => timestamp > now - windowMs);
  valid.push(now);
  if (valid.length > limit) {
    RATE_LIMIT_STATE.set(bucketKey, valid);
    logger.warn?.({ event: "rate_limit", key, ip, limit, windowMs, count: valid.length });
    return false;
  }
  RATE_LIMIT_STATE.set(bucketKey, valid);
  return true;
}

function requireDatabase(env) {
  return env?.DB && typeof env.DB.prepare === "function" ? env.DB : null;
}

function requireSigningSecret(env) {
  return typeof env?.RUN_SIGNING_SECRET === "string" && env.RUN_SIGNING_SECRET.length >= 32
    ? env.RUN_SIGNING_SECRET
    : null;
}

function defaultSeed() {
  const values = new Uint32Array(1);
  globalThis.crypto.getRandomValues(values);
  return values[0] || 1;
}

export async function handleStartRun({
  request,
  env,
  now = () => new Date(),
  randomUUID = () => globalThis.crypto.randomUUID(),
  randomSeed = defaultSeed,
  cryptoImpl = globalThis.crypto,
}) {
  const secret = requireSigningSecret(env);
  if (!secret) return apiError(503, "SERVICE_UNAVAILABLE", "Verified runs unavailable", request);
  if (!enforceRateLimit({ request, key: "run-start", limit: START_RATE_LIMIT.limit, windowMs: START_RATE_LIMIT.windowMs })) {
    return apiError(429, "RATE_LIMITED", "Too many run challenge requests", request);
  }
  const issuedAt = now();
  const claims = {
    runId: randomUUID(),
    seed: randomSeed(),
    engineVersion: ENGINE_VERSION,
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + RUN_TTL_MS).toISOString(),
  };
  const token = await issueToken(claims, secret, cryptoImpl);
  return jsonResponse({ data: { ...claims, token } }, 201, "no-store", request);
}

function replayError(logger, reasonCode, replayDurationMs = 0, request = null) {
  logger.info?.({
    event: "leaderboard_replay",
    status: "rejected",
    reasonCode,
    engineVersion: ENGINE_VERSION,
    replayDurationMs,
  });
  return apiError(422, "VERIFICATION_FAILED", "Run verification failed", request);
}

export async function handleSubmitRun({ request, env, now = () => new Date(), logger = console, cryptoImpl = globalThis.crypto }) {
  const db = requireDatabase(env);
  const secret = requireSigningSecret(env);
  if (!db || !secret) return apiError(503, "SERVICE_UNAVAILABLE", "Leaderboard service unavailable", request);
  if (!enforceRateLimit({ request, key: "run-submit", limit: SUBMIT_RATE_LIMIT.limit, windowMs: SUBMIT_RATE_LIMIT.windowMs, logger })) {
    return apiError(429, "RATE_LIMITED", "Too many run submissions", request);
  }

  const body = await readJsonBody(request);
  if (body.error) return body.error;
  const validation = validateRunPayload(body.data);
  if (!validation.valid) return apiError(422, "VALIDATION_ERROR", "Invalid run data", request);

  const submission = validation.data;
  const claims = await verifyToken(submission.token, secret, cryptoImpl);
  if (!claims) return replayError(logger, "INVALID_TOKEN");
  if (Date.parse(claims.expiresAt) < now().getTime()) {
    return apiError(410, "RUN_EXPIRED", "Run challenge expired", request);
  }

  let verified;
  const replayStartedAt = Date.now();
  try {
    verified = replayRun({ seed: claims.seed, actions: submission.actions }).result;
  } catch {
    return replayError(logger, "INVALID_TRANSCRIPT", Math.max(0, Date.now() - replayStartedAt), request);
  }
  const replayDurationMs = Math.max(0, Date.now() - replayStartedAt);

  const createdAt = now().toISOString();
  const transcriptHash = await hashTranscript(submission.actions, cryptoImpl);
  try {
    const result = await db.prepare(`
      INSERT INTO bubble_runs (
        run_id, username, username_key, score, highest_stage, best_combo, outcome, created_at,
        seed, engine_version, transcript_hash, verification_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (run_id) DO NOTHING
    `).bind(
      claims.runId,
      submission.username,
      submission.username.toLowerCase(),
      verified.score,
      verified.highestStage,
      verified.bestCombo,
      verified.outcome,
      createdAt,
      claims.seed,
      claims.engineVersion,
      transcriptHash,
      "verified",
    ).run();

    const created = Number(result?.meta?.changes ?? 0) > 0;
    if (created) await forget({ request, names: ["daily", "allTime"].map((period) => boardName(period, now())) });
    if (!created) {
      const existing = await db.prepare(`
        SELECT transcript_hash AS transcriptHash
        FROM bubble_runs
        WHERE run_id = ? AND verification_status = 'verified'
      `).bind(claims.runId).first();
      if (existing?.transcriptHash !== transcriptHash) {
          return apiError(409, "RUN_CONFLICT", "Run challenge already used", request);
      }
    }
  
    const status = created ? "created" : "duplicate";
    logger.info?.({
      event: "leaderboard_replay",
      status,
      reasonCode: "VERIFIED",
      engineVersion: claims.engineVersion,
      outcome: verified.outcome,
      replayDurationMs,
    });
    return jsonResponse({
      data: {
        runId: claims.runId,
        status,
        verified: true,
        ...verified,
      },
    }, created ? 201 : 200);
  } catch (error) {
    logger.error("Leaderboard run insert failed", { name: error?.name ?? "Error" });
    return apiError(500, "INTERNAL_ERROR", "Leaderboard service unavailable", request);
  }
}

/** The name of a board in the cache. Daily boards carry their date, so a new day starts empty. */
function boardName(period, at) {
  return `${period}${period === "daily" ? `-${at.toISOString().slice(0, 10)}` : ""}`;
}

function parseListRequest(request) {
  const url = new URL(request.url);
  const period = url.searchParams.get("period") ?? "daily";
  const rawLimit = url.searchParams.get("limit") ?? "10";
  if (period !== "daily" && period !== "allTime") return { valid: false };
  if (!/^\d+$/u.test(rawLimit)) return { valid: false };
  const limit = Number(rawLimit);
  if (!isIntegerBetween(limit, 1, MAX_LIST_LIMIT)) return { valid: false };
  return { valid: true, period, limit };
}

function rankingQuery(period) {
  const timeFilter = period === "daily" ? "AND created_at >= ?" : "";
  return `
    WITH personal_bests AS (
      SELECT
        username,
        username_key,
        score,
        highest_stage AS highestStage,
        best_combo AS bestCombo,
        outcome,
        created_at AS completedAt,
        ROW_NUMBER() OVER (PARTITION BY username_key ORDER BY score DESC, highest_stage DESC, best_combo DESC, created_at ASC) AS player_position
      FROM bubble_runs
      WHERE verification_status = 'verified'
      ${timeFilter}
    )
    SELECT username, score, highestStage, bestCombo, outcome, completedAt
    FROM personal_bests
    WHERE player_position = 1
    ORDER BY score DESC, highestStage DESC, bestCombo DESC, completedAt ASC
    LIMIT ?
  `;
}

export async function handleListLeaderboard({ request, env, now = () => new Date(), logger = console }) {
  const db = requireDatabase(env);
  if (!db) return apiError(503, "SERVICE_UNAVAILABLE", "Leaderboard service unavailable", request);
  const query = parseListRequest(request);
  if (!query.valid) return apiError(400, "INVALID_QUERY", "Invalid leaderboard query", request);

  const bindings = [];
  if (query.period === "daily") {
    const start = now();
    start.setUTCHours(0, 0, 0, 0);
    bindings.push(start.toISOString());
  }
  bindings.push(MAX_LIST_LIMIT);

  try {
    // The longest list is cached and cut to size, so every limit shares one database read.
    const rows = await remember({ request, name: boardName(query.period, now()) }, async () => (
      (await db.prepare(rankingQuery(query.period)).bind(...bindings).all())?.results ?? []
    ));
    const entries = rows.slice(0, query.limit).map((entry, index) => ({ rank: index + 1, ...entry }));
    return jsonResponse({ data: { period: query.period, source: "verified", entries } }, 200, "public, max-age=30", request);
  } catch (error) {
    logger.error("Leaderboard query failed", { name: error?.name ?? "Error" });
    return apiError(500, "INTERNAL_ERROR", "Leaderboard service unavailable", request);
  }
}

export async function handleBestScore({ request, env, logger = console }) {
  const db = requireDatabase(env);
  if (!db) return apiError(503, "SERVICE_UNAVAILABLE", "Leaderboard service unavailable", request);
  const username = new URL(request.url).searchParams.get("username") ?? "";
  if (!USERNAME_PATTERN.test(username)) return apiError(400, "INVALID_QUERY", "Invalid username query", request);

  try {
    const result = await db.prepare(`
      SELECT MAX(score) AS score
      FROM bubble_runs
      WHERE username_key = ? AND verification_status = 'verified'
    `).bind(username.toLowerCase()).first();
    const score = Number.isInteger(result?.score) ? result.score : null;
    return jsonResponse({ data: { source: "verified", username, score } }, 200, "private, max-age=30", request);
  } catch (error) {
    logger.error("Leaderboard best score query failed", { name: error?.name ?? "Error" });
    return apiError(500, "INTERNAL_ERROR", "Leaderboard service unavailable", request);
  }
}

export function methodNotAllowed(allowed, request = null) {
  const response = new Response(JSON.stringify({ error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } }), {
    status: 405,
    headers: { ...JSON_HEADERS, allow: allowed, "cache-control": "no-store" },
  });
  if (request) {
    try {
      response.headers.set("access-control-allow-origin", new URL(request.url).origin);
    } catch {}
  }
  return response;
}
