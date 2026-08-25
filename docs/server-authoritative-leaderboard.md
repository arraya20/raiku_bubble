# Server-Authoritative Leaderboard Design

## Understanding Summary

- Reward-facing rankings must use scores computed by the server, never a score supplied by the browser.
- Raiku Bubble remains a lightweight Canvas and vanilla JavaScript game deployed through Cloudflare Pages Functions and D1.
- The target scale remains approximately 10,000 submitted runs per day, with gameplay available during API outages.
- The system continues to store only a username and run statistics; authentication, wallets, fingerprints, and additional personal data are out of scope.
- Cloudflare rate limiting and monitoring protect run creation and verified submission without making shared-IP networks unusable.
- The UI must distinguish verified live rankings from bundled demo data and derive best score from real data.
- Keyboard controls, live announcements, and deterministic E2E coverage are required alongside the leaderboard hardening.

## Assumptions and Non-Goals

- A server-authoritative score means the server replays an action transcript using the same deterministic rules as the browser and computes the final result itself.
- A valid run begins online with a server-issued seed and signed token. Offline runs remain playable but cannot enter verified rankings.
- The initial availability target is the availability offered by Cloudflare Pages Functions and D1; leaderboard failure must not block gameplay or result screens.
- The authoritative simulation uses bounded integer or fixed-point state and a fixed timestep. Rendering may interpolate but cannot change the authoritative result.
- Authentication, wallet ownership, reward distribution, multiplayer, and migration of legacy scores into verified scores are explicit non-goals.

## Architecture and Data Flow

```text
POST /api/leaderboard/runs/start
  -> server creates runId, seed, engineVersion, issuedAt, and expiresAt
  -> server signs those claims with RUN_SIGNING_SECRET

Browser plays from the issued seed
  -> deterministic board, avatar queue, shot resolution, timers, and scoring
  -> browser records bounded, quantized player actions without score or elapsed time

POST /api/leaderboard/runs
  -> browser sends username, signed token, and actions; no trusted score
  -> server verifies signature, expiry, version, bounds, and one-time use
  -> server replays the actions and computes score, stage, combo, and outcome
  -> only a valid terminal replay is stored as verified

GET /api/leaderboard
  -> returns verified runs only
```

`RUN_SIGNING_SECRET` is a Cloudflare secret and is never stored in D1, source, or browser assets. The token binds the run ID, seed, engine version, issue time, and expiry. Replay rejects unsupported versions, invalid action fields, incorrect level order, excessive actions, non-terminal results, and reused tokens.

D1 stores the server-computed result and a transcript hash for audit and idempotency. It does not retain the token or raw transcript. Existing rows remain present as `legacy_unverified` and are excluded from verified rankings.

## Deterministic Engine

The current gameplay rules move into a pure shared module used by the browser, Pages Function, and Node tests. It owns:

- Seeded pseudo-random generation for boards and avatar queues.
- Integer-quantized aim input, fixed-timestep shot resolution, and a fixed authoritative time cost per shot.
- Cluster matching, blockers, floating bubbles, danger-line checks, and life loss.
- Level progression, timer ticks, combo state, score calculation, game over, and victory.
- Stable state serialization and an explicit `engineVersion`.

Canvas, sound, particles, animation interpolation, and haptics remain presentation concerns. They consume authoritative state but cannot alter it. This boundary ensures the Worker replay and browser produce the same state without depending on frame rate or browser floating-point timing.

## API Contract and Errors

`POST /api/leaderboard/runs/start` returns:

```json
{
  "data": {
    "runId": "uuid",
    "token": "signed-token",
    "engineVersion": 1,
    "seed": 123456789,
    "issuedAt": "2026-08-25T00:00:00.000Z",
    "expiresAt": "2026-08-25T01:00:00.000Z"
  }
}
```

`POST /api/leaderboard/runs` accepts only `username`, `token`, and a bounded `actions` array. A shot contains only its quantized integer angle; a timeout contains only its action type. The engine, not the browser, advances authoritative time. Request size, action count, stage count, and replay runtime are capped before database writes.

