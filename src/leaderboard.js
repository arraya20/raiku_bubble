const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
const OUTCOMES = new Set(["victory", "gameover"]);

function isLeaderboardEntry(entry) {
  return entry
    && Number.isInteger(entry.rank) && entry.rank >= 1 && entry.rank <= 50
    && USERNAME_PATTERN.test(entry.username ?? "")
    && Number.isInteger(entry.score) && entry.score >= 0 && entry.score <= 10_000_000
    && Number.isInteger(entry.highestStage) && entry.highestStage >= 1 && entry.highestStage <= 10
    && Number.isInteger(entry.bestCombo) && entry.bestCombo >= 1 && entry.bestCombo <= 1_000
    && OUTCOMES.has(entry.outcome)
    && typeof entry.completedAt === "string" && Number.isFinite(Date.parse(entry.completedAt));
}

async function readResponse(response, errorMessage) {
  if (!response.ok) throw new Error(errorMessage);
  try {
    return await response.json();
  } catch {
    throw new Error(errorMessage);
  }
}

export function createRunRecord({
  runId = globalThis.crypto.randomUUID(),
  username,
  score,
  highestStage,
  bestCombo,
  outcome,
  completedAt = new Date().toISOString(),
}) {
  return { runId, username, score, highestStage, bestCombo, outcome, completedAt };
}

export function createLeaderboardService({ mode = "remote", baseEndpoint = "/api/leaderboard", fetcher = globalThis.fetch } = {}) {
  return {
    async submit(record) {
      if (mode === "local") return { status: "saved-local", record };
      const response = await fetcher(`${baseEndpoint}/runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(record),
      });
      const payload = await readResponse(response, "Leaderboard submission failed");
      if (!payload?.data || typeof payload.data.runId !== "string" || !["created", "duplicate"].includes(payload.data.status)) {
        throw new Error("Invalid leaderboard response");
      }
      return payload.data;
    },

    async list({ period = "daily", limit = 10 } = {}) {
      if (mode === "local") return [];
      if (!["daily", "allTime"].includes(period) || !Number.isInteger(limit) || limit < 1 || limit > 50) {
        throw new Error("Invalid leaderboard query");
      }
      const query = new URLSearchParams({ period, limit: String(limit) });
      const response = await fetcher(`${baseEndpoint}?${query}`);
      const payload = await readResponse(response, "Leaderboard request failed");
      if (payload?.data?.period !== period || !Array.isArray(payload.data.entries) || !payload.data.entries.every(isLeaderboardEntry)) {
        throw new Error("Invalid leaderboard response");
      }
      return payload.data.entries;
    },
  };
}
