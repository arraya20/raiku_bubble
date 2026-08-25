# Cloudflare Leaderboard Operations

This runbook completes the account-side controls for the verified leaderboard. The repository cannot deploy zone security rules or project secrets without Cloudflare account access, so treat every checkbox below as a release gate.

## Required deployment bindings

1. Apply `migrations/0001_create_leaderboard_runs.sql` to a new database, then apply `migrations/0002_add_verified_runs.sql`.
2. Bind the D1 database to the Pages project as `DB` in both Production and any Preview environment used for testing.
3. Add `RUN_SIGNING_SECRET` under **Workers & Pages → project → Settings → Variables and Secrets** and select **Encrypt**. Use at least 32 random bytes. Configure Preview separately; never place this value in source or a plain-text Pages variable.
4. Redeploy after changing a binding or secret.
5. Confirm old rows retain `verification_status = 'legacy_unverified'` and new accepted runs have `verification_status = 'verified'`.

Cloudflare documents Pages secrets as encrypted bindings available through `context.env`. The API deliberately returns `503` if either `DB` or `RUN_SIGNING_SECRET` is unavailable.

## Zone rate limiting rules

### Current deployment (namraiku.my.id)

The current zone plan permits one `http_ratelimit` rule and a 10-second period only. The active protection therefore targets the reward-bearing write endpoint:

```text
http.request.method eq "POST" and
http.request.uri.path eq "/api/leaderboard/runs"
```

- Threshold: **1 request per 10 seconds** per source IP.
- Mitigation timeout: 10 seconds.
- Action: `Block` (`429` after the threshold).
- Characteristics: `ip.src` and the Cloudflare-required `cf.colo.id`.

This is intentionally stricter than normal leaderboard submission frequency. It does not limit `GET /api/leaderboard` or static assets.

### Expanded configuration (requires a zone plan that supports two rules and 600-second periods)

Create two zone-level rules under **Security → Security rules → Create rule → Rate limiting rules**. Use source IP as the characteristic and count only requests matching each expression.

### Verified run challenge

```text
http.request.method eq "POST" and
http.request.uri.path eq "/api/leaderboard/runs/start"
```

- Threshold: **20 requests per 600 seconds** per source IP.
- Mitigation timeout: 600 seconds.
- Initial action: `Log` while validating normal traffic; change to `Block` after review.
- Expected blocked status: `429` (a custom JSON response is optional and plan-dependent).

### Verified run submission

```text
http.request.method eq "POST" and
http.request.uri.path eq "/api/leaderboard/runs"
```

- Threshold: **10 requests per 600 seconds** per source IP.
- Mitigation timeout: 600 seconds.
- Initial action: `Log` while validating normal traffic; change to `Block` after review.
- Do not include `GET /api/leaderboard` in this strict rule.

Cloudflare recommends selecting a threshold from observed request-rate analytics and deploying with `Log` first. Review shared-network traffic before changing the action to `Block`. Rule availability, custom responses, and allowed period values depend on the zone plan.

## Monitoring

Pages Functions exposes deployment logs and Functions Metrics in the project dashboard. After deployment:

1. Open **Workers & Pages → project → Functions Metrics** and verify requests, errors, invocation status, and CPU duration.
2. Open the production deployment and select **View details → Functions** for live logs, or run `wrangler pages deployment tail`.
3. Filter structured records where `event = "leaderboard_replay"`.
4. Track counts grouped by `status`, `reasonCode`, `engineVersion`, and `outcome`.
5. Track the p50/p95 of `replayDurationMs`; investigate sustained p95 above 100 ms.
6. Investigate any sustained API `5xx`, rejection-rate increase, or WAF `429` spike before raising limits.

The application log allowlist is deliberately limited to:

```text
event, status, reasonCode, engineVersion, outcome, replayDurationMs
```

Never log username, token, seed, action transcript, request body, or transcript hash. Pages live deployment logs are not persistent; use an account-supported Logpush, Analytics Engine, or external OpenTelemetry destination if durable alerting is required.

## Verification checklist

- An unsigned or modified token returns `422 VERIFICATION_FAILED`.
- An expired token returns `410 RUN_EXPIRED`.
- A client-authored `score` field returns `422 VALIDATION_ERROR`.
- Three valid timeout actions produce a verified game-over score computed by the server.
- Reusing the same token and transcript returns an idempotent duplicate response; a different transcript returns `409 RUN_CONFLICT`.
- `GET /api/leaderboard` only queries `verification_status = 'verified'`.
- The WAF rule produces `429` after its threshold without affecting static assets or leaderboard reads.
- Logs contain the structured allowlist above and no submitted identity or replay material.

## Official references

- https://developers.cloudflare.com/pages/functions/bindings/#secrets
- https://developers.cloudflare.com/pages/functions/debugging-and-logging/
- https://developers.cloudflare.com/pages/functions/metrics/
- https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
- https://developers.cloudflare.com/waf/rate-limiting-rules/
- https://developers.cloudflare.com/waf/rate-limiting-rules/create-zone-dashboard/
- https://developers.cloudflare.com/waf/rate-limiting-rules/find-rate-limit/
