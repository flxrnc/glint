---
name: glint
description: Make beautiful, detailed motion films in code (three.js rendered on the GPU, a code-made score, real motion blur) built around one crafted hero object with physical materials (glass, brass, gold leaf, satin, porcelain, ice, wood, paper, felt), a DP camera and a clean in-world ending. Use when the user asks for a motion video, an animated promo or launch film, a product reel, an animated list or carousel of tools or features, a looping social animation, or "a beautiful animation" of anything, in 4:5, 9:16, 16:9 or 1:1. Not for editing existing footage or for UI micro-animations inside an app.
---

# Glint

Glint turns a coding agent into a small motion studio. A film is one HTML page that draws
every frame as a pure function of time; the CLI renders it on the GPU with supersampling,
linear-light motion blur and depth of field, scores it with code-made instruments, and checks
the result before you ship it.

The direction guides in `references/` matter more than the engine. They hold the rules that
separate a premium film from slop. Read the ones named in each step.

## Setup

```bash
python <skill>/scripts/glint.py doctor          # deps, browser, ffmpeg, GPU; prints fix commands
python <skill>/scripts/glint.py new my-film --kind list --format 4:5 --seconds 30
cd my-film                                       # every other command runs here
```

`--kind list | launch | loop | ident` sets the length default, the loop flag, the final render
settings (1.5x, 16 subframes), the music sections and a beat table stub in `brief.md`.
A list takes `--items N`: the beat table gets N item rows and the length follows (about
2.2 s per item) unless you pass `--seconds`.
A project is `film.html` (scene + timeline), `film.json` (format, fps, frames, shutter,
render settings, music) and `out/` (stills, previews, final, audio).
`film.html` must expose `window.READY`, `window.INFO`, `window.renderAt(t, n)`,
`window.renderFrame(f, n)`, `window.grab()`, `window.EVENTS` and `window.CONFLICTS`.
Start from `template/film.html`; it shows every one of them. Every engine function, material,
light setup, camera key and CLI setting is in `references/engine.md` (section 1 is a short
skeleton film you can paste and run).

## Workflow

1. **Brief.** Fill in `brief.md`: film kind (LIST, LAUNCH, LOOP, IDENT), length, format, the
   content (`items.json` for lists), palette in hex, beat table, shot list, sound idea.
   Read `references/story.md`.
2. **Idea.** Write three pitches, score them, pick one: one crafted hero object, a material
   that transforms by itself, a hook already happening at frame 0, an in-world END, staging
   that makes clipping impossible. Read `references/idea.md`.
3. **Pilot.** Look still first, approved at phone width. Start from a stage: pick one
   (`ENV.stage(F, 'tabletop-window' | 'gallery-day' | 'colour-studio' | 'studio-dark' |
   'night-warm', { scale })`), then light for your object (move the key, add reflection
   `cards`). Never ship a plain grey sweep. Then the hero engine, the whole timeline, 3
   finished items, a rough WOW and END. Read `references/engine.md` (the API),
   `references/look.md`, `references/camera.md`, `references/items.md`.
4. **Stills review.** One `glint.py stills 0.3,2,5.5,...` call for all times (each command
   boots the page once, 5-15 s), `glint.py preview`, then `glint.py sheet` for motion and WOW
   sheets. Judge a detail with `--crop x,y,w,h` (output px, or fractions) and `--zoom 2` on
   `still` / `stills` (with `--res 2x` the crop has real detail). A partial preview
   (`--from 8 --to 14`) keeps its times: `sheet` reads the right frames from it.
   A shader that fails to compile stops `final` and is printed by `still`, `stills` and
   `preview`: fix it before you judge a frame. Watch at real speed at phone size, with and without sound. Write one fix list tied
   to exact seconds. Read `references/review.md`.
5. **Build.** All items and the world polish, in parallel if each agent can own its own files.
   Read `references/parallel-agents.md`.
6. **Draft.** `glint.py preview` of the whole film; watch it like a viewer.
7. **One fix round.** Fix what reads on a phone at speed. Timing locked unless the list says.
8. **Final || sound.** `glint.py time` (minutes at the final settings: "now" as measured and
   "alone" when other work shares the GPU), `glint.py final` then
   `glint.py encode` on the GPU; at the same time `glint.py events` then `glint.py sound`
   (scores and runs the sound check) on the CPU. Changing `music` does not void the chunks
   (unless the picture reads its bpm / offset); tune cue levels in `cues.json`, never in
   film.html, once the final runs. Read `references/sound.md`.
9. **Mux.** `glint.py mux`.
10. **Check.** `glint.py check out/film.mp4` must pass. Watch the final once, start to end.

## The 12 rules that matter most

1. **One hero object carries the content.** It fills 55-70 % of the frame height. No themed
   world, no containers (globes, rooms, stickers), no plaques or UI chips in 3D.
2. **Material WOW.** Name the material that transforms by itself and the scale reveal where
   all the parts become one beautiful thing. An object plus labels is not an idea.
3. **Hook at frame 0.** Something is already happening; the first payoff and sound hit land by
   0.5 s (`music.offset` puts beat 1 there); frame 0 works as a still. The hook is never a shot
   from the ending. In a loop, frame 0 is the seam: mid-motion, nothing missing.
4. **Clipping impossible by design.** Fixed slots, rigid structures with their own bands,
   closed-form motion, nothing carried, dissolves instead of merges. `CONFLICTS` must be empty.
