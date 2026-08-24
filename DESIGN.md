# Raiku Bubble — Product and Prototype Design

## Understanding Summary

- Raiku Bubble is a responsive browser mini-game concept for the Raiku community. It is an unofficial community-made project and is not affiliated with, endorsed by, or sponsored by Raiku.
- Its visual direction is premium, futuristic, minimal, and based on the "Raiku Command Deck" concept.
- Players launch bubbles from the bottom of the arena and clear groups of at least three identical member avatars.
- A run contains ten sequential levels with progressively tighter timers and more complex layouts.
- Difficulty grows through additional avatar types, denser arena formations, blockers, and tighter timers.
- Players have three lives. A failed level consumes one life and restarts that level.
- Results focus on score and community leaderboard position.
- The first deliverable combines a complete screen mockup with a playable gameplay prototype.

## Scope

### Included

- Responsive mobile and desktop presentation
- Home, level briefing, gameplay, level complete, game over, and leaderboard screens
- Pointer-based aiming for both touch and mouse
- Ten-level progression flow
- Score, combo, timer, lives, level objectives, and live leaderboard data with a local fallback
- Required operator username with local-device recall and valid random-name generation
- Local member artwork with readable text fallbacks
- Cloudflare Pages Functions API and D1 migration for daily and all-time rankings
- Representative matching, collision, wall-bounce, falling-bubble, and blocker behavior

### Not Included

- Authentication, wallet connection, or Raiku app integration
- On-chain or economic rewards
- Multiplayer gameplay
- Final production audio

## Assumptions and Non-Functional Requirements

- Gameplay runs entirely in the browser; the leaderboard stores only the chosen username and run statistics.
- Gameplay should target approximately 60 FPS on modern mobile devices.
- Game coordinates remain consistent across screen sizes; only presentation layout changes.
- Tap targets should be at least 44 pixels where practical.
- Important game information must not rely on color alone.
- Losing browser focus pauses gameplay so the timer cannot unfairly expire.
- A missing avatar image falls back to a readable member initial.
- Level rules and avatar assets are data-driven so they can be updated without rewriting the engine.
- The initial leaderboard target is approximately 10,000 submitted runs per day and remains playable during backend outages.

## Visual Design: Raiku Command Deck

The interface uses a deep blue-black background with restrained cyan, violet, and white accents. Panels use subtle translucency, fine luminous borders, clipped corners, and a faint technical grid. Glow effects support hierarchy without competing with member avatars.

On mobile, the top HUD contains the current level, timer bar, score, and three life indicators. The arena occupies most of the screen. The launcher and next-avatar preview sit at the bottom.

On desktop, the vertical arena remains centered. A left panel shows the mission and target progress. A right panel shows score, combo, upcoming avatar, and a compact leaderboard.

Avatar images sit inside translucent bubble frames. Frame colors improve readability, but matching is always based on identical avatar identity.

## Visual Theme: Packu Jungle Deck

Raiku Bubble uses a Packu Jungle Deck hybrid: the precise Command Deck gameplay structure remains, while its visual language follows Raiku Jungle Pacman. The core palette is jungle ink (`#0b0d0d`), lime neon (`#b4ff19`), moss green, amber, danger orange-red (`#e8482e`), and bone white. Barlow Condensed is used for headings, level names, score readouts, and Raiku match feedback; Space Mono is used for metadata, timers, and controls.

Technical-grid decoration becomes subtle diagonal jungle lines and low-opacity leaf silhouettes. Panels use dark organic layers with forest-green borders and restrained lime highlights. The centered arena remains uncluttered for aiming, with a lime guide and a danger-orange breach line. Avatar bubbles use lime, moss, amber, and bone-white accents; blockers use charcoal and danger orange-red.

Match feedback uses lime or the matching avatar color for its text, spore-like particles, shockwave, and gentle impact treatment. The existing sound and haptic feedback stay in place, with a shorter, more percussive jungle-signal character. On desktop, visual impact remains the fallback for unavailable physical haptics.

## Member Avatar Bubble Rendering

The five playable avatar identities use locally bundled artwork: Nova uses the illustrated male portrait, Kai uses the suited character holding a drink, Mira uses the green-haired character with the black companion, Zen uses the paired dragon illustration, and Luma uses the lime Raiku mark. Each image is loaded once into an asset registry and rendered with a circular Canvas clip using cover-style cropping. The existing identity-colored frame, outer glow, projectile sizing, next-signal presentation, and match particles remain unchanged. If an image is unavailable or still loading, the bubble falls back to its readable initials.

Every rendered avatar bubble has a small white-lime highlight in its upper-right quadrant. The highlight follows a lightweight shared animation clock with a stable per-avatar offset so the arena does not flash in perfect unison. Reduced-motion mode keeps a static highlight without the moving glint. Assets are resized for browser delivery and remain local to the static build; no runtime upload or personal data is involved.

