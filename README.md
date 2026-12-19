<h1 align="center">glint</h1>

<p align="center"><b>Motion design for Claude Code and Codex.</b><br>
One sentence in, a finished film out: a crafted object, real materials and light, a camera, a score.</p>

<p align="center"><a href="assets/promo.mp4"><img src="assets/promo.gif" alt="Glint launch film: a beam of light splits into ribbons that carry what Glint does" width="100%"></a><br><sub>Launch film (32 s, with sound): <a href="assets/promo.mp4">assets/promo.mp4</a></sub></p>

```bash
npx skills add Florencvv/glint
```

## Quick start

1. **Ask.** In Claude Code or Codex, start your request with `use glint:`

   ```
   use glint: a 10 second film for a perfume called Noon. A heavy faceted glass bottle
   with a brass cap on a plinth in a sunlit gallery, the sun moves across it and throws
   coloured caustics on the wall. Calm, luxurious, with a soft score.
   ```

2. **Preview.** The agent writes a brief, picks an idea, lights a still, then renders a fast
   preview (`out/preview.mp4` + a contact sheet) and fixes what it sees.
3. **Final.** It renders the final on your GPU, scores the sound from the same timeline, muxes
   and runs the check. You get `out/film.mp4`.

## Gallery

Every film below was made end to end by a fresh coding agent that had only this skill, the
prompt shown and the default render settings (16:9, final quality, the check must pass). No hand
edits. Click a still for a short clip.

### Noon (launch spot, 10 s, 16:9)
[![Noon: a faceted perfume bottle in a sunlit gallery](assets/perfume.jpg)](assets/perfume.mp4)
```
use glint: a 10 second film for a perfume called Noon. A heavy faceted glass bottle with a brass cap on a plinth in a sunlit gallery, the sun moves across it and throws coloured caustics on the wall. Calm, luxurious, with a soft score.
```

### Halcyon (launch spot, 10 s, 16:9)
[![Halcyon: keycaps seat themselves on a mechanical keyboard](assets/keyboard.jpg)](assets/keyboard.mp4)
```
use glint: a 10 second launch film for a premium mechanical keyboard called Halcyon. Low-profile aluminium case, cream and sage keycaps, one orange Enter key. Make it feel like an expensive product reveal, warm light, with music.
```

### Paper crane (story spot, 10 s, 16:9)
[![A page folds itself into a paper crane under a brass lamp](assets/night.jpg)](assets/night.mp4)
```
use glint: a 10 second cosy night film for my bookshop. A brass desk lamp clicks on over an old open book on a wooden desk, and the pages fold themselves into a paper crane that lifts off and circles the lamp. Warm, quiet, a little magical, with soft piano.
```

### Nest (seamless loop, 8 s, 16:9)
[![Three glazed cups stack and spin in a colour studio](assets/ceramics.jpg)](assets/ceramics.mp4)
```
use glint: an 8 second seamless loop for my ceramics studio. Three glazed cups in bold colours (cobalt, mustard, coral) stack themselves, spin like a potter's wheel and unstack, in a bright colour studio. Playful but crafted, with a little marimba.
```

### Five spices (list film, 12 s, 16:9)
[![Five spices in glazed dishes on a stone counter](assets/spices.jpg)](assets/spices.mp4)
```
use glint: a 12 second 16:9 list film, 'Five spices every kitchen needs': cinnamon, star anise, saffron, cardamom, smoked paprika. Each spice gets its own little moment in a small glazed dish on a warm stone counter, then all five line up as a list at the end. Rich colours, warm light, a light upbeat score.
```

## What it does

- **One crafted hero object.** The idea step pitches three concepts and picks one object whose
  material transforms by itself, a hook that is already moving at frame 0 and an ending inside
  the world: the name engraved, printed or set in the scene.
- **Real materials and light.** Physical presets for glass with thickness and caustics, brass,
  gold leaf, glaze, porcelain, satin, ice, paper with back-light, wood, slate, felt. Five ready
  stages (window table, sunlit gallery, colour studio, dark studio, warm night) to light from.
- **A camera, not a viewport.** Lenses in mm, focus distance and f-stop, rack focus,
  handheld drift, loop-safe paths, a DP shot list in the docs.
- **Subframe motion blur.** Every frame is 16 jittered subframes accumulated in linear light at
  1.5x resolution: motion blur, anti-aliasing, depth of field and soft shadows in one pass.
- **A score from the same timeline.** The picture code emits its own sound cues (`window.EVENTS`);
  code-made instruments, effects and a master turn them into music and hits on the right frame.
  Mastered to -14 LUFS, true peak under -1 dBTP.
