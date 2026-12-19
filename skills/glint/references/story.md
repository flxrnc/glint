# Story: structure, timing and the ending

A film is judged in three places: the first second (do they stay), the WOW (do they rewatch)
and the last three seconds (do they bookmark). Plan those three first, then fill the middle.

Glint films are short: 4-45 s, 60 fps. Pick one of four kinds (`glint.py new --kind ...`
writes the matching film.json and a beat table stub into brief.md).

| Kind | Use it for | Length | Ends on |
|---|---|---|---|
| LIST | N tools, features, products, recipes | 20-40 s | an in-world list, held, then loop or rest |
| HERO / LAUNCH | one product, one idea, a promo | 12-20 s spot, 20-45 s film | an in-world title or logo, held, a real ending |
| LOOP | ambient pieces, short social loops | 6-20 s | its own frame 0, seamless |
| IDENT | a brand sting, a logo, a channel mark | 4-8 s | the mark held (a real ending, or a loop) |

## Timing rules for every kind

- Every shot holds at least 2 s and shows a recognisable subject. No glimpse inserts, no 1 s
  punch-ins, no unclear macro of "something". Flag any shot under 1.5 s in review.
- Transitions are motivated and continuous: a camera move that carries through, a match cut,
  a cut on action, following an object. No whip pans, no fast zoom in and back out.
- Every frame has a lit subject at least 25 % of the frame width. The outgoing subject stays lit
  while the incoming one blooms. No empty handovers, no bare-wall pans.
- Put the big events on the music grid. Choose the tempo so the item period is a whole number
  of beats, and write `music.bpm` and `music.sections` in `film.json` from the picture timeline.
- The story must read with the sound off (mute test) and in any paused frame (pause test).

## LIST film

### Budget

| Items | Seconds per item | Film length |
|---|---|---|
| 5-7 | 2.0-2.6 | 20-26 s |
| 8-10 | 2.0-2.5 | 25-32 s |
| 12-15 | 1.6-2.0 | 30-36 s |
| 16-20 | 1.5-1.8 | 34-40 s |

Budget the length on day one. Films with 16 items that were planned at 30 s ended at 42-52 s.
Item count is not a quality problem; unclear, rushed items are.
`glint.py new film --kind list --items 12` writes a beat table with exactly 12 item rows and
picks the length from about 2.2 s per item (pass `--seconds` to choose; it warns when an item
gets under 1.6 s). The END list must fit the same count: see the size guide in items.md (names
cap >= 3 % of the frame height, columns per format, long names wrap to two rows).

### Anatomy

```
0.0       hook: first item (or the title face) already arriving, lands by 0.25-0.5 s
0.5-1.0   the title/label reads, the first item turns into item 1
          item 1 .. item N   (arrive -> land on the beat -> demo pays off -> hold)
          every 5 items: a bigger moment (pull back, new tier born, arrangement lifts)
-6.5 s    WOW, about 2.5-3 s, the most beautiful shot of the film
-4 s      one continuous camera move, about 2 s, into the in-world END object
-3.2 s    END hold, at least 3 s, fully readable
          (loop: one real move back into frame 0)
```

Under 23 s (a short list) the WOW folds into the hold as in the short launch spot below:
items until L - 3.9, one move, the list lays in at L - 3.2, the WOW peaks at 82-88 %.

### One item beat

- Arrival 0.3-0.4 s (drop, swing, twist, fold, slide). Vary the arrival mechanism across items:
  at least 4 kinds in a film, never the same twice in a row.
- Landing on a beat with a sound hit.
- Demo clock starts. The demo pays off by 0.5 s and reaches a readable final state by 0.8-1.0 s.
- At least 1.0 s nearly still, with the name and one line readable.
- The name, a one-line function ("write HTML, get a video"), and a clear before -> after.
  Test: would a stranger understand what this item does in 2 s?
- Big items (every 5th, or the most important ones) get 1.5x time and a richer payoff.

### Big moments every 5 items

Without them a list film reads as a slideshow. At items 5, 10, 15:
- The camera pulls back so the whole growing object reads.
- The structure changes: a new tier, a new layer, a new row is born.
- The music lifts (new layer, harmony steps up).
- The extra time is one or two beats, not a pause.

### LIST WOW

- All the items together, alive, as one object: the scale reveal.
- It must visibly move. A held pose of 1.7 s reads as frozen. Counter-rotating rings, tiers at
  their own speeds, a breathing scale, a light sweep.
- A pile is not a WOW. A symmetric figure that keeps turning is.
- A clear hero in the centre, 6-8 big readable elements, breathing room. The nearest 3 are big.
- It fills the frame. No empty wall, no tiny shape in the middle of a dark frame.

## HERO / LAUNCH film

A whole film with a logical ending. Not a loop, not a cut piece of the ending used as an
opener.

### Arc

1. HOOK (0-2 s): the most intriguing moment of the process, already in motion. A question:
   "what is this becoming?" Strong, loud, close-ish (50-85 mm), a material doing something
   beautiful. It must not be a shot from the ending.
