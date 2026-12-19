# Look: materials, light, colour, detail, render quality

The bar is "would this look premium next to the best motion reels on X today". That means a
photographed product, not a game level and not a toy. Build the look FIRST: one still of the
hero at rest, judged at phone size, before any timeline work.

## Physical materials

Use the engine presets in `engine/materials.js` (glass, frosted glass, ice, brass, gold leaf,
silver, porcelain, satin, felt, wood, paper, ceramic glaze, plastic, lacquer, matte clay, and
glass vessels with liquid) and tune their knobs.
What makes each one read as real:

### Glass
- Thickness. A glass card or pane needs a visible edge (6-10 mm at product scale) with a
  bright polished rim line. Thin zero-width glass looks like a sticker.
- Fresnel: faces at grazing angles reflect much more. Show a faint reflection of the window
  or softbox across the face.
- Transmission with refraction; a touch of dispersion on edges only.
- Caustics and coloured light thrown through the glass onto the wall or floor. Keep them soft
  and shaped like light, not like a second card-shaped block of colour.
- Transparency by subframe dither (stochastic transparency) resolves cleanly with the
  accumulation; it avoids sorting errors.
- Glass on a white background disappears. Put glass on a dark slate or a dark sweep with a
  BACKLIGHT or rim light so the edges glow.
- Flat facets (cut glass, a faceted bottle, a stopper) mirror a whole soft box or a hard spot
  as one white panel. `M.glass` and `M.vessel` roll that off on flat faces only: `cap` (the
  ceiling of a real lamp's highlight), `roll` (the ceiling of the environment's reflection,
  0 = off) and `flat` (how much of the environment a flat face mirrors). The bevels and edges
  are found per pixel from the surface curvature and keep their fine bright lines. Defaults
  are safe; raise `roll` only for a mirror-like crystal, lower `flat` to .5 for very big facets.
- Glass shadows: `shadow` (the share of light glass blocks) is resolved per subframe, so a
  glass shadow under a hard sun is smooth, never a dot screen. Liquids keep their colour in it.

### Glass vessels and liquid (bottles, tumblers, jars)
Never model a bottle as a box with a transparent material and a flat coloured panel inside.
`M.vessel(shape, opts)` builds the glass and the liquid together and traces both per pixel:

```js
const perfume = M.vessel({ box: [.052, .058, .032], corner: .006, neck: [.0085, .011] },
  { wall: .0035, base: .009, liquid: { color: '#f0a030', levelY: .046, density: 1.2 } });
const tumbler = M.vessel([[.034, 0], [.036, .085]], { wall: .003, base: .012,
  liquid: { color: '#b8621c', level: .45 } });                 // a profile: [radius, y] pairs
const jar = M.vessel({ profile: [[.03, 0], [.03, .062], [.021, .074], [.016, .078], [.016, .088]],
  sides: 8, corner: .18 }, { wall: .003, liquid: { color: '#2aa7b5', level: .62 } });
scene.add(perfume, tumbler, jar); perfume.setLevel(.6);        // animate the fill any time
```

- Shapes: a profile array (round), `{ profile, sides, corner }` (faceted), `{ profile, aspect,
  corner }` (rectangular section), `{ box: [w, h, d], corner, neck: [r, h] }` (flask). A third
  number in a profile point blends that height toward a circle (round shoulders on a square
  bottle). `corner` is in metres for `box`, a fraction 0-1 of the radius for `sides` and
  `aspect`.
- What it does for you: thick walls with filleted lip and base, a thick base slab that
  magnifies, edges that darken where the light stays inside the wall (total internal
  reflection), the far inner wall reflecting, a liquid that takes its colour from absorption
  (deep in the middle, clear at a shallow edge), a meniscus line and a bright under-surface
  seen from below the level.
- Glass knobs: `glass: { tint, absorb, ior, roughness, edge, inner }`. Liquid knobs:
  `liquid: { color, level (0-1) | levelY, density (1 = you see color through the full depth),
  ior, meniscus, glow }`. `glow` adds a little light scattered inside the liquid by the lamps.
- `M.vesselGeometry(shape, opts)` returns only the glass shell geometry for an opaque cup.
- Glass vessels read on bright stages too, as long as something dark or coloured sits behind
  them. Put the liquid colour against a background of a different hue.

### Brushed brass, silver, metals
- Anisotropic highlights stretched along the brushing direction.
- Dark reflections next to bright highlights. A metal that only reflects bright surroundings
  reads as yellow plastic. Give the environment dark areas (black flags) so metal has contrast.
