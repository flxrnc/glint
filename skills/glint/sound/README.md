# Glint sound

A code-made score for a Glint film: instruments, effects, generated music, mastering and a check.
Python 3.10+ with numpy and scipy only. CPU, deterministic (the same film always gets the same
sound), 48 kHz stereo, 24-bit WAV. No samples, no downloads.

## Run it

Inside a film project (the folder with `film.json`):

```bash
python <skill>/scripts/glint.py events   # writes out/audio/events.json from window.EVENTS
python <skill>/scripts/glint.py sound    # runs sound/score.py on this project
python <skill>/sound/check.py .          # the sound check (exit code 1 on any FAIL)
```

Or call the scripts directly:

```bash
python sound/score.py <project> [--no-master] [--no-stems]
python sound/check.py <project>
python sound/check.py --wav any.wav [--loop]
python sound/master.py in.wav out.wav [--target -14] [--ceiling -2] [--loop]
```

`score.py` writes into `<project>/out/audio/`:

| File | What |
|---|---|
| `mix.wav` | the mastered mix, exactly `frames / fps` long |
| `stems/music.wav`, `stems/fx.wav` | music and effects at the same gain (before the peak control) |
| `score.json` | tempo, beat times, bars with chord names, sections, every placed event, music onsets, master report |

`check.py` writes `check_sound.json` and `spectrogram.png` (log frequency, 80 dB range; cyan ticks on
top = events, light lines = section starts).

## film.json (the part the score reads)

```json
{
  "fps": 60, "frames": 1800, "loop": false,
  "music": {
    "bpm": 96, "key": "D major", "meter": "3/4", "style": "music-box-waltz", "offset": 0.0,
    "sections": [
      {"t": 0.0, "name": "hook"}, {"t": 7.5, "name": "build"}, {"t": 15.0, "name": "lift"},
      {"t": 20.625, "name": "wow"}, {"t": 24.375, "name": "end"}
    ]
  }
}
```

- `key`: `D major`, `D`, `Bm`, `F# minor`, `Eb`. `meter`: 3 or 4 (`"3/4"` works). Defaults per style.
- `offset` (seconds, default 0): beat 1 of bar 1 lands here, so the grid is `offset + k x 60 / bpm`. Use it
  when the hook lands between beats: a landing at 0.40 s at 116 bpm needs `offset: 0.4` (else the first beat
  after 0 is at 0.517 s). A film's music starts at the offset (cues before it still play); a loop's music is
  rotated, so the seam stays seamless. Section times stay in film time. `score.json` beats include the offset.
- Section starts snap to the nearest beat. The name sets the role (any other name: hook, build, lift by order,
  or give `"role"` / `"energy": 0..1`):

| Role | Names it recognises | What the music does |
|---|---|---|
| hook | hook, intro, open, start | the motif from the very first frame, light accompaniment |
| build | build, verse, main, items, demo, middle | fuller: groove, bass, pulses |
| lift | lift, chorus, peak, climax, drop, big | everything: pad, doubled melody, bells; a glass shimmer on its downbeat |
| wow | wow, reveal, bloom, magic, break, spin | drums drop, wide pad, a cloud of glass chimes panned like moving parts, the motif in long notes |
| end | end, outro, list, final, resolve | quiet groove, cadence, the final chord |

- The bar before a lift or the WOW pulls back: half a motif, drums on the downbeat only, a reversed piano
  swell grows into the next downbeat. Before the WOW the music also sinks for half a beat (a breath).
- A film (`loop: false`) ends on a resolved tonic chord about 2.2-4 s before the end (IV - V - I cadence),
  that decays with the room; the file ends in silence, never a cut.
- A loop (`loop: true`) is rendered in a circular buffer: reverb tails and notes that run past the end ring
  over the start, the last bar is the dominant that resolves into bar 1. If the bars do not fill the loop
  exactly, the tempo is nudged and the score prints the exact bpm to put in film.json.

