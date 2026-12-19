# Glint film project

`film.html` is the film: it builds the world once, then poses it as a pure function of time `t`.
`film.json` holds the format, length, shutter, render settings and the music brief.
`engine/` is a copy of the Glint engine (three.js r160 vendored, MIT).
Every engine function, preset and option: `<skill>/references/engine.md`.

## The starter film

A brass spinning top on an oiled walnut table in a low late sun through a window (warm key,
cool fill, a long soft shadow). It is already spinning at frame 0, wobbles, falls with a knock,
bounces twice on its rim, rolls round its tip to rest on its side (true rolling, tip and rim
exactly on the table), and the camera makes one move into a held end. Replace the world, keep
the pattern.

## Walkthrough of film.html, block by block

1. **Import map and imports.** `three` points at `./engine/vendor/three.module.js`, addons at
   `./engine/vendor/addons/`. Then `glint.js` (film, camera, math, geometry helpers),
   `materials.js` as `M`, `env.js` as `ENV`.
2. **`const F = await createFilm()`.** Reads `film.json` and the `?res=` render scale. `F.LEN`
   is the length in seconds, `F.scene` the scene.
3. **Timeline.** `TF` (the top starts to fall), `TH` (the rim hits), `B1`, `B2` (bounces), `TS`
   (stops rolling), `TE` (camera settled). Every later block reads these numbers, so retiming
   the film means editing one block. They are derived from `LEN`, so the action keeps its pace
   when the film gets longer.
4. **World.** One line: `ENV.stage(F, 'tabletop-window', { scale: .35, surface: 'walnut' })`
   builds the whole set: a low warm sun through a window (gobo, soft long shadow), a cool fill,
   the window in reflections, an oiled walnut table glued from boards (its top at `y = 0`), a
   plaster wall with a soft pool of light, and a matching exposure. `scale` is the set size in
   metres: it places the lights and fits the shadow camera so contact shadows stay tight. Swap
   the name for `gallery-day`, `colour-studio`, `studio-dark` or `night-warm` to restage it.
5. **Hero.** The top is one `lathe` profile in metres (body, stem, knob) in `M.brass`, plus a
   crown disc whose canvas print (`mkC` -> `canvasTex`) has a spiral so the spin reads. The
   group `top` holds the tilt, the inner `spinner` holds the spin; `F.shadow(top)` turns on
   shadows. `RIM` / `TILT_REST` compute the exact resting tilt from the profile.
6. **Motion.** The spin and the precession are integrated ONCE into tables (`PSI`, `PHI`) and
   looked up by `t`, so the frame stays a pure function of `t`. `tilt(t)` is wobble, fall,
   two parabolic bounces, rest. `F.animate` poses the top about its tip, so the tip is on the
   table by construction.
7. **Grounding and checks.** Two `ENV.contactShadow` pools (a tight one at the tip; a long one
   under the body that fades in as it lies down). `F.keepAbove(top, 0)` and an `F.addCheck` on
   the tip fill `window.CONFLICTS` if anything goes wrong.
8. **Camera.** `cameraPath` keys: 85 mm, f/5.6, a slow arc while it spins, a locked frame for
   the fall (`hold` keys), one eased move into the held end. `handheld` adds a breath that dies
   out for the fall, comes back briefly after the knock and is gone on the held end.
9. **Sound cues.** `F.cue` for the whoosh of the fall, the knock, two clicks for the bounces and
   a ting at rest, from the same timeline numbers as the picture. For your film put hits one
   frame after contact (`T + 1 / F.FPS`).
10. **Look and start.** `F.setLook` (exposure, tone, saturation, bloom, vignette, grain), then
    `await F.start()`, which publishes `window.READY`, `INFO`, `renderAt`, `renderFrame`,
    `grab`, `EVENTS`, `CONFLICTS` for the CLI.

A shorter skeleton (studio light, a printed card, overlay text) is section 1 of
`references/engine.md`.

## Commands (run inside this folder; `G` = `python <skill>/scripts/glint.py`)

| step | command | output |
| --- | --- | --- |
| look at one frame | `G still 2.5` | `out/stills/still_002.50.png` |
| several frames | `G stills 0,2,4,6,7.9` | `out/stills/sheet.jpg` |
| fast draft | `G preview` | `out/preview.mp4` + `out/preview_sheet.jpg` |
| speed | `G time` | seconds per frame at the final settings |
| final | `G final --chunks <big disk folder>` | lossless chunks (resumable) |
| encode | `G encode --chunks <same folder>` | `out/film_silent.mp4` |
| sound | `G events` then `G sound` | `out/audio/events.json`, `out/audio/mix.wav` |
| mux | `G mux` | `out/film.mp4` |
| gate | `G check` (or `G check --no-audio`) | `out/check.json`, `out/check_sheet.jpg` |

## What film.html must do

- `const F = await createFilm()` (reads `film.json` and `?res=`), build the scene, then
- `F.animate(t => ...)` pose everything from `t`, `F.camera(t => state)` (use `cameraPath`),
- `F.cue(t, kind, {gain})` for every visible action, `F.keepAbove / keepApart / addCheck` for clearance,
- `await F.start()`: it sets `window.READY`, `INFO`, `renderAt`, `renderFrame`, `grab`, `EVENTS`, `CONFLICTS`.
