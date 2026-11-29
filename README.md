# Fruit Slice — YouTube Playables starter build

A self-contained HTML5 Canvas arcade game. No npm install, build step, Phaser bundle, remote images, fonts, or audio files are required.

## Included
- Classic mode: 3 lives; missed fruit and bombs cost a life.
- Time Attack: 60-second run; bombs remove 5 seconds.
- Zen mode: no bombs, no lives, no timer.
- Progressive spawn rate and launch speed.
- Mouse and touch/pointer slicing.
- Combo scoring, juice particles, screen shake and synthesized sound effects.
- Local personal-best storage plus YouTube Playables cloud-save hooks.
- YouTube Playables SDK loaded before game code; readiness, pause/resume, audio, cloud save and score hooks are wired defensively.

## Run locally
Because the YouTube SDK is a no-op outside YouTube, local gameplay works without SDK access.

Option A: open `index.html` directly in a modern browser.

Option B: serve the folder:
```bash
python -m http.server 8000
```
Then open `http://localhost:8000`.

## Build bundle
Zip the contents of this folder (not the parent folder) so `index.html` is at the ZIP root. The provided `fruit-slice-playables.zip` is already arranged this way.

## Before YouTube submission
1. Developer access is currently early access; apply through the official Playables developer page.
2. Upload the ZIP through the Playables Developer Portal.
3. Run the Playables Test Suite and fix all reported issues.
4. Test desktop web, mobile web, YouTube Android and YouTube iOS.
5. Complete the IARC age-rating questionnaire.
6. Review the current certification and monetization requirements.

The YouTube SDK is loaded from `https://www.youtube.com/game_api/v1` before `game.js`, as required. Its real behavior can only be validated inside YouTube's test environment. This local package is a development build, not a claim of YouTube certification or approval.

## Notes
- The game currently has no ad calls. Do not add third-party ads or external payment systems. YouTube-provided ad integrations and monetization settings must be enabled/validated through the Playables Developer Portal, and revenue sharing is subject to YouTube's current program eligibility.
- The current build uses emoji only for decorative menu fruit; gameplay fruit is drawn procedurally on Canvas. For final certification, consider replacing decorative emoji with Canvas-drawn icons for consistent cross-platform rendering.
- Best score is stored locally and synchronized through the Playables `loadData` / `saveData` API when available.