Errors keep the existing `{ "error": { "code", "message" } }` shape:

- `400`: malformed JSON or query.
- `413`: body or transcript exceeds limits.
- `422`: invalid action contract or replay.
- `409`: token already used or transcript conflict.
- `410`: run expired.
- `429`: Cloudflare rate limit.
- `503`: required database or secret binding unavailable.
- `500`: generic internal error with no secret or transcript details.

## UI and Accessibility

- Rankings show `LIVE · VERIFIED` when the API returns replay-verified data.
- Bundled rankings show `DEMO · OFFLINE` visibly whenever live retrieval fails.
- Legacy unverified entries are never mixed into verified rankings.
- Home best score comes from the active username's best verified result and displays `—` when none exists.
- Offline or failed submissions are announced as unranked without delaying the result screen.
- Screen navigation moves focus to the active screen or its heading.
- A polite live region announces screen changes, score, combo, remaining bubbles, pause, submission status, game over, and victory.
- The focusable Canvas supports Arrow Left/Right to aim, Space/Enter to fire, and Escape/P to pause.
- Pointer and keyboard instructions are both visible, focus indicators remain visible, and leaderboard period controls follow tab semantics.

## Cloudflare Rate Limiting and Monitoring

Recommended initial account-level rules are:

- Run start: 20 requests per 10 minutes per source IP.
- Verified submission: 10 requests per 10 minutes per source IP.
- Apply a temporary managed challenge or block and tune after observing community traffic and shared-network false positives.

The repository supplies an activation and verification runbook because the deployed ruleset lives in the Cloudflare account. Structured logs record event name, outcome, public reason code, engine version, replay duration, and request status. They never record username, token, seed, or transcript. Alerts should cover elevated `429`, replay rejection rate, `5xx`, and replay latency.

## Testing Strategy

- Unit tests prove seeded generation, fixed-step replay, scoring, life loss, victory, action limits, and token validation.
- Handler tests prove server-computed persistence, verified-only ranking, replay rejection, idempotency, structured errors, and generic internal failures.
- Browser E2E tests use a local deterministic server and route interception, never production data.
- Required E2E journeys are live verified submission, invalid API payload, game-over flow, victory flow, mobile viewport, and keyboard navigation.
- Fixture seeds and transcripts remain under `tests/` and are excluded from `dist`; no production debug shortcut can force terminal states.

## Decision Log

| Decision | Alternatives | Reason |
| --- | --- | --- |
| Replay the run once at submission | Validate every shot remotely; plausibility checks | Preserves low-latency gameplay and low request volume while making the server the score authority. |
| Shared pure deterministic engine | Separate browser and Worker implementations | Prevents rule drift and makes replay directly testable. |
| Fixed timestep and integer/fixed-point authority | Browser frame time and floating-point timestamps | Produces stable results across browsers and Workers. |
| Canonical time cost per shot | Client-reported elapsed ticks | Prevents clients from inflating time bonuses by claiming faster play. |
| Reject client score entirely | Compare client and server scores; bounded client score | Removes the vulnerable score field from the trust boundary. |
| Additive D1 migration | Replace or rewrite the existing table | Preserves history and gives legacy data an explicit unverified status. |
| Store transcript hash, not raw transcript | Store every action; store nothing | Supports audit and idempotency while minimizing stored data. |
| Offline runs are unranked | Queue and later upgrade offline runs | A run without a server-issued challenge cannot become verifiably authoritative later. |
| Visible `DEMO · OFFLINE` state | Silent fallback | Prevents sample data from being mistaken for a real ranking. |
| Test-only fixtures outside `dist` | Production debug query flags | Supports deterministic terminal-flow E2E without adding a production bypass. |
| Account-level Cloudflare controls plus structured app logs | Application-only throttling | Uses edge protection for abuse while retaining actionable operational signals. |
