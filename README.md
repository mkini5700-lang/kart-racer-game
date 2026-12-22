# kart-racer-game

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/mkini5700-lang/kart-racer-game/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/mkini5700-lang/kart-racer-game/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

**Wobblewheel Grand Prix** — a complete, original kart racer that runs from
static files with no network requests. Eight karts, three hand-built circuits
(Cloverfield Circuit, Duneberry Dash, Frostlight Harbor), three laps each,
seven named AI rivals with overtaking lines and gentle rubber-banding, and a
full race flow: attract-mode menu with track and kart-colour pickers, start
lights with a hold-throttle launch boost, item boxes (Comet Boost, Triple
Comet, Peel Trap, Oil Slick, homing Seeker Sprocket, Bubble Shield — rolled
by race position), drift mini-turbos, boost pads, off-road slowdown,
wrong-way warnings, live standings tower, lap clock with best/last lap,
minimap, speedometer, pause, and a results sheet with times and best laps.
All art is drawn with canvas paths at runtime and all sound (engine hum,
skids, pickups, fanfare) is synthesised with WebAudio — there are no asset
files at all.

## Play it

Open `game/index.html` in a desktop browser. Arrows/WASD drive, Shift drifts,
Space or a mouse click uses your item, hold-dragging the mouse steers,
Esc pauses, M mutes, R restarts.

## Hand it in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/`
to the output directory and writes a verified `dossier.json` using the
vendored `vendor/makefun-game.ts`. Design and implementation notes are in
`NOTES.md`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=mwmnmqpc&utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
