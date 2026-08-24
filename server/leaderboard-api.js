const MAX_BODY_BYTES = 2_048;
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OUTCOMES = new Set(["victory", "gameover"]);
const RUN_FIELDS = new Set(["runId", "username", "score", "highestStage", "bestCombo", "outcome", "completedAt"]);

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "x-content-type-options": "nosniff",
};

function jsonResponse(body, status = 200, cacheControl = "no-store") {
  return Response.json(body, {
    status,
    headers: { ...JSON_HEADERS, "cache-control": cacheControl },
  });
}

function apiError(status, code, message) {
  return jsonResponse({ error: { code, message } }, status);
}

function isIntegerBetween(value, minimum, maximum) {
  return Number.isInteger(value) && value >= minimum && value <= maximum;
}

function isIsoTimestamp(value) {
  if (typeof value !== "string" || value.length > 40) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

export function validateRunPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return { valid: false };
  if (Object.keys(payload).some((field) => !RUN_FIELDS.has(field))) return { valid: false };
  if (!UUID_PATTERN.test(payload.runId ?? "")) return { valid: false };
  if (!USERNAME_PATTERN.test(payload.username ?? "")) return { valid: false };
  if (!isIntegerBetween(payload.score, 0, 10_000_000)) return { valid: false };
  if (!isIntegerBetween(payload.highestStage, 1, 10)) return { valid: false };
  if (!isIntegerBetween(payload.bestCombo, 1, 1_000)) return { valid: false };
  if (!OUTCOMES.has(payload.outcome)) return { valid: false };
  if (!isIsoTimestamp(payload.completedAt)) return { valid: false };
  return { valid: true, data: payload };
}

async function readJsonBody(request) {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return { error: apiError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json") };

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return { error: apiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large") };
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    return { error: apiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large") };
  }

  try {
    return { data: JSON.parse(text) };
  } catch {
    return { error: apiError(400, "INVALID_JSON", "Request body must be valid JSON") };
  }
}

function requireDatabase(env) {
  return env?.DB && typeof env.DB.prepare === "function" ? env.DB : null;
}

export async function handleSubmitRun({ request, env, now = () => new Date(), logger = console }) {
  const db = requireDatabase(env);
  if (!db) return apiError(503, "SERVICE_UNAVAILABLE", "Leaderboard service unavailable");

  const body = await readJsonBody(request);
  if (body.error) return body.error;
  const validation = validateRunPayload(body.data);
  if (!validation.valid) return apiError(422, "VALIDATION_ERROR", "Invalid run data");

  const run = validation.data;
  const createdAt = now().toISOString();
  try {
    const result = await db.prepare(`
      INSERT INTO leaderboard_runs (
        run_id, username, username_key, score, highest_stage, best_combo, outcome, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (run_id) DO NOTHING
    `).bind(
      run.runId,
      run.username,
      run.username.toLowerCase(),
      run.score,
      run.highestStage,
      run.bestCombo,
      run.outcome,
      createdAt,
    ).run();

    const created = Number(result?.meta?.changes ?? 0) > 0;
    return jsonResponse({ data: { runId: run.runId, status: created ? "created" : "duplicate" } }, created ? 201 : 200);
  } catch (error) {
    logger.error("Leaderboard run insert failed", { name: error?.name ?? "Error" });
    return apiError(500, "INTERNAL_ERROR", "Leaderboard service unavailable");
  }
}

function parseListRequest(request) {
  const url = new URL(request.url);
  const period = url.searchParams.get("period") ?? "daily";
  const rawLimit = url.searchParams.get("limit") ?? "10";
  if (period !== "daily" && period !== "allTime") return { valid: false };
  if (!/^\d+$/.test(rawLimit)) return { valid: false };
  const limit = Number(rawLimit);
  if (!isIntegerBetween(limit, 1, 50)) return { valid: false };
  return { valid: true, period, limit };
}

function rankingQuery(period) {
  const timeFilter = period === "daily" ? "WHERE created_at >= ?" : "";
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
      FROM leaderboard_runs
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
  if (!db) return apiError(503, "SERVICE_UNAVAILABLE", "Leaderboard service unavailable");
  const query = parseListRequest(request);
  if (!query.valid) return apiError(400, "INVALID_QUERY", "Invalid leaderboard query");

  const bindings = [];
  if (query.period === "daily") {
    const start = now();
    start.setUTCHours(0, 0, 0, 0);
    bindings.push(start.toISOString());
  }
  bindings.push(query.limit);

  try {
    const result = await db.prepare(rankingQuery(query.period)).bind(...bindings).all();
    const entries = (result?.results ?? []).map((entry, index) => ({ rank: index + 1, ...entry }));
    return jsonResponse({ data: { period: query.period, entries } }, 200, "public, max-age=30");
  } catch (error) {
    logger.error("Leaderboard query failed", { name: error?.name ?? "Error" });
    return apiError(500, "INTERNAL_ERROR", "Leaderboard service unavailable");
  }
}

export function methodNotAllowed(allowed) {
  return new Response(JSON.stringify({ error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } }), {
    status: 405,
    headers: { ...JSON_HEADERS, allow: allowed, "cache-control": "no-store" },
  });
}
