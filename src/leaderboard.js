export function createRunRecord({ username, score, highestStage, bestCombo, outcome, completedAt = new Date().toISOString() }) {
  return { username, score, highestStage, bestCombo, outcome, completedAt };
}

export function createLeaderboardService({ mode = "local", endpoint = "/api/leaderboard/runs", fetcher = globalThis.fetch } = {}) {
  return {
    async submit(record) {
      if (mode === "local") return { status: "saved-local", record };
      const response = await fetcher(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(record),
      });
      if (!response.ok) throw new Error("Leaderboard submission failed");
      return response.json();
    },
  };
}
