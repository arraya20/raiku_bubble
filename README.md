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
- Local leaderboard presentation plus a remote submission adapter contract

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

## Deployment

The game is a static site and does not require a build step.

- GitHub Pages: publish the repository root from the selected branch.
- Cloudflare Pages: leave the build command empty and set the output directory to the repository root.

All browser imports and avatar assets use a shared cache-busting release token. Update the token consistently when publishing changes; `tests/cache-busting.test.js` guards against mismatches.

## Leaderboard status

The current release uses simulated rankings and a local no-network submission mode. `src/leaderboard.js` defines the future `POST /api/leaderboard/runs` contract, but a global persistent leaderboard still requires a server endpoint such as a Cloudflare Worker backed by D1. Failed remote submissions are designed not to block the result screen.

## Artwork and license

Avatar artwork and Raiku branding are bundled local assets under `assets/avatars`. They are proprietary project assets and are not offered for reuse. See `LICENSE` before redistributing either the source or artwork.

See `DESIGN.md` for the gameplay specification, progression, architecture, assumptions, and decision log.