## Operator Identity UI

The required operator username is entered on the home screen directly to the left of the Enter the Deck action. The form keeps a compact field label, an in-field randomizer, and a secondary inline validation message that appears only after the player has interacted with an invalid value. Desktop aligns the field and primary action on one baseline; mobile stacks them without changing their semantic form relationship.

After a valid username exists, an Operator Badge remains centered in the global navbar on briefing, gameplay, result, game-over, and leaderboard screens. The Raiku brand stays left while Jungle status and audio control stay right. The badge uses a lime signal dot, technical operator label, and monospaced username. Its independent centered positioning prevents the left and right navbar controls from shifting it. On narrow displays, the label can be reduced while the username truncates safely rather than overflowing.

## Screens

1. **Home:** title, Play action, level progress, and leaderboard preview.
2. **Operator identity:** required username validation and a random-name action before the first briefing.
3. **Level briefing:** objective, timer, introduced obstacle, and remaining lives.
4. **Gameplay:** arena, launcher, aiming guide, HUD, target progress, and next avatar.
5. **Level complete:** score breakdown, time bonus, accuracy, and Continue action.
6. **Game over:** final score, rank, highest level, Retry action, and Home action.
7. **Leaderboard:** daily and all-time community rankings loaded from D1 with sample data as an outage fallback.

## Gameplay Rules

- The player holds and drags to aim, then releases to shoot.
- A connected cluster of three or more identical avatars is cleared.
- The launcher and next-bubble preview draw only from avatar types still present on the board; blockers are never launched.
- The launcher queue stays stable after impact: it preserves the already previewed avatar unless that avatar has been cleared from the board.
- Initial layouts avoid creating an already-matched cluster, so matches always result from a player shot.
- Bubbles disconnected from the ceiling fall and award bonus points.
- A level is completed only when every bubble and blocker has been removed from the board.
- The HUD shows the number of bubbles remaining and progress toward an empty board.
- Scoring rewards cleared bubbles, dropped bubbles, remaining time, consecutive matches, and skillful bank shots.
- A failed attempt contributes no points to the run total.
- A player supplies an operator username before beginning a run. It must be 3–16 characters using only letters, numbers, and underscores; the last valid value is stored locally and can be replaced at any time before starting.
- A random-username action produces a valid, editable operator username.
- Time expiration or bubbles crossing the danger line consumes one life and restarts the active level.
- The run ends when all three lives are lost or level ten is completed.

## Match Feedback and Adaptive Haptics

Every successful match emits a short visual impact event at the center of the cleared cluster: kinetic Raiku feedback text, a neon shockwave, sparkle particles, and a brief pulse on the score and combo HUD. Combo feedback takes precedence over ordinary match feedback when both apply.

| Condition | Feedback | Haptic pattern |
| --- | --- | --- |
| 3-bubble match | RAIKU NICE! | 20 ms |
| 4–5-bubble match | RAIKU PERFECT! | 30 ms |
| 6+ bubble match | RAIKU BLAST! | 40–20–40 ms |
| Combo ×2 | RAIKU CHAIN! | 35 ms |
| Combo ×3–4 | RAIKU UNSTOPPABLE! | 45–20–45 ms |
| Combo ×5+ | RAIKU LEGENDARY! | 60–25–60 ms |

Vibration uses the optional browser API and is ignored safely on unsupported devices. It is activated only in response to a player shot. The existing feedback toggle disables haptics while keeping visual feedback visible. Reduced-motion mode preserves the label but suppresses large pulses and shockwaves.

On desktop systems without a vibration motor, match feedback uses a short Web Audio synth chime and a restrained arena impact shake instead. The shared feedback toggle controls both audio and haptics.

## Level Progression

| Level | Time | Main challenge |
| --- | ---: | --- |
| 1 | 90 sec | Guided introduction with 3 avatars |
| 2 | 85 sec | Wider arena formation |
| 3 | 80 sec | 4 avatar types |
| 4 | 75 sec | Static blockers |
| 5 | 70 sec | Static blockers and tighter timing |
| 6 | 65 sec | 5 avatar types and branching formations |
| 7 | 60 sec | Two-hit blockers |
| 8 | 55 sec | Narrower shooting lanes |
| 9 | 50 sec | Dense board and tight timer |
| 10 | 45 sec | Combined final challenge |

## Technical Design

- HTML and CSS provide responsive screens, navigation, HUD, dialogs, and leaderboard presentation.
- Canvas renders the arena, bubbles, aiming guide, collision effects, and animations.
- A game-state module owns level, score, lives, timer, combo, and current mode.
- Data-driven level configuration defines timers, avatar pools, layouts, blockers, and objectives.
- A bubble engine handles aiming, trajectories, wall bounces, collision placement, cluster detection, and disconnected bubbles.
- A feedback-event queue owns temporary match labels, shockwaves, sparkles, and haptic patterns independently from core game state.
- A screen controller manages navigation and overlays.
- An asset registry maps stable member IDs to avatar files and fallback initials.
- Pointer events provide a shared input path for touch, mouse, and pen.

