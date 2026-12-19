# Sound: a code-made score that follows the picture

Half of "premium" is sound. A film with a generic stock loop feels cheap; a film where every
catch, click and fold has its own small sound in key, on the beat, feels made by hand.

Glint makes all sound in code (numpy, no samples, no downloads): instruments, effects, a
score generated from `film.json`, mastering and a check. See `sound/README.md` for the full
list of event kinds, instruments and style presets.

## Principles

### 1. Every visible action has a sound, from the same timeline
- `film.html` exposes `window.EVENTS`: an array of `{t, kind, gain?, pan?, note?, dur?}`,
  computed by the SAME timeline code that moves the picture. Never type event times by hand
  from watching the video.
- Every number field of a cue (`t`, `gain`, `db`, `pan`, `vel`, `dur`, ...) must be a real number.
  `F.cue` drops a `null` / `undefined` field with a warning; an event written another way with
  `gain: null` stops `glint.py sound` with the event's index, time, kind and field named.
- Item arrivals, catches, clicks, folds, demo marks (from each face's `marks`), the WOW,
  the END lay-in, row ticks, the loop move: all of them are events.
- Pan follows the picture: an event on the left of the frame pans left (pan -1..1 from the
  object's screen x).

### 2. Hits land one frame after the picture event
- The ear expects the sound a moment after it sees the contact. Emit `t` = picture contact
  time + one frame (1/fps, about 16.7 ms at 60 fps) for impacts, catches and clicks.
- Whooshes and swells lead INTO the event: start them before the contact so they peak at it.
- A hit that is early by even 20 ms feels wrong; check the timing report of the sound check.

### 3. Music follows the picture
- Choose `music.bpm` so item periods are whole beats, and land item catches on the grid
  (for example every catch on beat 3 of its bar).
- The grid starts at `music.offset` (seconds, default 0): beat k is at `offset + k x 60 / bpm`.
  The hook lands by 0.5 s, so set `offset` to the hook's landing time (for example 0.4) and
  the first downbeat lands with it, whatever the tempo. Without it, at 116 BPM the first beat
  after 0 is at 0.517 s, too late for rule 3.
- `music.sections` in `film.json` = the picture sections: hook, items, big moments every 5,
  WOW, END. The texture changes where the picture changes.
- Arrivals can climb a melody: each catch sound gets the next note of the scale, so the list
  itself becomes a tune.
- Big moments (every 5 items): the arrangement opens, the harmony steps up.

### 4. Silence before the WOW
- Half a beat to one beat before the WOW, drop the drums or thin the music to a breath.
- The WOW gets the widest sound of the film (a shimmer cloud panned with the moving parts,
  the motif in long notes, a soft low swell).
- Then the END returns calmly: soft ticks as the rows lay in, a resolved chord.

### 5. A loud first second
- The hook starts ON the motif, no intro. A sound hit at the first payoff (0.25-0.5 s).
- The first second must sit within about 3 LU of the whole film. A quiet first second
  (-23 LUFS when the film is -14) loses the viewer who scrolls with sound on.
- Punchy hits up front: phone speakers eat bass, so the hits need presence in 2-5 kHz.

### 6. A real ending
- HERO / LAUNCH films: a resolved final chord that decays naturally with the room tail.
  Never a hard cut, never a fade that starts before the picture settles.
- LOOP films: the tail overlaps the head in a circular buffer, so the seam is inaudible
  (no gap, no click, no clash of two chords). Set `loop: true` in `film.json`.

### 7. Loudness and peaks
- Integrated loudness -14 LUFS (±1), measured with BS.1770 gating.
- True peak <= -1 dBTP at the gate. Master to about -2 to -3 dBTP, because the AAC encode
  adds overs. The mux step does no limiting.
- 48 kHz stereo, length exactly the film's length.
- Clean and airy: keep 200-500 Hz from getting muddy, effects clearly audible but never harsh
  (effects about 8-12 dB under the music on average, transient hits above it).

## Choosing a style

Sound must match the material and the motion of the hero. Pick a style preset in
`film.json` (`music.style`), then give the object its own signature sounds:

| Hero / mood | Style | Signature effects |
|---|---|---|
| Glass, sunlit, calm, expensive | felt-piano calm | pitched glass tings, soft wire creaks |
| Paper, notebook, flipbook, cosy | music-box waltz | paper swishes, page riffles, pencil scratches |
| Black glass, precise, mechanical | minimal pulse | ratchet clicks, detents, glossy ticks |
| Big reveal, launch, cinematic | warm cinematic swell | low swells, airy whooshes, soft impacts |

Use the preset names exactly as `sound/README.md` lists them. Make every film sound different
from your last one: change the style, the key and the signature sound.

Demo sounds: one small, distinct sound per item, in key, taken from what the demo shows
(a paper fold, a perfume spritz, a train whistle, a pen scratch). Typing is nearly inaudible.

## Commands

Run inside the film project, after the picture timeline is locked:

```bash
python <skill>/scripts/glint.py events    # dumps window.EVENTS to out/audio/events.json
python <skill>/scripts/glint.py sound     # runs sound/score.py: film.json + events.json -> out/audio/mix.wav
python <skill>/scripts/glint.py mux       # AAC 192k, video stream copied -> out/film.mp4
python <skill>/scripts/glint.py check out/film.mp4   # the gate: loudness, true peak, sync, frames
```

- `events` needs the page to load, so it uses the browser once; `sound` is CPU only and can
  run while the GPU renders the final (changing `music` does not invalidate the final's chunks,
  unless the picture reads `music` bpm / offset: engine.md section 8).
- Level a cue after the final has started: write it in `cues.json` (`gain`, `shift`, `drop`,
  `add`; engine.md section 8), not in film.html. The chunk hash skips `cues.json`, and `sound`
  re-applies it on every run without a page boot. A buried hit that gain alone cannot lift
  (dense clicks under a kick): `shift` it off the kick by 20-40 ms or `drop` every other one.
- `sound` runs the sound check right after scoring. On spectral mud the master already trims
  up to 5 dB around 320 Hz; if the check still fails it prints the fix (usually: move
  `music.key` up a third or more, or pick a lighter style).
- After ANY timing change to the picture (an item beat longer, an ending grown), run `events`
  and `sound` again. A score made from an old timeline drifts out of sync by the end.
- If only the tail changed, it is fine to regenerate the whole score; it takes about a minute.

## Events in code

Compute events in the same module that computes the picture timeline, once, at load:

```js
const FPS = 60, F1 = 1 / FPS;
window.EVENTS = [];
for (const it of TIMELINE.items) {
  // whoosh peaks at the catch, so it starts before it
  EVENTS.push({ t: it.catch - 0.30, kind: 'whoosh', dur: 0.30, pan: it.screenX });
  // the catch itself, one frame after the contact, climbing a melody
  EVENTS.push({ t: it.catch + F1, kind: 'ting', note: it.note, gain: 0.9, pan: it.screenX });
  // demo cues from the item's face marks (seconds of demo time)
  for (const [kind, p] of Object.entries(FACE[it.n].marks))
    EVENTS.push({ t: it.demoStart + p + F1, kind, gain: 0.6, pan: it.screenX });
}
EVENTS.push({ t: TIMELINE.wow, kind: 'swell', dur: 2.5 });
EVENTS.sort((a, b) => a.t - b.t);
```

Use only event kinds that `sound/README.md` lists. Unknown kinds are skipped or reported by
the sound check; do not invent names.

And the music block of `film.json`, matched to the picture:

```json
"music": {
  "bpm": 150, "key": "D major", "meter": "4/4", "style": "<preset from sound/README.md>", "offset": 0.4,
  "sections": [
    {"t": 0.0,  "name": "hook"},
    {"t": 0.5,  "name": "items"},
    {"t": 10.6, "name": "lift"},
    {"t": 27.1, "name": "breath"},
    {"t": 27.4, "name": "wow"},
    {"t": 31.0, "name": "end"}
  ]
}
```

Pick the tempo from the item period: if an item lasts 1.6 s, 150 BPM gives 4 beats per item
(0.4 s per beat). Then place each catch exactly on a beat time (`offset + k x 0.4`).

## Common sound faults

| Fault | Fix |
|---|---|
| Hook quiet, music fades in | start on the motif at full level; a hit at the first payoff |
| Hits feel early or late | events from the timeline, impacts at contact + 1 frame |
| Every catch sounds the same | climb a melody, vary the mechanism sound per arrival kind |
| Mud, boomy on laptops | the master trims 200-500 Hz up to 5 dB by itself; beyond that move `music.key` up (F# minor -> A minor), use a lighter style, lower low pitched cues |
| Thin on phones | give hits a 2-5 kHz transient; phones have no bass |
| Click at the loop seam | circular buffer, crossfaded tail; check the seam in the sound check |
| Ending cut | real decay of the last chord; the mix is exactly the film length |
| Peaks over after encode | master to -2 to -3 dBTP, never rely on the mux to limit |

## Writing a sound brief (when an agent makes the score)

Keep it to 10-15 lines:
1. One line about the film (hero, material, what happens).
2. MUSIC: style, tempo (and felt tempo), key, the hook motif in words, how sections change,
   what happens at big moments, the WOW, the END, the loop or the ending.
3. EFFECTS: per mechanism (arrival, catch, turn, dip), plus one demo sound per item.
4. MIX: who leads, -14 LUFS, true peak target, no mud, effects audible.
5. Not like: list the styles of your last films so it does not repeat.
6. Deliver: mix.wav, the check report with PASS, a spectrogram looked at.

## Mute test

The picture must tell the story without sound. Sound adds emotion and rhythm; it never
explains what the viewer cannot see.

## Check before you move on

- [ ] EVENTS come from the picture timeline; every visible action has a sound.
- [ ] Impacts at contact + 1 frame; whooshes peak at the contact.
- [ ] Catches on the beat grid; sections match picture sections.
- [ ] A breath before the WOW; the WOW is the widest moment.
- [ ] First second loud; a real ending (or a seamless loop seam).
- [ ] -14 LUFS ±1, true peak <= -1 dBTP after encode; no clicks, no muddy low mids.
- [ ] `events` and `sound` re-run after every picture timing change.
