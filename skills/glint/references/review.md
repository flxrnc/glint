# Review: stills round, one fix round, final

Review like a viewer on a phone, not like a test suite. The gates (`glint.py check`) catch
broken files; they do not catch an ugly film. Films that passed every numeric gate were still
called weak because nobody watched them at real speed as a viewer.

At the same time, do not polish forever. Small flaws that do not read at speed are fine.
The loop is: **stills round -> one fix round -> final.** Plan for that, not for five rounds.

## The loop

### 0. Look still (before the timeline)
One still of the hero at rest: `glint.py still T --n 16 --res 1x`. Judge material, light,
colour at phone width. Fix the look now; later it is expensive.

### 1. Stills round (after the pilot or first build)
- `glint.py stills T1,T2,...` for: frame 0, the hook payoff, 3-4 item rests, a transition
  mid-move, a big moment, the WOW close, the WOW full, the END hold, the last frame.
  Judge layout on `out/stills/sheet.jpg`; judge the look (texture, DOF, glints) on the
  full-res `out/stills/still_<t>.png` written by the same call (no second boot).
- `glint.py preview --res half` for a fast mp4 plus a contact sheet (1 still per second).
- Watch the preview at real speed, at phone size, twice: once for the story, once muted.
- Write a fix list (see "Writing the fix list").

### 2. One fix round
- Apply the fix list. Timing changes only if the list says so; otherwise TIMING IS LOCKED,
  so the sound can be made in parallel.
- Then a draft preview, watched again at phone size. Only what still reads wrong goes into
  a small second list, fixed before the final.

### 3. Final
- `glint.py final` (resumable chunks), `glint.py encode`, then sound in parallel
  (`events` -> `sound`), `glint.py mux`, `glint.py check out/film.mp4`.
- Watch the muxed file once, start to end, at phone size, with sound.

## Contact sheets

Images are expensive for agents; look at sheets, not at every frame.
- Story sheet: 1 still per second, 4 columns, at most 1600 px wide (`preview` writes it).
- Motion sheet: 2 stills per second, to judge pacing and dead frames
  (`glint.py sheet --fps 2`, or `--from 8 --to 16` for a part).
- WOW sheet: 10 stills per second over the WOW and the move to the END
  (`glint.py sheet --from 23 --to 27 --fps 10`).
- Seam sheet (loops): last 8 frames and first 8 frames side by side, at final settings
  (`glint.py seam`; it reads the final when it is newer than film.html, else renders at the
  film.json settings).
- `sheet` reads frames from the newest video in `out/` when it is newer than film.html (fast),
  else renders them (`--render` forces it). Anything else: `glint.py ffmpeg <args>` runs the
  bundled ffmpeg, which is usually not on PATH.
- Item sheet: each item's face at p = 0.05, 0.25, 0.5, 0.85 and at rest in the film.

## Tests a viewer would run

- **Phone-width test.** View every still and the preview at about 400 px wide. If a name, a
  demo or the hero does not read there, it does not read.
- **2-second test.** For each item: would a stranger get what this does in 2 s?
- **Mute test.** The story reads without sound.
- **Pause test.** Any paused frame is a decent picture: no smeared mush, no half-drawn text.
- **First-second test.** Watch only the first second. Would you stop scrolling?
- **Ending test.** Watch the last 6 s alone. Does it land, or does it just stop?

## Frame audit

Run on the final (the gate does most of it, read its report):
- Frame count, duration, 60 fps constant frame rate, size, bt709 colour tags.
- No black, blank or flash frames.
- Frame-step outliers (sudden jumps between frames) listed by frame number: look at each one.
  Common causes: a face clock that freezes without easing, a texture that fills one frame
  late, a camera segment handover without matched velocity.
- Loop seam: last -> first step within the range of its neighbours, mean brightness within
  0.5, the same objects present. Compare the 8 + 8 frames visually too.
- `window.CONFLICTS` empty (no clearance violations anywhere in the film).
- Header and caption readable over every frame: light props passing behind light text kill it.
  Check the header crop over the whole film; a local soft shade behind the text fixes it.

## Three-distance detail check

On one close, one mid and one far still: close has edges, seams, fibres; mid has layered parts,
hardware, contact shadows; far has a few clean silhouettes in soft focus. A level with nothing
in it is a level to fix.

## First drafts fail these (check them first)

