# Items: demos, faces, text sizes and the END list

In a LIST film each item (a tool, a feature, a product) gets one small demo: a picture that
plays on the hero's card, page, tile or screen. The demos are where viewers decide whether
the list is worth saving. Each one must be a small WOW of its own.

## One demo per item, never reused

- Each item gets its own demo idea that fits this film's material and world.
- No motif repeats inside a film (two cards with a rocket, two with a cube).
- In a series, keep a used-demo list per item and give the item a NEW demo in every film.
  The same tool always shown with the same picture makes a series feel templated.
- Neighbours differ in colour AND in kind of motion (a growth, then a rotation, then a wipe,
  then a flight).

## What a good demo looks like

- ONE bold hero per demo, about 60-65 % of the card or screen.
- A familiar thing that says the function: a video player for a video tool, a browser window
  for a web tool, a chart for an analytics tool, a printed page for a document tool.
- A visible BEFORE that becomes the AFTER: a typed command, a grey sketch, a dull flat state
  turns into the finished, coloured, living result. The link from the command to the result
  must be obvious.
- Rich, full colour. On a light set: deep blue, coral, emerald, saffron, teal. Pastel and
  beige melt into the background; mid grey looks dead.
- A real detailed object with good materials (glass, paper, ceramic, cloth, rubber), never
  clip-art and never bare primitives. Flat parts are art-directed graphic design: real type,
  spacing and grid.
- Ready-made materials for demo objects: `M.vessel` for any bottle, jar or glass with a
  liquid (pour by animating `setLevel`), `M.glaze` for cups and bowls (`dip` for a raw foot),
  `M.plastic({ finish: 'pbt' | 'soft' | 'satin' | 'gloss' })` for keys, toys and cases,
  `M.lacquer({ clearcoat })` for deep gloss, `ENV.caustic` for light thrown through glass or
  water. Details and knobs in look.md.
- Solid shapes. Thin outlines and hairlines vanish at phone size.
- Clean, opaque, undistorted, fully inside its card or screen with a margin. A demo that
  sticks out of its frame, or is skewed or clipped, looks broken.
- Shapes made of particles must read as one continuous silhouette.
- When the demo parodies a real interface, rebuild it faithfully in canvas (no real logos).

## The face contract

Write each item as its own module so agents can build items in parallel. Recommended shape:

```js
FACE[n] = {
  first: 0.05,          // smallest demo time ever drawn (the state seen while arriving)
  still: 0.9,           // demo time when the final, readable state is reached
  marks: { ting: 0.12, whoosh: 0.40 },   // sound cues in seconds of demo time
  build(K)  { /* optional 3D relief: returns a group, built once */ },
  pose(g, p) { /* poses the relief for demo time p */ },
  draw(ctx, w, h, p) { /* paints the 2D face for demo time p */ },
};
```

Rules of the contract:
- `p` = seconds since the item became active (its demo clock).
- Pure function of p. No state between calls, no `Math.random` (use the seeded rng),
  no `Date`. Any frame must render the same in any order, in any chunk, on any machine.
- Pays off by p = 0.5. Reaches a readable final state by `still` (0.8-1.0).
- Every p >= `still` draws a good final frame. When the item leaves, its clock freezes at
  about `still + 0.6`; ease the clock into that hold over 0.25 s, or the picture jumps.
- `first` must already be a meaningful picture (the before state), never a blank field.
  The item is seen while it arrives.
- `marks` feed `window.EVENTS` so every visible action gets its sound from the same timeline.
- Far, edge-on or upside-down copies of a face show a flat print of the finished demo,
  not the live 3D relief.
- Never show digits or text upside down at any moment of a move (a "06" reads as "90").

### Optional relief

A demo can lift a small 3D object out of the card while the card is active at rest:
- It rises over about 0.14 s after the demo starts and sinks back before the card leaves.
- It stays inside the card outline and below a maximum height; anything below the glass is
  clipped.
- While the relief is up, leave its spot on the 2D canvas empty (draw only a glow or a
  shadow), and draw the 2D version once the relief has gone.
- At most one relief per card, and only where it helps. Keep it light (well under 60k
  triangles).

## Text sizes on a phone

Sizes are for a 4:5 frame 1440 px wide. For other formats scale by frame width
(1920 px wide: multiply by 1.33; 1080 px wide: by 0.75).