2. BUILD (about 40 %): reveal the object part by part. Each step a new material event.
   Every 4-6 s the camera finds a new angle on the same object.
3. TURN (one beat): something unexpected the object can do. The emotional beat lives here:
   a moment that slows down and breathes, one quiet sound.
4. WOW (2.5-4 s): the complete object at its most beautiful, alive, close then full.
5. RESOLVE: one continuous camera move into the in-world title (the name lettered into the
   object, cast in its material, or revealed by its light). Hold at least 3 s.
6. END: the sound resolves on a final chord and decays. The picture stays still or breathes.
   It does not cut to black early and it does not loop.

Optional bookend: start and end on the same close detail, changed by the story (the same
corner of the object, now finished). It gives a sense of a whole without being a loop.

### The short launch spot (12-20 s)

Most launch requests are a spot, not a film. Keep the arc, drop the repeats:

In a spot the title hold is 15-30 % of the film, so a separate WOW before the move would land
at 35-60 %. Fold them: the WOW happens INSIDE the hold, in the same frame as the title.

```
0.0        HOOK, already in motion, first hit by 0.3 s           (1.2-2 s)
~2.0       BUILD: 2-4 features, one material event each,       (about 2-4 s each,
           a new angle or a cut on action between them           cuts on action)
L - 4.7    TURN (16 s and longer): one quiet beat               (0.8 s)
L - 3.9    the complete object comes together; ONE continuous move to the final framing
L - 3.2    the title lays in, in the world; hold >= 3 s from here
0.82-0.88 L  WOW peak inside the hold: light sweeps the complete object, it moves once,
           the title stays readable; final chord, decays to the end
```

At 10 s: 2 features (about 2 s each), move at 6.1, title at 6.8, WOW peak at 8.2. At 16 s:
3 features, a TURN at 11.3, move 12.1, title 12.8, peak 13.2. Under 8 s (a teaser): 1 feature.
Never cut the hold or the hook to fit; cut a feature. From 23 s the WOW gets its own 2.5 s
before the move (L - 6.5), as in the film arc above. `new --kind launch --seconds N` writes
this table into brief.md and the film.json music sections (`wow` at the move, `end` at the
peak, where the final chord lands).

### No name to show