## Styles

| `music.style` | Meter, default bpm | Sound |
|---|---|---|
| `music-box-waltz` | 3/4, 96 | music box melody, felt piano oom-pah-pah, celesta answers, brushes, clockwork ticks |
| `felt-piano-calm` | 4/4, 84 | close felt piano motif with rests, rolled chords, glass answers, soft kick, shaker, warm pad |
| `minimal-pulse` | 4/4, 112 | soft mallet motif, plucked 3+3+2 ostinato, round kick, ticks and shaker 16ths, sub bass |
| `warm-cinematic-swell` | 4/4, 76 | long felt piano lines over warm pads, celesta arpeggios, low swells, a slow kick |

Short names also work: `waltz`, `calm`, `pulse`, `cinematic`. Every style uses the same harmony engine
(diatonic chords with open voicings, minor keys get a major V) and a motif in 4-bar phrases (A B A C);
long notes that would rub a semitone against the chord move to the nearest chord tone.

## events.json

```json
[{"t": 1.875, "kind": "impact", "gain": 1.0, "pan": 0.1},
 {"t": 4.375, "kind": "ting"},
 {"t": 15.0, "kind": "riser", "dur": 0.9},
 {"t": 16.875, "kind": "whoosh", "dur": 0.5, "speed": 2.0, "pan": 0.2}]
```

| Field | Meaning |
|---|---|
| `t` | seconds. The event's ANCHOR lands exactly on `t` (see below). Emit picture contact + 1 frame for hits. |
| `kind` | one of the kinds below |
| `gain` | linear level, 1 = the default for that kind (or `db` in dB) |
| `pan` | -1 left .. 1 right, from the object's screen x |
| `note` | MIDI number or a name (`D5`, `F#6`). Pitched kinds without a note get one automatically: a chord tone of the music at `t`, and kinds that repeat within 2 s climb the chord upwards (a list of catches becomes a tune) |
| `dur` | seconds, for sounds with a length (whoosh, swish, creak, crackle, riser, swell, room) |
| `vel` | 0..1, tone of the strike (harder = brighter), default 0.8 |
| `seed` | variation of the same sound |
| extra | `speed` (whoosh 0.3..2.5), `peak` (whoosh position of the pass 0..1), `pan_from`/`pan_to`, `hard` (impact), `notes` (swell chord), `duck` (dB the music dips under this hit) |

Anchors: **attack** = where the sound's front reaches half its peak (hits, notes), **peak** = the loudest
moment (whoosh, swish, cloth: the pass), **end** = the sound swells into `t` and stops (riser, swell),
**start** = begins at `t` (crackle, frost, creak, room).

### Event kinds

| Kind | Anchor | Sound |
|---|---|---|
| `ting` | attack | pitched glass ting (the signature catch) |
| `chime` | attack | celesta note |
| `musicbox` | attack | music box tine |
| `bell` | attack | small bell |
| `piano` | attack | felt piano note |
| `mallet` | attack | soft felt marimba |
| `pluck` | attack | plucked string |
| `sub` | attack | low sub note |
| `kick` | attack | soft round kick |
| `brush`, `snare` | attack | brush on a snare, soft stick snare |
| `shaker` | attack | shaker |
| `tick`, `tock`, `clock` | attack | wooden clockwork tick, its lower tock, an escapement |
| `impact` | attack | something lands: felt thump with a body (`hard: true` for a crack) |
| `hit` | attack | hard impact: crack, knock (pitched by `note`), dusty tail, sub drop |
| `clink` | attack | two glass objects touch (in tune with `note`) |
| `click` | attack | small mechanical / UI click |
| `whoosh` | peak | air of a passing object, pitched by `speed`, pans across |
| `swish` | peak | paper through the air (flutter + crinkle) |
| `cloth` | peak | fabric moving, soft and low |
| `riser` | end | tone + air rising into `t` (ends on `note`, or on a chord tone) |
| `swell` | end | reversed piano + glass chord swelling into `t` (the chord that arrives there) |
| `crackle` | start | ice: sparse cracks with a ring and a low groan |
| `frost` | start | dense fine crackle that grows (crystals spreading) |
| `creak` | start | wood under strain (stick-slip through board modes) |
| `room` | start | quiet room tone; without `dur` it runs to the end of the film |