- **Checks before you ship.** Clearance checks while rendering (nothing clips through anything),
  then a gate on the final: frames, black or flash frames, jumps, loop seam, loudness, peaks.

## Requirements

| Need | Notes |
|---|---|
| Python 3.10+ | with `numpy`, `pillow`, `playwright`, `imageio-ffmpeg` (`scipy` optional) |
| Playwright Chromium | `python -m playwright install chromium` |
| ffmpeg | comes with `imageio-ffmpeg`, nothing to install on PATH |
| Node.js | only for `npx skills add` |
| A GPU | recommended. Finals refuse a software (CPU) renderer; previews can run on CPU, slowly |

`python <skill>/scripts/glint.py doctor` checks all of this and prints the exact fix commands.

**How long a 10 s film takes.** The final of a 10 s 16:9 film is 600 frames at 1.5x with 16
subframes: on an RTX 4060 Ti the example films rendered at 2.1 to 3.6 s per frame, so about 20 to
35 minutes. A half-res preview runs at about 0.2 s per frame. From prompt to a checked film the
agents took about 1 to 2 hours, most of it on the look and the fix round. `glint.py time`
measures your machine before you commit.

## CLI cheat sheet

Run inside the film folder: `python <skill>/scripts/glint.py <command>`.

| Command | What it does |
|---|---|
| `doctor` | checks Python deps, Chromium, ffmpeg, GPU |
| `new my-film --kind list --format 4:5 --items 8` | new project (`list`, `launch`, `loop`, `ident`; `--seconds`, `--loop`) |
| `still 2.5 --crop 0.4,0.3,0.3,0.3 --zoom 2` | one frame, optionally a zoomed detail |
| `stills 0.3,2,5.5,9` | several frames on one sheet, one page boot |
| `preview --from 4 --to 8` | fast half-res mp4 + contact sheet (whole film without `--from/--to`) |
| `sheet --from 6 --to 8 --fps 10` | motion or WOW sheet from the newest video |
| `seam` | loops: last 8 and first 8 frames, step at the seam |
| `time` | seconds per frame and minutes at the final settings |
| `final --chunks /big/disk/my-film` | resumable lossless chunks at final settings |
| `encode` | H.264 High, CRF 14, 60 fps CFR, bt709 |
| `events` then `sound` | sound cues from the page, then score + master to `out/audio/mix.wav` |
| `mux` | picture + sound to `out/film.mp4` |
| `check out/film.mp4` | the export gate (exit 1 on fail) |
| `ffmpeg <args>` | the bundled ffmpeg |

## Tips for great prompts

- **Name one object and its material.** "a heavy faceted glass bottle with a brass cap" beats
  "a perfume ad".
- **Say what transforms by itself.** Caps seat themselves, pages fold into a crane, cups stack
  and spin. That motion is the film.
- **Give the place and the light.** Sunlit gallery, a desk by a window, a bright colour studio,
  a lamp at night.
- **Give the words.** Product name, list items, a title. Glint never invents a brand, so with no
  name the film ends on the object.
- **Set length, format and mood.** "10 second", "8 second seamless loop", "4:5", "calm, with soft
  piano". Short films (8 to 15 s) come out best.

## FAQ

**Will it cook my GPU?** Run one render at a time. A final keeps the GPU at full load for 20 to
40 minutes, like a game. `time` warns when something else is already using the GPU, and `final`
resumes from the last finished chunk, so you can stop it (Ctrl+C) and continue later. Use
`--nchunks` for more, shorter chunks.

**Where do the files go?** Into the film folder: `film.html` (the film), `film.json` (format,
length, render settings, music), `brief.md`, and `out/` for stills, previews, sound and the final
`out/film.mp4`. Lossless chunks are large (0.5 to 1 GB for a 10 s film): point
`final --chunks` and `encode --chunks` at a big disk and delete them once you keep the film.

**Can it loop?** Yes. Ask for "a seamless loop" or use `new --kind loop` (or `--loop` on any
kind). The camera and motion close on themselves, and `seam` plus `check` measure the join.

**4:5 or 9:16?** Both. 4:5 (1440 x 1800) is the default for phone feeds; 9:16 (1080 x 1920),
16:9 (1920 x 1080) and 1:1 (1440 x 1440) are one flag away (`--format`), all at 60 fps.

**Can I edit a film by hand?** Yes. A film is one HTML page that draws every frame as a pure
function of time. Open it, change a colour or a timing, run `still` again.

**Install without npx?** Copy `skills/glint` into your agent's skills folder, for example
`~/.claude/skills/glint` for Claude Code.

## License

MIT, see [LICENSE](LICENSE). three.js is vendored under its own MIT license in
`skills/glint/engine/vendor/`.
