const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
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

function isChallenge(value) {
  return value
    && UUID_PATTERN.test(value.runId ?? "")
    && typeof value.token === "string" && value.token.includes(".")
    && value.engineVersion === 1
    && Number.isInteger(value.seed) && value.seed >= 1 && value.seed <= 0xffffffff
    && typeof value.issuedAt === "string" && Number.isFinite(Date.parse(value.issuedAt))
    && typeof value.expiresAt === "string" && Number.isFinite(Date.parse(value.expiresAt));
}

async function readResponse(response, errorMessage) {
  if (!response.ok) throw new Error(errorMessage);
  try {
    return await response.json();
  } catch {
    throw new Error(errorMessage);
  }
}

export function createRunSubmission({ username, token, actions }) {
  return { username, token, actions };
}

export function createLeaderboardService({ mode = "remote", baseEndpoint = "/api/leaderboard", fetcher = globalThis.fetch } = {}) {
  return {
    async start() {
      if (mode === "local") return null;
      const response = await fetcher(`${baseEndpoint}/runs/start`, { method: "POST" });
      const payload = await readResponse(response, "Verified run start failed");
      if (!isChallenge(payload?.data)) throw new Error("Invalid run challenge response");
      return payload.data;
    },

    async submit(submission) {
      if (mode === "local") return { status: "offline", verified: false };
      const response = await fetcher(`${baseEndpoint}/runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(submission),
      });
      const payload = await readResponse(response, "Leaderboard submission failed");
      const result = payload?.data;
      if (!result
        || !UUID_PATTERN.test(result.runId ?? "")
        || !["created", "duplicate"].includes(result.status)
        || result.verified !== true
        || !Number.isInteger(result.score)
        || !Number.isInteger(result.highestStage)
        || !Number.isInteger(result.bestCombo)
        || !OUTCOMES.has(result.outcome)) {
        throw new Error("Invalid leaderboard response");
      }
      return result;
    },

    async list({ period = "daily", limit = 10 } = {}) {
      if (mode === "local") return { source: "offline", entries: [] };
      if (!["daily", "allTime"].includes(period) || !Number.isInteger(limit) || limit < 1 || limit > 50) {
        throw new Error("Invalid leaderboard query");
      }
      const query = new URLSearchParams({ period, limit: String(limit) });
      const response = await fetcher(`${baseEndpoint}?${query}`);
      const payload = await readResponse(response, "Leaderboard request failed");
      if (payload?.data?.period !== period
        || payload?.data?.source !== "verified"
        || !Array.isArray(payload.data.entries)
        || !payload.data.entries.every(isLeaderboardEntry)) {
        throw new Error("Invalid leaderboard response");
      }
      return { source: "verified", entries: payload.data.entries };
    },

    async best(username) {
      if (mode === "local") return null;
      if (!USERNAME_PATTERN.test(username ?? "")) throw new Error("Invalid username query");
      const query = new URLSearchParams({ username });
      const response = await fetcher(`${baseEndpoint}/best?${query}`);
      const payload = await readResponse(response, "Best score request failed");
      if (payload?.data?.source !== "verified"
        || payload.data.username !== username
        || (payload.data.score !== null && (!Number.isInteger(payload.data.score) || payload.data.score < 0))) {
        throw new Error("Invalid best score response");
      }
      return payload.data.score;
    },
  };
}