| Text | Minimum |
|---|---|
| Header label (brand / film label) | cap height >= 34 px |
| Item name in the caption | cap height >= 60 px |
| Item one-line function | cap height >= 24 px |
| Index ("07 / 15") | cap height >= 22 px |
| Text drawn inside a demo (in the film) | cap height >= 18 px on screen |
| END list item names | cap height >= 28-32 px |
| END list lines | cap height >= 20-22 px |
| Lines and strokes in demos | >= 2 px on screen (about 4 px on a 900 px wide card canvas) |

For a card canvas that shows at about 64 % of the frame width (1 canvas px ~ 0.5 screen px):
no text under 36 px canvas (cap >= 26), headlines >= 64 px canvas, lines >= 4 px.

- The item name is set by the film in the caption, not written big inside the demo.
- Keep the top strip of a card calm if the film draws a command pill there.
- No spelling mistakes, no logos of other companies, no real people.
- Each name stays readable for at least 1.0 s.

## The caption

- Index, NAME, one line, in a reserved caption zone under the active item, the same spot
  every beat. Not floating in camera space, not on a plaque in the world.
- Or, in a crafted medium (a notebook, a page), lettered INTO the medium in the same hand.
- One clean typeface family. Sentence case. No uppercase mono decoration, no eyebrow labels,
  no em dashes.
- The caption changes between items by fading out (0.12-0.15 s), then the next one fading in
  (0.15-0.2 s), never two names through each other (a centred cross-fade reads as a smudge).
  It never jumps.

## The END list

The END is the object's own last state turned into a list: the cards facing the camera, the
book's last page, the unfolded net. It must look as crafted as the rest of the film.

- Every item: index, NAME, one line (a small picture strip on top if there is room).
  If a card cannot hold the minimum sizes, drop the picture, never the size.
- All items at the same scale, front-facing, fully visible, nothing overlapping.
- Fill the frame: margins of 64 px, no empty dark band around a small list.
- Rows never touch:
  - Measure every row with canvas `measureText` (`actualBoundingBoxAscent` and
    `actualBoundingBoxDescent`) including descenders (g, j, p, q, y).
  - Keep at least 10 px between the lowest descender of one row and the highest ascender of
    the next.
  - Equal pitch between rows.
  - Dividers and rules sit in their own gap and never cross a glyph.
  - If space is short, shrink the cap (60 px is still fine for a short list), never the gap.
- Long names: use the width or condense slightly; never truncate a name.
- Size guide (a name's cap height is about 0.7 of the font size). Names: cap >= 3 % of the
  frame height; lines: cap >= 2 %. Pick the columns from the format, then wrap:

  | format (px)        | name cap / font  | line cap / font | columns (names <= 11 characters) |
  |--------------------|------------------|-----------------|----------------------------------|
  | 16:9 (1920 x 1080) | >= 32 / ~46 px   | >= 22 / ~31 px  | 4-5 (up to ~15 items in 3 rows)  |
  | 4:5 (1440 x 1800)  | >= 54 / ~77 px   | >= 36 / ~51 px  | 2 (3 for names <= 7 characters)  |
  | 9:16 (1080 x 1920) | >= 58 / ~82 px   | >= 38 / ~54 px  | 1-2                              |

  A column is as wide as its longest name at that size plus a 48 px gutter. A long name
  wraps to two rows inside its cell (break at a space or a hyphen, the second row the same
  size); give that cell's row the extra height and keep the pitch equal across the row. Too
  many items for the rows: fewer items in the film, or a second list face, never smaller type.
- One calm pointer line at most ("All 15 links are in the post"). No slogan.
- Header (if the film has one) stays crisp over the list.
- Hold at least 3 s fully readable. Check a freeze frame of the hold at phone width.

## items.json

Keep the content in one file the film reads:

```json
[
  {"n": 1, "name": "Remotion", "line": "write React, get a video",
   "demo": "a red train crosses a stone viaduct at golden hour; the player bar scrubs",
   "colour": "#C8452F", "arrival": "swing"}
]
```

Write the demo idea in one or two concrete sentences: the object, its before, its after,
its colour. "A nice animation" is not a demo idea.

## Check before you move on

- [ ] Every item has a new, concrete demo: one bold familiar hero, before -> after.
- [ ] Neighbours differ in colour and kind of motion; no motif repeats.
- [ ] Every face is a pure function of p, pays off by 0.5, readable final state at `still`.
- [ ] `first` is a real picture; the clock eases into its freeze when the item leaves.
- [ ] No text or digits upside down; far copies are flat prints.
- [ ] Text sizes meet the table at phone width; names readable >= 1.0 s.
- [ ] END list: measured gaps >= 10 px, equal pitch, fills the frame, hold >= 3 s.