## Edge Cases and Recovery

- Pause the timer and firing controls when the page loses focus.
- Prevent a second shot while a projectile is active.
- Clamp aiming angles so shots cannot travel downward or become trapped horizontally.
- Use fallback initials when images cannot be loaded.
- Recalculate presentation scale after resize without mutating the logical board.
- Provide a minimum supported layout or orientation notice on extremely narrow screens.
- Make level completion and life loss mutually exclusive terminal events.

## Validation Strategy

- Syntax and project lint checks
- Deterministic checks for cluster matching and disconnected-bubble detection
- Collision, wall-bounce, and snap-to-grid checks
- Timer pause/resume and terminal-state checks
- Ten-level progression and life-loss flow checks
- Responsive visual checks at representative mobile and desktop dimensions
- Keyboard-focus and tap-target review for screen controls

## Risks

- Real avatar crops may have inconsistent contrast. Bubble frames and fallback initials reduce this risk.
- Dense late-game boards may obscure faces. Avatar count and bubble size must be tuned after real assets arrive.
- Canvas interaction can be less accessible than DOM controls. Gameplay instructions and all surrounding navigation remain semantic HTML.
- Small differences in screen aspect ratio can affect perceived difficulty. The logical arena keeps a fixed ratio and scales as a unit.
- The production leaderboard still requires stronger anti-cheat or server-authoritative gameplay before it can safely drive rewards.
- The live leaderboard submits each completed or game-over run with a unique run ID, username, score, highest stage, best combo, outcome, and submission time. Failed network requests do not block the result screen.

## Live Leaderboard Contract

The frontend uses remote mode by default. It submits an ended run to `POST /api/leaderboard/runs` and fetches capped daily or all-time ranking lists from `GET /api/leaderboard`. A run contains `runId`, `username`, `score`, `highestStage`, `bestCombo`, `outcome`, and `completedAt`.

Cloudflare Pages deploys the static frontend and Pages Functions from GitHub. The Function validates payload size and fields, then persists valid runs through prepared statements in Cloudflare D1. The `leaderboard_runs` table stores the unique run ID, username and normalized key, score, highest stage, best combo, outcome, and server timestamp. Client scores remain advisory until gameplay can be verified server-side; this prevents the UI contract from being mistaken for complete anti-cheat protection.

## Decision Log

| Decision | Alternatives | Reason |
| --- | --- | --- |
| Responsive, mobile-first design | Mobile-only; desktop-only | Supports in-app use while remaining easy to review and play on desktop. |
| Classic bottom launcher | 360-degree arena; tap-to-match | Familiar controls and a clear fit for identical-avatar matching. |
| Match identical avatars | Match bubble colors; color/avatar powers | Makes community members central to the mechanic. |
| Ten sequential levels | Endless mode; single timed round | Creates visible progression and room for a designed difficulty curve. |
| Clear the entire board to finish a level | Clear a fixed number of bubbles | Gives every stage one unambiguous completion condition. |
| Variable per-level timer | Fixed timer per level; one run-wide timer | Allows difficulty to tighten predictably. |
| Three-life system | Immediate retry; reset to level one | Adds stakes without making one failure excessively punishing. |
| Combined difficulty progression | Avatar count only; arena obstacles only | Keeps later levels varied while retaining the same core controls. |
| Score and leaderboard focus | Reward focus; combined rewards | Supports friendly community competition without defining an economy. |
| Raiku Command Deck | Hologram Arena; Minimal League | Best balance of premium identity, readability, performance, and responsiveness. |
| Canvas arena with DOM interface | Canvas-only; DOM-only | Efficient animated gameplay with maintainable, accessible application UI. |
| Adaptive Haptics | Minimal; Impact Haptics | Scales physical feedback with match quality while keeping routine play comfortable. |
| Packu Jungle Deck hybrid | Full sci-fi Command Deck; Wild Arena | Reuses the Packu visual identity while preserving a clear, precise bubble-shooter arena. |
| Required local username with random generator | Optional name; account login | Fast low-friction identity for leaderboard display without collecting personal data. |
| Cloudflare Pages + Worker + D1 contract | Browser-only ranking; immediate custom backend | Fits GitHub deployment while keeping score validation and persistence server-side when live integration is authorized. |
| Centered persistent Operator Badge | Plain username text; game-panel-only identity | Keeps player identity visible across the run while preserving the Packu Jungle Deck hierarchy. |
| Canvas-clipped member artwork with animated highlight | Pre-rendered bubble sprites; DOM image overlays | Keeps artwork synchronized with projectile physics, preserves flexible frame colors, and provides a lightweight fallback path. |
