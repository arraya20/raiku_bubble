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
- Global daily and all-time leaderboard through Cloudflare Pages Functions and D1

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

The end-to-end test uses Playwright. On macOS it automatically uses the local Google Chrome installation when available. On other systems, install Playwright Chromium first:

```bash
npx playwright install chromium
```

An explicit browser path can be supplied through `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Review screenshots are written outside the repository to `/tmp/raiku-bubble-screens`.

## Cloudflare Pages deployment

The game follows the same Git-connected static deployment model as Packu. It does not require a Wrangler configuration for production.

1. Push the repository to GitHub and connect it to a Cloudflare Pages project.
2. Select no framework preset, use `npm run build` as the build command, and set the output directory to `dist`.
3. Create a D1 database, for example `raiku-bubble-leaderboard`.
4. Open the D1 Console and execute `migrations/0001_create_leaderboard_runs.sql`.
5. In the Pages project, open **Settings → Bindings → Add → D1 database**.
6. Set the variable name to `DB`, select the database, and repeat the binding for Preview if preview deployments should use D1.
7. Redeploy the Pages project so the binding becomes available.

The build script copies only browser assets into `dist`, preventing tests, migrations, and development dependencies from being published as static files. The `functions` directory remains at the repository root and is deployed automatically through Pages Git integration. `_routes.json` restricts Function invocations to `/api/*`, leaving static game assets on the normal Pages path.

Static responses receive the release security policy from `_headers`. Pages Functions do not inherit that file, so API responses attach their JSON security headers directly.

For production abuse protection, add a Cloudflare rate limiting rule for `POST /api/leaderboard/runs`. The exact threshold should match expected community traffic; shared networks make very strict IP limits unsuitable.

All browser imports and avatar assets use a shared cache-busting release token. Update the token consistently when publishing changes; `tests/cache-busting.test.js` guards against mismatches.

## Leaderboard status

The frontend submits every victory or game-over run to `POST /api/leaderboard/runs` and loads daily or all-time rankings from `GET /api/leaderboard`. Pages Functions validate the request and use prepared D1 statements. Failed submissions never block result screens, and failed ranking requests fall back to bundled sample data.

The first release has no player authentication. Numeric validation, request-size limits, idempotent run IDs, and Cloudflare rate limiting reduce abuse, but scores are not server-authoritative. Do not use this leaderboard to distribute rewards without a stronger verification design.

The local Python static server does not execute Pages Functions. Backend behavior is covered by Node tests with a D1-compatible fake. Full local Cloudflare runtime testing is optional and can be run with the Wrangler CLI without adding a Wrangler configuration file.

## Community project and intellectual property

Raiku Bubble is an unofficial community-made project. It is not affiliated with, endorsed by, or sponsored by Raiku.

The repository's `LICENSE` applies only to original source code authored by Arraya (`arraya20`). Raiku names, logos, branding, avatar artwork, and related materials remain the property of their respective owners; this repository grants no permission to reuse them. See `LICENSE` before using any repository material.

See `DESIGN.md` for the gameplay specification and `docs/cloudflare-leaderboard.md` for the API architecture, security assumptions, and decision log.
