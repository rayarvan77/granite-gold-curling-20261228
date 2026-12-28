[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/rayarvan77/granite-gold-curling-20261228/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/rayarvan77/granite-gold-curling-20261228/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

# Granite & Gold — Championship Curling

A complete, original top-down curling championship that plays offline in a
desktop browser from its own static files. Built for the
[make.fun](https://make.fun) "Make the best curling game" bounty
(`best-curling-game-20261228-2125`).

Four ends against **Skip Varga**, the crimson skip who actually reads the
house. Six stones a side per end, the hammer passing to the team that did
not score, proper house scoring, and every shot in the book: draws, guards,
freezes, hit-and-rolls, peels and full-weight takeouts — with sweeping that
really does carry a dying stone to the button.

## How to play

Serve the `game/` folder with any static server and open it in Chrome:

```sh
python3 -m http.server 8080 --directory game
# then open http://localhost:8080
```

No build step, no network requests, no assets to download — the ice, the
granite, the brushes and every sound are drawn and synthesised in code.

## Controls

| Input | Action |
|---|---|
| Mouse move | Aim the delivery line (the dotted path previews curl and finish) |
| Mouse wheel / W-S / ↑-↓ | Weight: guard, draw or takeout |
| A / D | Curl: out-turn, straight, or in-turn |
| ← / → | Fine aim |
| Click / Space | Deliver the stone |
| Hold + scrub mouse (or hold Space) | **Sweep** — cuts friction, holds the line, leaves a brush trail |
| R | Restart the match |
| M | Mute |

## The match

- **4 ends, 6 stones each.** Gold (you) throws first in end 1; Varga holds
  the hammer — last stone — and it passes to whoever did not score.
  A blank end keeps the hammer where it is. Tied after four? Extra end.
- **Scoring is real curling scoring:** only the team with the stone closest
  to the button scores, one point per stone lying closer than the
  opponent's best. The HUD shows who is lying, and how many, after every
  stone.
- **Hog-line rule:** a stone that stops short of the far hog line without
  touching anything is removed.
- **Physics:** pebbled-ice friction, curl that bends late as the stone
  slows (the way real stones do), equal-mass elastic collisions with a
  whisper of energy loss, and sweeping that temporarily drops friction and
  straightens the curl — exactly the trade-off sweepers manage.
- **Skip Varga plans, she doesn't guess.** Every candidate shot — draws,
  guards, freezes, takeouts, peels — is simulated with the same physics
  and graded on the position it leaves. Then a human-scale execution error
  is added, smaller in the last end. She is beatable, not careless.

## What's on screen

The sheet from above with the house (12-foot, 8-foot, 4-foot rings and the
gold button), hog and back lines, the hack, both teams' granite stones with
coloured handles, glossy brush trails and scrubbing sweepers, a live
trajectory preview while aiming, end + hammer + score panels, stones-left
pips, a per-end scoreboard, and a shot-call log narrating the end.

## Sound

All WebAudio, no files: granite rumble on release, pitch-scaled clacks on
impact, brush noise while sweeping, score chimes and a match fanfare.

## Project layout

```
main.ts                  Node 22 entry: copies game/ + screenshots/, writes dossier.json
vendor/makefun-game.ts   make.fun library, copied from the kit unchanged
game/index.html          page shell
game/style.css           arena backdrop, canvas scaling
game/src/main.js         match state, input, rendering, HUD, screenshot poses
game/src/physics.js      sheet geometry, friction, curl, collisions, scoring
game/src/skip.js         Skip Varga: candidate-shot simulation and grading
game/src/audio.js        synthesised WebAudio cues
screenshots/             real renders (?shot=aim|sweep|score|hammer)
```

## Design notes

The whole game is one 1280×720 canvas with hand-drawn vector art: pebbled
ice with floodlight sheen and skate scratches, gradient granite with
turning handles, wooden boards, and two HUD panels so the sheet itself
stays uncluttered. The physics module is DOM-free, so the AI, the aim
preview and the live game all run the identical simulation — what the
dotted line promises is what the stone does, unless you sweep.

MIT licensed. Original name, art, sounds and opponent — no commercial game
was copied.