- Samey framing: the same frontal medium shot item after item.
- One-colour haze: everything brown, cream or grey; no real blacks.
- Process macros that render as dark abstract slabs.
- WOW too dense (a pile), too small and dark, or frozen.
- Empty handovers: frames with only background, wire or blur.
- The label or card becomes the hero instead of the object.
- Demos too small, too thin, too pale, or cut by their frame.
- Coloured light that forms ghost copies of objects on the wall.
- Text visible where it should not be (END lettering visible all film, header under props).
- Hairline wires and thin outlines that shimmer.
- Upside-down digits or text during moves.
- An item face that is blank when it arrives.
- A held picture that jumps when its item leaves.
- The hero blurred on purpose so one item stands out (never do this).
- The first second quiet; the ending cut off.

## Writing the fix list

- Each fix names an exact time or time range, what is wrong, and what "fixed" looks like:
  `12.4-13.0 s: pan between items 7 and 8 shows only wall; place 8 beside 7 or slow the pan
  to 0.8 s so 8 is in frame from 12.5 s.`
- Order by what a viewer notices most: hook, readability of names, the hero's look, the WOW,
  the ending, visible clipping, then the rest.
- Say "keep everything else": an agent with a fix list must not rebuild what works.
- Maximum about 10-12 fixes per round. If there are 30, the idea or the look is wrong; go back.

## What is good enough

Fix what reads on a phone at speed:
- readability of names and lines,
- the hero's look and colour,
- visible clipping or popping,
- a weak hook, a weak WOW, a cut-off ending,
- dead or empty frames,
- sync of the main hits.

Skip what only shows in a freeze frame at 1x full size: a one-frame shading artefact, a
sub-pixel seam, a tiny shadow mismatch, a 5 ms sound offset. Write them down, do not
re-render for them.

## Review note template

After watching a preview, write the note in this shape (it becomes the next task file):

```
DRAFT <n> review, watched at phone size x2 (sound on, muted)
Works, keep: hook, items 1-6 faces, WOW spin, sound sync.
Fix (in order):
1. 0.0-0.4   hook card too dark at frame 0; lift the key 20 %, card edge must glint.
2. 6.2-6.6   pan item 3 -> 4 shows bare wall; hang 4 next to 3.
3. 14.0      item 8 name sits over the card bottom; move the card up 40 px.
4. 27.4-29.9 WOW reads frozen for 1.2 s; counter-rotate the tiers, add a light sweep.
5. 31.0-34.2 END row 3 descenders touch row 4; measure, 12 px gap, shrink cap to 30 px.
Skip: one-frame shadow flicker at 18.3 s (freeze-frame only).
Timing: LOCKED except fix 2 (+0.2 s), so re-run events + sound after it.
```

## Timing of a review round

- Stills round: about 10 minutes of looking, one note.
- Fix round: one agent, timing locked, 30-90 minutes.
- Final: the render time (`glint.py time` x frames) plus encode, sound in parallel.
- If a round takes much longer, the problem is the idea or the look, not the details.

## Patch instead of re-render

When only the end (or one section) changes, do not re-render the whole film:
- render only the changed chunks or the new tail,
- keep the delivered head (decode up to the change, or reuse its chunks),
- encode once, rescore the sound, mux again.
Keep the final chunks until the film is accepted, then delete them.

## Check before you move on

- [ ] Look still approved before the timeline was built.
- [ ] Preview watched at real speed, phone size, with and without sound.
- [ ] Stills sheet covers frame 0, hook, rests, transitions, big moments, WOW, END.
- [ ] Fix list tied to exact seconds, ordered by visibility, "keep everything else".
- [ ] Frame audit read: no flashes, steps explained, seam clean, CONFLICTS empty.
- [ ] The muxed final watched once start to end; `check` passes.

## Beauty pass (after the fix round, before the final)

One look at the hero rest frames and the WOW frame at 1x full size, only for beauty, not for
bugs. Run the expensive-frame checklist in look.md on each, then ask:
- Does glass have thick bright edges and a liquid coloured by depth, not a flat panel?
- Does every metal edge catch a long highlight (raise `metalCards` if it reads grey)?
- Does glaze pool and break, does plastic have grain, does lacquer show a shaped highlight?
- Is there one moment of focused light (a caustic, a sun patch, a rim) that makes the frame
  worth pausing on?
- Is the hero 45-70 % of the height, at 50-85 mm, with the background soft?
Fix only what reads at phone size. Material and light changes keep the timing, so this pass
never moves the sound.