- Flat metal seen at a low angle reflects the HORIZON of the set, not the key. If the horizon is
  a dark wall, a brass plate turns mud-brown. Put a low, wide card there (every stage has one;
  add your own with `cards: [{ az: 0, el: 6, w: 150, h: 14, k: .8 }]` pointing where the camera
  looks from).
- A polished metal hero under a strong, small key blows into round white blobs. The metal
  presets cap lamp highlights (`cap`, `lamp` knobs); if you add your own key, keep it at
  intensity <= 1 with a large source (radius >= 1 m at 6 m) and let the environment cards do
  the shine; check the hottest highlight at 1x, not only at phone size.
- Wires and rods at least 3-4 px wide on screen at 1x, or they vanish and shimmer.
- Metal on a dark stage reflects black and reads as grey plastic. Every stage now gives metal
  its own environment with reflection cards (a back strip, two side strips, a top scrim and a
  low front card), so edges catch long highlights. Strength is the stage option `metalCards`
  (default 1, 0 turns it off, 1.5-2 for a chrome hero). It applies to materials with
  metalness >= 0.5; set `material.userData.cards = true` to give it to any other material
  (glass, black gloss) or `false` to keep a metal out.

### Gold leaf and gold foil
- Leaf squares with tiny visible seams and slight tone shifts between squares.
- A crinkle normal map; burnished areas smoother than the rest.
- Like brass: deep dark reflections next to hot highlights, or it reads as mustard paint.

### Satin and silk
- A sheen lobe (bright rim at grazing angles) plus an anisotropic highlight along the weave.
- Soft wide folds, never sharp creases. A pearl or warm white studio suits it.

### Porcelain and ceramic glaze
- Glossy clear coat with sharp softbox highlights over a softly scattering body.
- Slight warm translucency at thin rims when backlit.
- Painted decoration sits UNDER the glaze (slightly soft edges, same gloss on top).
- A glaze has depth: it POOLS deeper and darker in hollows and grooves, BREAKS thin and pale
  (showing the clay tone) on rims and ridges, carries throwing rings, small drips and iron
  speckle. `M.glaze({ color, pooling, breaking, rings, speckle, drip, crackle, clay, dip })`
  does all of it from the surface curvature. `dip: .2` leaves the lowest 20 % as raw clay with
  a wavy dip line; that one detail makes a cup handmade.
- Use `M.vesselGeometry(profile, { wall })` for the cup shape: a real wall thickness and a
  rounded lip catch the rim highlight.
- `gloss` (default 3) scales how strongly the coat mirrors the stage's soft boxes, so a glaze
  shows its highlight cards at sane card strengths (k 4-8, never 30). Glaze always sees the
  metal cards (`userData.cards = true`).
- The raw foot below `dip` is `clay` (default a pale stoneware); the thin glaze on rims and the
  breaks shows a darker tone of the glaze itself, never pale clay patches on the body.
- Colour on a coloured stage: a 'colour-studio' paper bounces its colour onto everything (a real
  cyc does), so a mustard bowl on mint drifts toward lemon. `bounce: .3` keeps a product colour
  true (the light is mostly neutral grey of the same brightness, the paper keeps its colour);
  `bounce: 1` is the full real bounce, `0` neutral. Check the hex against a flat swatch on a
  still (`stills --crop`); a very bright key still pushes orange toward yellow in the tone map,
  so keep the key moderate on saturated warm colours.

### Plastic and lacquer
- `M.plastic({ color, finish })`: `'pbt'` (keycap texture, dry), `'soft'` (soft-touch, matte
  with a velvet edge), `'satin'`, `'gloss'` (injection gloss). `grain` scales the surface
  texture; `clearcoat` adds a coat on any finish.
- `M.lacquer({ color, clearcoat, coatRoughness })`: deep gloss over a coloured base, for toys,
  cases and balls. The highlight sits ON the coat, the colour stays rich under it.
- Plastic reads as cheap when it is perfectly smooth and evenly lit: keep the grain, give it a
  rim light, and use a colour that separates from the background.

### Ice and frost
- Blue-green absorption that grows with thickness; clear thin edges.
- Internal bubbles and hairline cracks; frosted areas with rougher, brighter surface.
- Sharp speculars; refraction of what is behind.

### Wood, paper, felt, clay
- Wood: grain in the normal AND roughness maps, pores, an oiled sheen, end grain darker.
  Regular parallel stripes read as cartoon wood: real figure has broken rings, colour
  variation and rays. A glossy finish lit only by a grazing rim reads as grey stone: give
  wood a key on its face, or use a raw or oil finish in dark sets.