Levels are set against the music's typical loudness (score.py `FX_DB`, `PITCHED`, `DRUMS`), so the same
events sit right in any style. `impact` and `hit` dip the music by 3-4 dB for a moment.

## Instruments

`instruments.py`: each is `fn(note, vel=0.8, dur=None, seed=0) -> (n, 2)` float array, cached.

`felt_piano`, `celesta`, `music_box`, `glass_ting`, `soft_mallet`, `bell`, `pluck`, `warm_pad`
(+ `pad_chord(notes, ...)`), `sub_bass`, `sub_kick`, `brush` (`snare=True`), `shaker`, `tick` (`tock=True`),
`clockwork`.

`fx.py`: `whoosh`, `swish` (`material='paper'|'cloth'`), `impact` (`hard=`), `clink`, `click`, `crackle`
(`kind='ice'|'frost'`), `creak`, `riser`, `reverse_swell`, `room_tone`; each `fn(dur, vel, note, seed, ...)`.

### Add an instrument

1. Write it in `instruments.py` with the `@_cached` decorator and the standard signature. Build it from
   `modal(...)` (struck things), additive partials (strings, keys), or filtered noise (`band_noise`,
   `sweep_bp`). Start with `np.minimum(1, t / attack)`, end with the `_end(...)` fade, normalise with
   `nrm`, scale by `(0.4 + 0.6 * vel)`.
2. Add it to `INSTRUMENTS`. To use it as an event kind, add a line to `PITCHED` (with its automatic-note
   register and level) or `DRUMS` in `score.py`. To use it in the music, call it from a style in `music.py`
   (`self.hit(bus, sig, t, gain, pan)` lands the attack on `t`; `self.hold(...)` starts a held sound at `t`).
3. Render the demo and look at `check.py`'s table and the spectrogram: in key, no clicks, no mud.

An effect works the same way in `fx.py`; register it in `FX` with its anchor.

## Mastering and the check

`master.py`: high-pass 22 Hz, an automatic low-mid trim (when 200-500 Hz holds more than -9 dB of the
mix: a zero-phase bell around 320 Hz, at most 5 dB, logged with what to change if it is not enough),
a slow glue compressor (ratio 1.5, at most 3 dB, only on the loudest
passages), gain to -14 LUFS integrated (ITU-R BS.1770-4: K-weighting, 400 ms blocks, -70 LUFS absolute
and -10 LU relative gates), then a true-peak control: 4x oversampled detector, 3 ms look-ahead, 80 ms
release, a gain that never exceeds what a sample needs. Ceiling -2 dBTP so the AAC encode stays under -1.

`check.py` tests (FAIL = exit 1):
format and length; -14 LUFS +-1; true peak <= -1 dBTP; the first second within 3 LU of the film (WARN at
3-6, FAIL beyond); no silence under -45 LUFS for 1 s or more before the ending; no clicks (spikes above
10 kHz or sample jumps away from any note or event); every hit's anchor within 1 ms of its event, with a
table of how far each stands out of the mix (WARN if fewer than 80 % jump by 1 dB); spectral balance
(lows -14..-1.5 dB of total, 200-500 Hz <= -8, 5-9 kHz <= -16, air >= -36); mono sum; a film decays to
<= -50 dBFS in its last 50 ms; a loop's seam has no step or curvature spike and no level jump.
When spectral balance fails, the check prints the concrete fix (key up for mud, fewer bright cues for
harshness, and so on). `glint.py sound` runs the check right after scoring.
