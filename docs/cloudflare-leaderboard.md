# Cloudflare Leaderboard Design

## Understanding

- GitHub remains the source repository and Cloudflare Pages deploys the project through Git integration.
- The existing static game remains framework-free and needs no bundling; deployment only copies public assets into `dist`.
- Pages Functions provide same-origin API routes backed by the Cloudflare Workers runtime.
- A D1 database stores every completed or game-over run for daily and all-time rankings.
- Result screens must never wait for or fail because of a leaderboard network request.
- The first release has no account authentication and does not use leaderboard scores for rewards.

## Architecture

```text
GitHub repository
       |
       v
Cloudflare Pages ---- static game assets
       |
       +---- /api/leaderboard -------- GET ranking
       |
       +---- /api/leaderboard/runs --- POST ended run
                         |
                         v
                    D1 binding: DB
```

The production deployment does not require a Wrangler configuration. `npm run build` creates a minimal `dist` directory containing only browser assets, while Cloudflare compiles the root `functions` directory separately. The Pages project receives a D1 binding named `DB` through the Cloudflare dashboard. The repository includes SQL migrations for execution through the D1 console.

## API Contract

### `POST /api/leaderboard/runs`

Accepts `runId`, `username`, `score`, `highestStage`, `bestCombo`, `outcome`, and `completedAt`. The server validates every field, ignores client time for ranking order, and stores its own timestamp. A duplicate `runId` returns a successful idempotent response rather than creating a second row.

### `GET /api/leaderboard`

Accepts `period=daily|allTime` and `limit=1..50`. Daily periods use UTC. Rankings sort by score descending, highest stage descending, best combo descending, and earliest server timestamp ascending.

Successful responses use `{ "data": ... }`. Errors use `{ "error": { "code": "...", "message": "..." } }`.

## Security and Reliability

- Request bodies are capped before JSON parsing.
- Usernames use the same `3–16` letter, number, and underscore allowlist as the game.
- Scores and gameplay fields are bounded integer values.
- D1 access exclusively uses prepared statements and bound parameters.
- Database errors are logged without including request bodies and return generic public errors.
- The frontend falls back to the bundled sample ranking if fetching fails.
- `runId` makes submission retries idempotent.
- Cloudflare rate limiting should protect the POST route in production.
- Without authentication or server-authoritative gameplay, score validation limits abuse but cannot prove a run is genuine.

## Non-functional Assumptions

- Initial scale is up to approximately 10,000 submitted runs per day.
- D1 and Pages availability define the backend availability target.
- All-time records have no automatic retention period in the first release.
- No email address, IP address, fingerprint, wallet address, or other personal identifier is stored.
- The game remains playable when the API or database is unavailable.

## Testing Strategy

- Unit tests validate request contracts, numeric bounds, periods, and limits.
- Handler tests use a D1-compatible fake to prove prepared/bound query behavior, idempotency, ranking order, and generic failures.
- Frontend tests cover remote submissions, remote ranking parsing, and local fallback behavior.
- Browser smoke tests continue to prove the static gameplay path independently of the API.

## Decision Log

| Decision | Alternatives | Reason |
| --- | --- | --- |
| Pages Functions with dashboard D1 binding | Standalone Worker; client-only ranking | Preserves Packu-style Git deployment, keeps API same-origin, and avoids production Wrangler/CORS configuration. |
| One append-only runs table | Aggregate-only table | Keeps an auditable run history and supports daily/all-time queries. |
| Server timestamp for ranking | Trust client completion time | Prevents clients from manipulating ranking periods and tie ordering. |
| Idempotent client `runId` | Insert every retry | Avoids duplicate scores after transient network failures. |
| Local ranking fallback | Block leaderboard screen | Keeps the game usable during backend outages. |

## Official References

- https://developers.cloudflare.com/pages/functions/
- https://developers.cloudflare.com/pages/functions/routing/
- https://developers.cloudflare.com/pages/functions/bindings/
- https://developers.cloudflare.com/pages/functions/module-support/
- https://developers.cloudflare.com/d1/worker-api/prepared-statements/
- https://developers.cloudflare.com/pages/configuration/git-integration/
- https://developers.cloudflare.com/pages/configuration/headers/