- Paper: fibre texture, crisp crease highlights, soft translucency when backlit, a slight warp.
  `M.paper({ color, print, verso, translucency, light, show, cockle, crease })` is a thin sheet:
  light from behind glows through it warm (`translucency`, `light` = the tint of that glow), the
  fibres show in the glow, `print` (a canvas) sits IN the paper (ink soaks along the fibres,
  shows through faintly from the back by `show`), `verso` prints the back. Shadows on both faces
  are correct (no acne on a sheet lit from behind). Fold it with `creased(geo)`: it finds the
  folds of a faceted mesh (an origami crane, a folded letter, a tent card), rounds them a little
  (`radius`, metres) and marks them so the paper draws a soft crease line; flat faces stay flat.
- Felt: no speculars, a fuzzy rim sheen, fibre noise in the normal map.
- Clay: subtle fingerprints and tool marks, soft subsurface, slightly irregular edges.

### Black gloss and "off" screens
- A black object must be a crafted object, never a hole: clear-coat reflections of the
  softboxes, a thin edge light, soft long highlights on rounded edges.
- A screen that is off shows reflections and a faint ghost of its picture (up to about 8 %).
  Never dead flat grey.

### Procedural maps
Generate normal and roughness maps in canvas or numpy (grain, fibre, knit, brushing, leaf
seams). Download nothing. Seed every random map so it is identical in every chunk.
`M.procedural()` shaders can also write `gCCk` (clearcoat amount per pixel), `gThk`
(transmission thickness per pixel) and `gSpec` (specular scale), and take a `functions` string
of extra GLSL. `roundedBox(w, h, d, r, seg, { uv: 'planar' })` gives UVs that follow position,
so a map or a procedural pattern does not stretch across the rounded edges.

## Light

Use `engine/env.js` for the studio, window light and sky.

- One clear KEY direction: a window, a sun patch, a large softbox. Shadows fall consistently.
- FILL from bounce, about 1/4 to 1/8 of the key. Real blacks must remain somewhere in frame.
- RIM or back light to separate the hero from the background, especially for glass, hair-thin
  wires and dark objects.
- Soft area shadows: the light moves over its area every subframe so the accumulation
  produces a real penumbra (stages and ENV setups already do this for their lights). Shadows
  crisp near the contact, softer with distance. Never add `F.softLight` to a stage or ENV
  light: on water, glass and gloss the stacked jitter shows as several hot spots in a ring.
- Contact shadow plus ambient occlusion under every object that touches a surface.
  A floating object without contact shadow looks pasted on.
- Volumetric light shafts only where a window or beam motivates them, and only with dust
  that is lit by the beam.
- Never a milky haze over the whole frame. Fog is allowed only where it means something
  (depth in a big space), and it never lifts the blacks to grey.
- Warm interiors drift into one colour (all brown, all cream). Keep warm/cool contrast:
  warm key, cooler fill or sky; recognisable shapes in the background bokeh.
- Bloom only on hot parts (speculars, emissive cores). Cap emissives so cores never blow out
  into a flat white blob.
- Natural scenes and outdoor worlds: shoot them like a macro photo. 85-135 mm, shallow depth,
  the background a bokeh painting, a clean deep sky.
- Shadow softness of a stage light is a stage knob, never a second `softLight` call:
  `sun: { soft: .5 }` (gallery-day, tabletop-window), `key: { radius }` (studio-dark),
  `lamp: { soft }` and `moon: { soft }` (night-warm), or `stage.soften(light, radius)` later.
- A lamp in shot (a desk lamp, a pendant): `ENV.lamp(F, { at, aim, shade, size, finish, on })`
  builds the shade, the glowing bulb and its spot light aimed by ONE target, so the lamp you
  see and the light it gives can never disagree. `shade`: 'dome' | 'cone' | 'drum' | 'none';
  `finish`: 'brass' | 'lacquer' (+ `shadeColor`) | 'paper' (a glowing paper shade); `on` is a
  number or `t => 0..1` (switch on, dim, flicker): off means the bulb and the inside go dark.
  `lamp.aimAt([x, y, z])`, `lamp.moveTo([x, y, z])`. In 'night-warm', `lamp: { at, aim, ... }`
  puts the stage's own lamp in shot this way.
- Stage lights can move. Inside `F.animate`, `stage.aim(stage.sun, { az, el })` swings the sun
  (a sun patch crawling across the wall reads as time passing), `stage.setGobo('blinds')`
  changes the pattern it throws. Animate intensity on `stage.key.intensity` the same way.

## Caustics