5. **Every shot readable for at least 2 s.** No glimpse inserts, no whip pans, no zoom in and
   out, no frame without a lit subject.
6. **Items read in 2 s.** Name + one-line function + a familiar object doing a clear
   before -> after, paid off by 0.5 s, names readable for at least 1 s. A new demo per item,
   never a repeated motif.
7. **Physical materials and real light.** Glass with thickness, a bright edge and Fresnel;
   metals with dark reflections; one key direction, fill, rim, contact shadows, real blacks.
   No milky haze, no purple gradients, no beige wash.
8. **Render like a camera.** Linear-light accumulation, 16 subframes, 1.5x supersampling,
   object shutter 0.4-0.5, camera shutter about 0.4x of it, DOF only on the background, f-stop
   picked from the distance (tabletop at 0.3 m needs f/8-16: table in `references/camera.md`).
9. **A DP shot list.** Lenses 35/50/85 mm, 3-4 rack focus pulls, cuts on action, never too
   close, a locked frame for catastrophe, an opening move and one bold move at the climax.
10. **The continuous ending.** A close, lingering WOW (about 2.5 s), then ONE eased camera move
    (about 2 s, no cut) into the in-world END, held at least 3 s. END list rows never touch
    (measured gaps >= 10 px). A loop has no END move: its name stays readable on a fixed part
    and the camera closes on itself; an ident ends on its mark held 3 s.
11. **Sound from the same timeline.** `window.EVENTS` from the picture code; hits one frame
    after contact; catches on the beat; a breath before the WOW; a loud first second;
    -14 LUFS, true peak <= -1 dBTP; a real ending or a seamless loop.
12. **Good enough, then ship.** Stills round, one fix round, final. Fix what reads on a phone at
    speed; skip freeze-frame nits. Watch as a viewer, not only through the gates.

## Ban list (short)

Containers and plaques, toy or clip-art props, bare primitives, AI-anime faces, generic
glowing orbs, purple gradients, beige or milky haze, decorative particles, eyebrow labels,
uppercase mono decoration, 01/02 counters as decoration, em dashes in on-screen copy,
slogans under the final list, other companies' logos. Full list: `references/idea.md`.

## Formats

| Format | Size | Use |
|---|---|---|
| 4:5 (default) | 1440 x 1800 | phone feeds |
| 9:16 | 1080 x 1920 | stories, shorts |
| 16:9 | 1920 x 1080 | landscape, sites |
| 1:1 | 1440 x 1440 | grids |

All at 60 fps. Safe margins 64 px. Text sizes scale with frame width (`references/items.md`).

## Commands

| Command | What it does |
|---|---|
| `doctor` | checks Python deps, browser, ffmpeg, GPU; prints exact fix commands |
| `new <dir> --kind K [--format 4:5] [--seconds S] [--loop]` | creates a project (K = list, launch, loop, ident) |
| `still T [--n 16] [--res 1x]` | one still at time T |
| `stills T1,T2,...` | one sheet + a full-res PNG per time, one page boot |
| `preview [--res half] [--from A --to B]` | fast mp4 + contact sheet (1 still per second) |
| `sheet --from A --to B --fps N` | motion (2/s) or WOW (10/s) sheet from the newest video, else rendered |
| `seam` | loops: last 8 + first 8 frames, brightness and step at the seam |
| `time` | seconds per frame and minutes at the film.json render settings, materials warmed first; warns when the GPU is busy |
| `final` | resumable lossless chunks at final settings; progress + ETA every 20 frames |
| `encode` | H.264 High, CRF 14, yuv420p, 60 fps CFR, bt709 tags |
| `events` | writes `window.EVENTS` (+ the sound-only edits in `cues.json`) to `out/audio/events.json` |
| `sound` | code-made score + effects + master to `out/audio/mix.wav` |
| `mux` | AAC 192k, video copied, to `out/film.mp4` |
| `check out/film.mp4` | the gate: frames, flashes, steps, seam, loudness, peaks, conflicts |
| `ffmpeg <args>` | the bundled ffmpeg (often not on PATH) |

Run as `python <skill>/scripts/glint.py <command>` inside the project folder.
The final render refuses a software (CPU) renderer; previews can use `--allow-cpu` (slow).
A page error before READY aborts at once with its text. `--query "debug=1"` passes switches
to the page for stills and previews (never to the final).

## Where to read more

| File | Read it when |
|---|---|
| `references/engine.md` | writing film.html: every engine function, material preset, light setup, camera key, cue field, speed numbers, troubleshooting |
| `references/idea.md` | choosing the idea; the full ban list; anti-clipping staging |
| `references/story.md` | timing a LIST, LAUNCH (spot or film), LOOP or IDENT; WOW; the ending; loops |
| `references/look.md` | materials, light, staging the background, colour, detail, render quality |
| `references/camera.md` | the shot list, lenses, DOF, phone framing, transitions |
| `references/items.md` | item demos, the face contract, text sizes, the END list |
| `references/sound.md` | sound principles and the events / sound / mux commands |
| `references/review.md` | the review loop, sheets, tests, the frame audit, what is good enough |
| `references/parallel-agents.md` | splitting a film across parallel subagents in Claude Code or Codex |
| `sound/README.md` | instruments, effects, event kinds, style presets |
| `template/README.md` | the starter project and the `film.html` API |
