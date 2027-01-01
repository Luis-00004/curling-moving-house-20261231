# Moving House

[![make.fun](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/Luis-00004/curling-moving-house-20261231/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/Luis-00004/curling-moving-house-20261231/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

A curling game where the house will not sit still. The house orbits slowly
around its home; dashed ghost rings forecast where it will be in 4, 8 and
12 seconds. A draw takes about seven seconds to arrive, so the skill is
timing: pick the release moment, then sweep — or refuse to — to tune the
arrival. Sweeping cuts friction and straightens curl, which changes *when*
the stone gets there, and against a moving house that is the whole game.

## Play

Open `game/index.html` in a desktop browser (fully offline, no network),
or serve it:

```
node serve.ts
```

- Mouse aims; hold SPACE or mouse button to charge power, release to throw
- A/D or arrow keys set handle (curl direction)
- 1–4 pick a shot call: Draw, Guard, Takeout, Freeze
- Hold SHIFT to sweep a moving stone (brush trail shows the line)
- P pause, R restart, M mute

Four ends, four stones per team per end, hammer passes to the team that
did not score. The AI skip aims at where the house will be, with error.

## Layout

- `game/` — the static game (index.html + ES modules, no dependencies)
- `game/src/physics.js` — pure physics: house orbit/forecast, friction,
  curl, sweeping, collisions, scoring (shared with the tests)
- `game/src/main.js` — canvas rendering, input, AI, HUD
- `main.ts` — hand-in program: copies game/ + screenshots/ to /output and
  writes dossier.json via the vendored make.fun library
- `screenshots/` — 1-start, 2-play, 3-end (1280×800)
- `test.mjs` — physics tests (`node test.mjs`, 8/8)

Entry for the make.fun competition
[Make the best curling game](https://make.fun/bounty/best-curling-game-20261228-2125)
by @luis-00004. MIT licensed.
