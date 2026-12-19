# Camera: shoot it like a director of photography

A locked-off camera reads as a slideshow. A camera that is too close and moves without reason
reads as amateur. The fix for both is a shot list written like a real DP would write it:
lens, height, distance, move, focus, and why.

The engine camera rig takes a focal length in mm, a focus distance and an aperture. Think in
those terms, not in field-of-view degrees.

## Lenses

Assume a full-frame equivalent (36 mm sensor width for 16:9; for 4:5 and 9:16 the rig maps
the same mm to the same vertical feel as a phone photo).

| Lens | Use |
|---|---|
| 24-28 mm | one wide reveal, the scale moment, big spaces. Use sparingly: it distorts close objects |
| 35 mm | establishing the hero with its surroundings, pull-backs, the full WOW |
| 50 mm | the workhorse: item rests, comfortable mediums |
| 85 mm | close beauty shots, the WOW close, emotional beats, background as bokeh |
| 100-135 mm | macro of a material detail, natural scenes shot like a macro photo |

A film usually lives on 35/50/85. Change lens between shots, not with a zoom inside a shot.

### Framing defaults for a hero object

- The hero fills 45-70 % of the frame height at rest. Under 45 % it reads as a thumbnail;
  over 70 % the silhouette is cropped and the object stops being recognisable.
- 50-85 mm with an f-stop for every product or tabletop shot: `F.camera({ target, az, el,
  dist, mm: 70, fstop: 5.6, focus })`. Depth of field is ON for tabletop; pick the f-stop from
  the table below so the hero stays sharp and only the background melts.
- Camera height 8-18 degrees above the hero; dead level looks like a CAD view, top-down like a
  map.
- Focus on the nearest important edge of the hero (the front lip of a glass, the front row of
  keys), not on its centre.
- Run the expensive-frame checklist in look.md on the look still.

## Depth of field

- Shallow depth separates the hero from the BACKGROUND only.
- Never blur parts of the hero or the content around it to "isolate" one item. A page, a board
  or a list where only one word is sharp looks broken; viewers ask if it is a bug. Quiet the
  other elements with tone and contrast, not blur.
- Plan 3-4 rack focus pulls per film, motivated by attention (focus moves to where the new
  thing happens). A pull lasts 0.4-0.8 s, eased.
- Out-of-focus objects in FRONT of the hero (foreground bokeh) are allowed only at the frame
  edge and small. A huge blurred prop in front of the hero is a failure.

### Pick the f-stop from the distance

Depth of field shrinks with the square of the focus distance and of the focal length, so "f/4
for products" is wrong at tabletop scale. The depth that stays phone-sharp (blur under 4 px on
a 1440 px wide frame) is about `+- 0.03 x fstop x focus^2 x (50 / mm)^2` metres.

f-stop that keeps the hero sharp at 50 mm (85 mm: multiply by 3; 35 mm: halve it):

| focus distance | hero depth +- 2 cm (a card facing the camera) | +- 5 cm (a tilted card, a small object) | +- 15 cm (a product, a group) |
|---|---|---|---|
| 0.3 m | f/8 | f/16-22 (or tilt the card less, or step back) | not possible: step back |
| 0.6 m | f/2.8 | f/5.6 | f/16 |
| 1.0 m | any | f/2.8 | f/5.6 |
| 2.0 m | any | any | f/2.8 |

"Hero depth" is how far the nearest and farthest parts of the subject are from the focus plane,
measured along the view: a 16 cm card tilted 58 degrees away spans about +- 7 cm. The
background still blurs well at small apertures because it is far: at 0.6 m, 50 mm, f/8, a wall
2 m behind is blurred by about 20 px. Judge sharpness on a still at `--n 16`, not in a preview
(previews at `--sub 1` have no DOF).

## Cuts, not zooms

- Energy comes from cuts on action and from the action itself, not from the camera rushing.
- No fast zooms, no whip pans, no push-in-and-back within 1 s.
- A motivated push-in (slow, 2-4 s) on an emotional beat or before a reveal is good.
- Cut on action: cut while something moves, and continue the same motion direction in the
  next shot. A match cut on shape or colour is even better.
- Keep screen direction: if the object moves left to right, keep it so across the cut
  (do not cross the line of action).
- Many Glint films are one take with no cuts at all (a camera that glides from item to item).
  That is often the strongest choice for a single hero object.

## Never too close

- Comfortable mediums with air around the hero. If something must read bigger, scale the
  readable prop up in the world rather than pushing the camera in.
- In item rests the item fills 55-70 % of the frame height (or 62-70 % of the width for cards
  and screens), at a slight angle of 6-10 degrees, never perfectly frontal and flat.
- Leave room for the caption in its reserved zone; the item never sits under the caption.

## Locked frame for catastrophe and comedy

When something goes wrong, collapses, overloads or surprises, LOCK the frame. Let the action
happen inside a still frame, optionally with growing shake. A moving camera during a
catastrophe hides the gag.

## The alive camera

- Opening move: the film eases in with a move (push-in, crane down, a reveal past a
  foreground edge). Never a cold static first frame.
- Between rests the camera glides, arcs and rises with the structure; it never jumps.
- Vary framings across the film: close, medium, a wide reveal, a low angle looking up,
  one top-down, one shot that frames a shadow or reflection.
- Rest framings vary in small steps: angle within about 8 degrees, height, side. Several
  consecutive rests from the same frontal angle read as a template.
- At least one bold move at the climax (a wide arc around the WOW, a crane up to reveal).
- A beautiful angle must last a whole beat. A 0.5 s glimpse of the best angle is wasted and
  feels like a mistake.