The end wants a title, but some requests give no product or studio name. Never invent a brand
(a made-up name reads as fake and the client must remove it). In order of preference:
1. Ask for the name if you can, or leave a clearly marked slot (`TITLE = 'NAME'`) and say so.
2. Use the product noun the request gives ("Perfume", "Mechanical keyboard", "Hand-thrown
   cups"), lettered in the world like a name.
3. No text at all: the END is the object itself at its most beautiful, held >= 3 s. A loop
   without a name drops the "name on a fixed part" rule; its fixed point is then the object's
   most recognisable detail, kept in frame.

### Showing an internal feature

Launch products often sell something you cannot see from outside (a mechanism, a gasket, a
battery, layers). Show it as a physical event, not a caption:
- Exploded view: the parts hover apart along one axis in a fixed order, the camera arcs once,
  they close again with a click on the beat. Spacing by construction (slots), so nothing clips.
- Cutaway: a clean section plane (`material.clippingPlanes = [plane]` and
  `F.renderer.localClippingEnabled = true`) slides through the object; the open side shows the
  inside (`side: THREE.DoubleSide` on the cut parts, in a flat contrasting colour).
- Slow reveal: a cover lifts, slides or turns transparent (frosted -> clear) over 1-1.5 s
  while the camera pushes in slowly.
- Make the feature move (a spring compresses, a gasket squishes 5-10 % so it reads at phone
  size, a fan turns). A 1.5 mm squish at product scale is invisible; exaggerate.
- One caption at most, and the picture must tell it without the caption (mute and pause test).

### What makes a launch hook strong

- Something physical and surprising in the first 10 frames (glass catching light while it forms,
  a ribbon whipping into frame, ink exploding in water).
- A sound hit in the first 0.3 s. The first second must be loud, not a quiet intro.
- The subject is clear at phone size in frame 0.
- It asks a question the ending answers.

## LOOP film

### Anatomy (a loop or a looping ident)

Every frame is both a start and an end, so rules 3 and 10 of SKILL.md change shape:

```
0.0 = L    the seam: mid-motion, same positions AND velocities (frame 0 must work as a still)
0.0-0.5    first payoff + hit by 0.5 s, as in every film (the hook rule still holds)
~25 %      the mechanism plays: each part turns a whole number of cycles per loop
~55 %      WOW = the slowest, most beautiful moment (alignment, light sweep, a breath)
~80 %      the real move back into frame 0 (never a fade, never a cross-dissolve)
always     the name or mark readable on a fixed part, so any paused frame works as an END
           (no name given: no text, see "No name to show"; never invent one)
```

- No separate END move: the camera is one continuous orbit or glide that closes on itself.
- If the loop carries a list, the list part still holds at least 3 s readable before the
  return move.
- Music: whole bars fill the loop exactly (`new --kind loop` sets the bpm); the last bar leads
  back into bar 1.

### Seam rules

- The last frame flows into frame 0 with the same positions AND the same velocities. A loop
  that matches position but stops moving reads as a hitch.
- The return to frame 0 is a real move in the world (the card lifts off and falls back in,
  the net folds back into the cube). Never a fade or a cross-dissolve.
- Motion blur wraps across the seam: subframes of frame 0 sample the end of the timeline.
- At t = 0 every texture and atlas must already be filled. Render a few warm-up frames before
  the first frame of each chunk.
- Compare the last 8 frames and the first 8 frames side by side at final settings: same
  objects, mean brightness within 0.5 (0-255 scale), no jump. A frame-step tool alone misses
  objects that are missing at t = 0. `glint.py seam` makes that sheet (top row: last 8, bottom
  row: first 8), prints both brightness means and the step at the seam.
- Sound uses a circular buffer so the tail of the mix overlaps the head. Set `loop: true` in
  `film.json` so the score and the gate treat the seam.
- The END hold still applies before the loop move: at least 3 s of readable list.

## IDENT (brand sting, 4-8 s)

One mark, one material event, one hold. No list, no features.

```
t (s)        beat                                              camera              sound
0.00         hook: the mark already forming, mid-action          85 mm, close        hit <= 0.3 s
0.8-L-3.5    the material event that builds the mark             one eased move      catch on the beat
              (cast, engraved, folded, poured, lit)
L - 3.5      the mark lands, in the world                        move settles        final chord
L - 3.2      hold >= 3 s, the picture breathes                   locked              decay to silence
```

- The mark is part of an object (cast in its metal, engraved, lit through glass), never a flat
  logo laid over the picture.
- At 4-5 s the hold is most of the film: make the build fast and the hold beautiful (a slow
  light sweep across the mark).
- `new --kind ident --loop` makes it seamless; then follow the LOOP anatomy above, with the mark
  readable on every frame.

## Where the WOW goes

- LIST and LAUNCH: at 80-88 % of the film. Close first (about 2.5 s, 50-85 mm, shallow DOF,
  2-3 objects big in frame, light sweeping over them, each one moves once), then the full
  object for at least 1.2 s, fully readable.
- Under 23 s (spots, short lists) the hold is too long a share for that: the WOW peaks inside
  the hold, in the same frame as the title or list (see "The short launch spot").
- Drop the drums or thin the music for half a beat to a beat right before it (a breath).
- It is the most beautiful shot. If another shot in the film is prettier, swap them.

## The continuous ending

The ending decides the rewatch and the bookmark. A far WOW followed by a hard cut to a flat
list page feels like the film just stopped.

- WOW close, about 2.5 s, lingering.
- ONE continuous, eased camera move, about 2 s, with no cut, no fade and no whip, to the END
  object, which may not have been in frame before.
- The list or title lays in as the camera lands (a wipe across rows, cards turning, a page
  settling).
- END hold at least 3 s (3.2 s is a safe minimum on a phone).
- The END is part of the world: the object's last page, its unfolded net, its cards turned
  to the camera. Never a new floating board, a strip or a sheet that arrives from nowhere.
- Leave room in the timeline for the ending to grow. Do not lock the tail so tightly that a
  fix cannot add half a second.

## Emotional beat

Every film has one moment that is not about information:
- a hesitation before a piece falls into place,
- a slow beat where the light passes across the finished object,
- the last card arriving alone in silence before the music comes back,
- a small imperfection that is fixed with care.
Write it into the beat table with its time. Review the draft for it like a viewer.

## Beat table template (put this in the brief)

```
t (s)   frames     beat                    camera                 sound
0.00    0-30       hook: <action>           50 mm, low, drifting    hit at 0.25
0.50    30-130     item 1 <name>            ...                     catch on beat 3
...
27.4    1644-1800  WOW close then full      85 mm -> 35 mm          drums drop, swell
30.0    1800-1920  move to END              one eased arc           riser resolves
32.0    1920-2100  END hold                 locked, breathes        resolved chord
```

## Check before you move on

- [ ] Film kind chosen (LIST, LAUNCH spot or film, LOOP, IDENT); length budgeted from the item count.
- [ ] Frame 0 is mid-action; the first hit lands by 0.5 s; it is not a shot from the ending.
- [ ] Every shot >= 2 s with a recognisable subject; no frame without a lit subject.
- [ ] Item beats: name + one line + before -> after; payoff by 0.5 s; >= 1.0 s still.
- [ ] Bigger moments every 5 items (LIST).
- [ ] WOW at 80-88 %, visibly moving, fills the frame, most beautiful shot.
- [ ] One continuous camera move into an in-world END, hold >= 3 s.
- [ ] Loop seam (LOOP or looping LIST): position and velocity match, real move, warm-up frames.
- [ ] One emotional beat written into the beat table.
- [ ] Mute test and pause test planned.
