# Wobblewheel Grand Prix — design notes

A complete, original kart racer in three static files. No build step, no
assets, no network: every sprite is drawn with canvas paths at runtime and
every sound is synthesised with WebAudio.

## The game

Eight karts (you plus seven named rivals — Bramble, Saffron, Miso, Juniper,
Cobble, Taffy, Pico), three circuits, three laps each:

- **Cloverfield Circuit** — rolling meadow, apple trees, flower patches, a
  grandstand full of coloured dots who believe in you.
- **Duneberry Dash** — sunset desert, cacti, mesas, tighter chicanes.
- **Frostlight Harbor** — dusk snow, lamp glow, pines and snowmen.

The menu runs a live attract race behind the panels. Pick a circuit card and
a kart colour, hit START RACE, hold the throttle through the countdown for a
launch boost, and race. The results sheet lists every finisher with total
time (or metres behind) and best lap; Race Again / Next Track / Menu follow.

## Controls

| Input | Action |
|---|---|
| ↑ / W | accelerate (hold through countdown for a launch boost) |
| ↓ / S | brake, then reverse |
| ← → / A D | steer |
| Shift (hold, with steering) | drift — release for a mini-turbo (blue, then orange) |
| Space / E / mouse click | use held item |
| Mouse hold + drag | steer toward the pointer |
| Esc / P | pause |
| R | restart race |
| M | mute |

## Items (from the glowing ? boxes)

Item rolls are weighted by race position — leaders get defensive tools,
the back of the pack gets comebacks:

- **Comet Boost** / **Triple Comet** — speed burst(s) with flame cones.
- **Peel Trap** — dropped behind you; whoever touches it spins.
- **Oil Slick** — same idea, longer slide.
- **Seeker Sprocket** — a brass gear with a red eye that homes on the kart
  ahead and spins it.
- **Bubble Shield** — absorbs one hit, pops with a chime.

Boost pads (blue chevrons) give a short burst to anyone who clips them.
Off-road slows you to a bog with dust and rumble; wrong-way driving is
called out on screen.

## How it works

- `game/src/tracks.js` — each circuit is a closed Catmull-Rom loop through
  hand-placed control points, resampled into a centreline carrying tangent,
  normal, arc length and curvature. Physics, AI, minimap and rendering all
  read that one sampled loop, so they cannot disagree about the road.
- `game/src/game.js` — fixed-timestep (60 Hz) simulation, rotating chase
  camera, arcade kart physics (forward/lateral velocity split, grip model,
  drift state with charge tiers), AI drivers that steer to a lookahead point
  with per-driver line offsets, curvature-based corner speeds, overtaking
  shifts, item use and gentle rubber-banding. HUD: standings tower, lap and
  clock with best/last lap, live minimap, position, item slot with roulette,
  speedometer arc, name tags over every kart.
- `game/src/audio.js` — procedural WebAudio: two-oscillator engine hum
  tracking speed, band-passed skid noise, and oscillator jingles for
  pickups, countdown, hits and the finish fanfare. Created on first gesture;
  M or the speaker button mutes.

Balance was tuned against an autopilot that drives the player kart with the
same AI brain as the rivals: it finishes P2 / P1 / P3 across the three
circuits, so a human using drifts, items and boost pads can win, and nobody
wins by holding one button.

## Verification hooks

`window.__ww` exposes `snapshot()` (mode, standings, lap, times) and
`stage(name)` for screenshots and headless play-tests. Staging fast-forwards
the real simulation and searches for a representative moment (item row
ahead, pack in frame, a corner to drift) rather than posing anything.
`?auto=1&track=N` starts an autopilot race. These hooks are inert during
normal play.

## Hand-in

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes
`dossier.json` via the vendored `vendor/makefun-game.ts`, then parses the
dossier back and cross-checks it against the copied tree.