Light focused by glass or water is the cheapest WOW a still has. `ENV.caustic(F, obj, light,
opts)` throws a sharp, coloured caustic from an object onto a plane:

```js
ENV.caustic(F, glass, stage.sun, { on: 'floor', pattern: 'ripple', color: '#dff4ff',
  dispersion: .6, sharp: .7, speed: .4 });
ENV.caustic(F, perfume, stage.key, { on: 'floor', pattern: 'prism', color: '#ffb54a' });
```

- `on`: `'floor'` (default), `'wall'`, a mesh, or `{ point, normal }`. The caustic lands where
  the light ray through the object's centre meets that plane; `push` and `offset` move it.
- `pattern`: `'lens'` (a focused core with a ring, for a round glass or a lens), `'ripple'`
  (a moving web, for water), `'prism'` (streaks with a rainbow edge, for cut glass).
- `size`, `strength` and `phase` take a number or a function of time, so the caustic can
  bloom when a liquid is poured or fade when the light moves. `dispersion` splits the edge into
  colour, `sharp` sets the line width, `speed` the drift of a ripple.
- `'facets'` (overlapping bright panes with focused edges, for a faceted bottle), or your own
  pattern: a canvas or a texture (RGB = the light, centred), or a function
  `(x, y) => brightness or [r, g, b]` over -1..1, baked once.
- It never reads as a sticker: every pattern fades out softly at its rim, it is added light
  only, it is clipped to the receiving mesh (`clip`, default on: nothing hangs over a table
  edge), and under a spot it shows only inside the cone and the window gobo (`cone`, default on).
- Keep it smaller and fainter than you think: a caustic brighter than the object reads as a
  sticker. It must sit on the shadow side of the object, inside or next to its shadow.
- On a wall the caustic lands where the light ray through the object meets it; a bottle far
  from the wall throws it high: drop = distance x tan(sun elevation). Move the object closer to
  the wall or use `push` / `offset` rather than a wrong-looking place.

## Stage the background

The background is half the frame and decides "premium" more than the hero's material does.
A plain grey sweep reads as unfinished, even with a perfect hero.

- Start from a stage (`ENV.stage(F, name)`, see engine.md): pick the stage, then light for
  your object. Bright stages (`gallery-day`, `colour-studio`) for glass, porcelain, paper and
  colour; dark (`studio-dark`, `night-warm`) for metal edges and mood; `tabletop-window` for
  small products.
- `colour-studio` is a seamless paper cyclorama (no step, no horizon line) in one saturated
  colour: a large soft key from the front left, a rim from behind right that draws a bright
  edge on every object, a low bounce, a halo of light on the paper behind the subject
  (`glow`) and a gentle vignette. Knobs: `color`, `key`, `rim`, `glow`, `steps` (risers only if
  you ask, `steps: 2`). Pick a colour that is not the hero's.
- `gallery-day` throws a sun patch with a window shadow on the wall. `sun: { gobo }` picks the
  pattern (`'window'`, `'blinds'`, `'leaves'`, `'arch'`, `'none'`, or your own canvas),
  `patch` its size, `aim` where it lands. A patch behind the hero, not on it.
- Light falls off across the background: a pool behind the subject, darker corners. Even
  light on a wall is flat.
- Far detail at bokeh size: window mullions, a plinth edge, a second soft shape, a table edge.
  Two or three strong silhouettes, nothing busy.
- A gradient in the material or the light, never a painted 2D gradient behind the scene.
- The background colour is a palette decision: it must separate from the hero (value or hue),
  and it changes how every metal reads.
- Check it in the look still at phone width: if the background is one flat value, it is not
  done.

## Print under glass

Printed demos or labels behind glass go milky (reflection + tint + a dim face). Light the print
itself (a key that reaches the face, or a little emission on the print, `emissiveMap` = the
print at 0.15-0.3), keep the glass thin over it with low roughness, and raise the print's
contrast and saturation by 10-20 % against what you want to see.

## Framing: the expensive frame

- The hero fills 45-70 % of the frame height at rest. Smaller looks like a catalogue thumbnail,
  bigger crops the silhouette that makes it recognisable.
- Lens 50-85 mm for products (`mm` in `F.camera`), always with an f-stop. Depth of field on
  for every tabletop shot, f-stop picked from the table in camera.md so the hero is sharp edge
  to edge and the background melts. Wide lenses (24-35 mm) only for big spaces.
- Camera slightly above the hero (el 8-18 degrees), never dead level and never top-down
  unless the story needs a map view.
- Focus on the front edge of the hero, not on its centre.

