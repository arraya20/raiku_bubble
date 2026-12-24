# Raiku Bubble

Raiku Bubble is a responsive, Jungle Deck-themed bubble shooter built with Canvas and vanilla JavaScript. Players match Raiku member avatars, clear every bubble before time expires, and progress through ten increasingly difficult sectors.

## Features

- Ten clear-all stages with shorter timers, larger formations, and blockers
- Five local Raiku avatar artworks with distinct identity colors
- Wall-bounce aiming, combo scoring, floating-bubble drops, and combo time bonuses
- Three-life run system with briefing, result, game-over, and leaderboard screens
- Username validation and random username generation
- Sound feedback, browser vibration support, and reduced-motion handling
- Responsive desktop and mobile layouts
- Keyboard aiming, firing, pause controls, and screen-reader live announcements
- Server-replayed daily and all-time leaderboard through Cloudflare Pages Functions and D1

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm run serve
```

Open `http://localhost:4187`.

## Validate

```bash
npm test
npm run lint
npm run test:e2e
npm audit --audit-level=high
```

The end-to-end test uses Playwright Chromium. Install the matching browser build first:

```bash
npx playwright install chromium
```

An explicit browser path can be supplied through `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Review screenshots are written outside the repository to `/tmp/raiku-bubble-screens`.

## Cloudflare Pages deployment

The game follows the same Git-connected static deployment model as Packu. It does not require a Wrangler configuration for production.

1. Push the repository to GitHub and connect it to a Cloudflare Pages project.
2. Select no framework preset, use `npm run build` as the build command, and set the output directory to `dist`.
3. The game shares the D1 database `raiku-arcade-leaderboard` with the other Raiku games; its table is `bubble_runs`. `wrangler.jsonc` already names it.
4. Open the D1 Console and execute `migrations/0001_create_leaderboard_runs.sql`.
5. Execute `migrations/0002_add_verified_runs.sql` after the first migration.
6. In the Pages project, open **Settings → Bindings → Add → D1 database**.
7. Set the variable name to `DB`, select the database, and repeat the binding for Preview if preview deployments should use D1.
8. Add an encrypted Pages secret named `RUN_SIGNING_SECRET` containing at least 32 random bytes.
9. Redeploy the Pages project so the bindings become available.

The build script copies only browser assets into `dist`, preventing tests, migrations, and development dependencies from being published as static files. The `functions` directory remains at the repository root and is deployed automatically through Pages Git integration. `_routes.json` restricts Function invocations to `/api/*`, leaving static game assets on the normal Pages path.

Static responses receive the release security policy from `_headers`. Pages Functions do not inherit that file, so API responses attach their JSON security headers directly.

Before production release, deploy the two Cloudflare rate limiting rules and monitoring checks in `docs/cloudflare-operations.md`. Account-side rules cannot be activated by repository code alone.

All browser imports and avatar assets use a shared cache-busting release token. Update the token consistently when publishing changes; `tests/cache-busting.test.js` guards against mismatches.

## Leaderboard status

The frontend starts an online run through `POST /api/leaderboard/runs/start`. The server returns a signed seed and engine version. During play, the browser records only bounded actions; each shot consumes canonical engine time, so neither score nor elapsed time comes from the client. At game over or victory, `POST /api/leaderboard/runs` replays the transcript and persists only the server-computed result. `GET /api/leaderboard` reads verified rows only.

Failed submissions never block result screens. Failed ranking requests show bundled samples with a visible `DEMO · OFFLINE` label, and offline runs remain unranked. The first release still has no player authentication or wallet ownership proof; do not distribute identity-bound rewards until that separate trust boundary is implemented and account-side rate limiting is verified.

The local Python static server does not execute Pages Functions. Backend behavior is covered by Node tests with a D1-compatible fake. Full local Cloudflare runtime testing is optional and can be run with the Wrangler CLI without adding a Wrangler configuration file.

## Community project and intellectual property

Raiku Bubble is an unofficial community-made project. It is not affiliated with, endorsed by, or sponsored by Raiku.

The repository's `LICENSE` applies only to original source code authored by Arraya (`arraya20`). Raiku names, logos, branding, avatar artwork, and related materials remain the property of their respective owners; this repository grants no permission to reuse them. See `LICENSE` before using any repository material.

See `DESIGN.md`, `docs/server-authoritative-leaderboard.md`, and `docs/cloudflare-operations.md` for the gameplay specification, trust model, deployment gates, and decision log.

Leaderboard results are cached at Cloudflare's edge for 30 seconds. A newly stored score clears them, so players see their own score at once; a row removed by hand can stay visible for up to 30 seconds.