- Anything that grows or pays off (a stack, a riser, a second row) must stay visible. Check
  sightlines; never hide the payoff behind the hero or a prop.

## Transitions between items

- Consecutive items should sit near each other in the world so the camera move between them
  is short. If the structure forces them apart (for balance, for a grid), plan a slower
  pull-back pan, not a fast smeared one.
- The next item is already lit and partly in frame as the camera leaves the current one.
- The camera aims at the arriving item during its arrival so the arrival is seen.
- A pan that shows only wall, wire or blur for more than a few frames is a dead frame.

## Phone framing

### 4:5 (1440 x 1800), the default feed format
- Safe margins 64 px on every side for all text and key content.
- Reserve a header zone at the top (about the top 8 %) and a caption zone at the bottom
  (about 14-18 %). 3D content never passes behind text there, or the text must have a local
  shade that stays readable over every frame.
- Players overlay a progress bar and buttons on the bottom few percent: no key content in
  the bottom 5 %.
- The hero's centre sits a little above the frame centre (the caption sits under it).

### 9:16 (1080 x 1920)
- Platform UI covers the right edge (buttons) and the bottom 20 % (text). Keep key content
  in the middle 70 % of the height and away from the right 12 %.

### 16:9 (1920 x 1080) and 1:1 (1440 x 1440)
- 16:9 is watched small on a phone: favour closer framings than you would on a TV and bigger
  type (scale all text sizes by frame width, see items.md).

## Motion through cuts and moves

- Ease everything: slow in, slow out (smootherstep or similar). Linear camera moves look robotic.
- Hand over between moves with matched velocity (a smooth chain of segments, not stop-start).
- Camera speed stays below the point where the frame smears into abstract colour.
  Fast transitions read better as a cut on action than as a 0.3 s smeared pan.
- Camera shutter about 0.4x the object shutter (see look.md).
- Add a faint "breath" (a few mm of drift, a fraction of a degree) on long holds so the frame
  is alive, but not on the END hold where text must be crisp.

## Camera in code

- The camera is a pure function of time like everything else: a chain of keys
  (position, target, lens mm, focus distance, aperture) with eased segments between them.
- Compute each rest key from the item's REAL position at that moment (including any dip,
  tilt or bounce of the structure), not from a fixed slot, or the item drifts out of frame.
- Match velocities at segment joins (smootherstep handovers or a spline through the keys).
  A visible stop-start at a join is a frame-step outlier in the gate.
- Focus follows the subject: focus distance = distance from camera to the active subject,
  eased during rack pulls. Never leave the focus fixed while the subject moves.
- Check the camera never enters an object: register it with the clearance check like any
  other moving part.
- Keep framings in a table in code (one row per rest) so a fix round can change one row
  without touching the others.

### A camera that loops

A loop needs the camera at the end in the same place AND moving the same way as at frame 0,
or the seam steps. Build it from periodic pieces only:

```js
// a slow swing, a little rise and a breathing distance, all periodic in the film length
F.camera(F.orbitLoop({ target: [0, .08, 0], az: -20, el: 14, dist: .6, mm: 60, fstop: 5.6,
  turns: 0, sweep: 18, bob: 3, breathe: .02, cycles: 1 }));
// keys you place by hand: the path runs from the last key back into the first, same speed at the seam
F.camera(F.loopPath([{ t: 0, az: -10, el: 12, dist: .7 }, { t: 3, az: 20, el: 18, dist: .55 },
  { t: 6, az: 5, el: 10, dist: .62 }]));
```

- `F.orbitLoop({ target, az, el, dist, mm, fstop, turns, sweep, bob, breathe, cycles, phase })`:
  `turns` whole orbits per loop (0 = no orbit), `sweep` degrees of swing either side, `bob`
  degrees of rise and fall, `breathe` a fraction of the distance; every term repeats a whole
  number of `cycles` per loop.
- `F.loopPath(keys)`: a cyclic spline through your keys; the end joins the start with the same
  speed. A key at t = L sets what a value gains per loop (`az: 360` = one orbit), every other
  value comes back to where it started.
- `handheld(cam, t, amount, seed, F.LEN)` (import it from the engine): with the loop length as
  the period the drift repeats too. Without the period, handheld noise never loops.
- Check with `glint.py seam` (the last 8 frames against the first 8).

## Shot list template (put it in the brief)

```
#   t (s)       subject                lens   height / angle        move                   focus
1   0.0-2.2     first card falling     50     eye level, 8 deg L    slow push in           card, rack to beam at 1.4
2   2.2-4.0     item 1 rest            50     slightly low          drift right 3 cm       card
...
W   27.4-29.9   WOW close              85     low, looking up       arc 20 deg             nearest tier
W2  29.9-31.1   WOW full               35     eye level             crane back             whole object
E   31.1-33.0   move to END            50->35 eye level             one eased arc          list
H   33.0-36.2   END hold               35     front                 locked                 list
```

Also write a per-item framing table in the first build stage (not in a later fix round):
one row per item with angle, height and arrival kind, so the rests do not come out samey.

## Check before you move on

- [ ] Shot list with lens mm, height, move and focus for every shot.
- [ ] Lenses mostly 35/50/85; one wide reveal at most; no zooms inside shots.
- [ ] DOF blurs only the background; 3-4 motivated rack focus pulls.
- [ ] No whip pans, no fast push-in-and-back, no glimpses of the best angle.
- [ ] Opening move eases in; one bold move at the climax.
- [ ] Rest framings vary; item fills 55-70 % of height at a slight angle.
- [ ] Catastrophe or comedy beats play in a locked frame.
- [ ] Safe areas respected for the chosen format; text zones never crossed by 3D.
- [ ] No dead frames during transitions.