Checklist for an expensive frame (run it on every look still):
- [ ] One hero, clearly the subject, 45-70 % of the height, off centre or centred on purpose.
- [ ] Three values: a bright area, a mid area, a real black somewhere.
- [ ] The hero separates from the background by value AND hue.
- [ ] A rim or edge light draws the silhouette.
- [ ] Every glossy surface shows a shaped highlight (softbox, window), not a dot.
- [ ] Contact shadow under every object; nothing floats.
- [ ] The background has falloff and one or two soft shapes, no clutter.
- [ ] Depth of field: background soft, hero sharp; no hard cut-out edges.
- [ ] Nothing cropped by accident (a cap, a lip, a corner touching the frame edge).
- [ ] At 400 px wide it still reads as one strong shape.

## Colour

- The palette comes from the materials and the light, not from a gradient picked in advance.
- Write the palette into the brief as hex values: background, surface, hero, 2-3 accents.
- The hero colour stays stable under warm light. Check it in every lighting state; warm light
  pushes oranges to brown and whites to pink.
- Props, food and demo content never share the hero's colour.
- On a white or warm white set, rich saturated colours read (deep blue, coral, emerald,
  saffron, violet as an accent only). Pastels, beige and mid grey melt into the wall.
- White must read as a warm lit surface, never flat grey and never blown out. Keep the
  brightest large area below clipping and let small speculars clip.
- Neighbouring items differ in colour so the sequence reads as a rhythm.
- Banned: purple-to-blue gradients, neon on black "AI" look, beige haze, sepia wash.

## Detail at three distances

A premium frame has detail at every distance. Check each:

| Distance | What must be there |
|---|---|
| Close (fills 50 %+ of frame) | edges, seams, bevels, fibres, scratches, crisp text |
| Mid (the whole hero) | layered parts, real hardware (hooks, hinges, rails), contact shadows |
| Far (background) | a few strong silhouettes, soft shapes in bokeh, light falloff |

No bare primitives. A plain cylinder is not a prop. Layer parts, bevel edges, add the small
mechanical truth (a hook, a screw, a thread, a fold line).

## Render quality

These are the defaults that made our best films. Set them in `film.json`.

- Linear light: accumulate all subframes in linear light, then tone map, then add grain.
  Averaging after tone mapping makes blur look dirty and bright edges dark.
- Subframes: 16 for the final (12 is acceptable at 1.5x supersampling); 3 for previews.
- Supersampling: `render.res` 1.5x for the final (2x if the GPU is fast). The film is rendered
  larger and downsampled; thin lines and text stop shimmering.
- Shutter: object shutter 0.4-0.5 of a frame (`shutter` in `film.json`). A falling card is one
  smooth streak, never stepped copies.
- Camera shutter about 0.4x the object shutter. With one shutter for both, a fast camera
  move between items smears the whole frame. Set this BEFORE the first final chunk.
- Depth of field is jittered in the same accumulation (aperture samples per subframe).
- Fine grain after tone mapping, very subtle (it hides banding in gradients).
- Rough budget: about 0.5-3 s per final frame on a mid-range GPU; a 35 s film is 30-120 min.
  Measure with `glint.py time` before planning.

## Phone reality

The film is watched on a phone, about 400 px wide, often at scroll speed.
- Check every look decision at 400 px wide, not on a 4K monitor.
- Thin outlines and hairline details vanish. Make demos solid and bold.
- Large soft gradients band after encoding: grain and slight texture prevent it.
- A frame that reads only at 1x full size does not read.

## Check before you move on

- [ ] One look still of the hero at rest approved at phone width before the timeline.
- [ ] Each material has its "reads real" features from the list above.
- [ ] Glass has thickness, a bright edge, Fresnel; it sits on dark with a backlight if needed.
- [ ] Bottles and glasses are `M.vessel`: liquid coloured by absorption, never a flat panel.
- [ ] Metals show dark reflections next to highlights; `metalCards` gives edges something to reflect.
- [ ] The look still passes the expensive-frame checklist (framing section).
- [ ] Key, fill, rim are named; contact shadows exist; real blacks remain.
- [ ] The background is staged (a stage, falloff, far shapes), not a flat sweep.
- [ ] Flat metal at low angles has a horizon card; no blown blobs on polished metal.
- [ ] No milky haze, no one-colour wash, no blown white areas.
- [ ] Palette in hex in the brief; hero colour stable; props never share it.
- [ ] Detail checked at close, mid and far.
- [ ] Linear light, 16 subframes, 1.5x, object shutter 0.4-0.5, camera shutter ~0.4x.
