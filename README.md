# best-flight-game-20261220-1200-v2

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/alexchen950615/best-flight-game-20261220-1200-v2/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/alexchen950615/best-flight-game-20261220-1200-v2/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

**Saffron Coast Courier** — fly the little evening mail plane over a golden
archipelago. Thread the beacon rings, drop parcels onto painted bullseyes
(a predicted-landing marker shows where she'll fall), ride thermals for free
climb, watch fuel and airframe, dodge bird flocks — then bring her home to the
island strip and land her gently for the grade. Three postal routes (Dawn
Archipelago, Canyon Post, Storm Lighthouse) plus free flight; four cameras
(chase, cockpit with a lit dashboard, orbit, tower); autopilot assist;
synthesised engine, wind and evening-pad audio; personal bests in
localStorage. Pure WebGL + canvas HUD, no libraries, no network, no build step.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or serve `game/` with any static HTTP server and open `game/index.html`.

## Controls

| Keys | Action |
|---|---|
| Shift / Ctrl, mouse wheel | Throttle up / down |
| W / S or ↑ / ↓ | Climb / descend |
| A / D or ← / → | Bank left / right (banking turns her) |
| Mouse (click sky to toggle) | Steer gently |
| Q / E | Rudder |
| Space / F | Drop the parcel |
| C | Camera: chase → cockpit → orbit → tower |
| L | Autopilot assist |
| B | Wheel brakes |
| R | Restart route |
| P / Esc | Pause |
| M | Mute |
| H | Help |

## Layout

- `game/index.html` + `game/style.css` — page and postcard UI
- `game/src/main.js` — screens, input, cameras, particles, render loop
- `game/src/flight.js` — flight model, route logic, scoring and grades
- `game/src/world.js` — the archipelago height field and the three routes
- `game/src/geometry.js` — low-poly terrain, props, plane and ring meshes
- `game/src/renderer.js` — WebGL renderer (sky, water, fog, clouds, rain)
- `game/src/hud.js` — compass, tapes, horizon, minimap, cockpit dashboard
- `game/src/audio.js` — all sound synthesised with WebAudio
- `game/src/math3.js` — vectors, matrices, seeded noise
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to `/output`
  and writes `dossier.json` with the kit's `vendor/makefun-game.ts`
- `screenshots/` — 1-cover, 2-cockpit, 3-storm, 4-landing (staged with
  `?shot=cover|cockpit|storm|landing`, real renders of the game)

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
