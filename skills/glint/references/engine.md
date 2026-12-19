# Engine reference

Everything a film can call, checked against `engine/glint.js`, `engine/materials.js`,
`engine/env.js` and `scripts/glint.py`. Units: metres, seconds, degrees, output pixels,
focal length in mm (35 mm equivalent), aperture as an f-stop. Colours are sRGB hex strings.

Coordinates: y is up, the floor of every backdrop is `y = 0` by default, the backdrop wall is
at `z = back` (negative), and a camera with `az: 0` stands on +z looking towards -z.
Positive `az` moves the camera (or a light) round to the right (+x); `el` is degrees above
the horizon. Lights in `env.js` use the same `az` / `el` convention (`ENV.dirOf(az, el)`).

## 1. The film skeleton

A complete `film.html` that runs as is (`glint.py new my-film`, paste this over `film.html`,
`glint.py still 2.5`). Keep the block order: timeline numbers, world, hero, motion, checks,
camera, sound, overlay, look, start.

```html
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Glint film</title>
<script type="importmap">{ "imports": { "three": "./engine/vendor/three.module.js", "three/addons/": "./engine/vendor/addons/" } }</script>
</head><body>
<script type="module">
// A printed card falls onto a dark studio sweep, bounces once and rests; a title fades in; the camera settles and holds.
import * as THREE from 'three';
import { createFilm, cameraPath, handheld, slab, canvasTex, mkC, T, font, SERIF, SANS, s5, sst, clamp } from './engine/glint.js';
import * as M from './engine/materials.js';
import * as ENV from './engine/env.js';

const F = await createFilm();                      // reads ./film.json and ?res=
const { scene, LEN, FPS, W1, H1 } = F;

// ---- timeline: every beat in seconds, in one place (picture, camera and sound all read these)
const T_LAND = .7;                                 // the card touches the floor
const T_BOUNCE = T_LAND + .2;                      // the small bounce lands
const T_NAME = 1.4;                                // the title starts to fade in
const T_HOLD = Math.max(T_NAME + .8, LEN - 1.5);   // the camera has settled: hold to the end

// ---- world (built once): a stage = backdrop, light, reflections and look in one call (pick the stage, then tune)
ENV.stage(F, 'studio-dark', { scale: .4, target: [0, .02, 0] });

// ---- the hero: a printed card (front face = canvas print, sides = lacquer)
const CW = .12, CH = .16, CD = .006;               // metres
const print = mkC(600, 800), X = print.getContext('2d');
X.fillStyle = '#f2ece2'; X.fillRect(0, 0, 600, 800);
T(X, 'G', 300, 470, font(600, 320, SERIF), '#1d2430', 'center');
T(X, 'printed in code', 300, 640, font(500, 40, SANS), '#6b6258', 'center');
const face = M.lacquer({ color: '#ffffff', roughness: .3 }); face.map = canvasTex(print);
const card = new THREE.Group(); card.name = 'card';
const mesh = new THREE.Mesh(slab(CW, CH, CD, .008, .0015), [face, M.lacquer({ color: '#1d2430' })]);
mesh.rotation.x = -Math.PI / 2;                    // lie flat, print facing up
card.add(mesh); F.shadow(card); scene.add(card);
ENV.contactShadow(F, card, { size: .2, opacity: .5, lift: .08 });

// ---- motion: a pure function of t (no Math.random, no Date, no state between frames)
F.animate(t => {
  let y = CD / 2 + .12 * (1 - Math.pow(clamp(t / T_LAND), 2));                               // falls, accelerating
  if (t > T_LAND && t < T_BOUNCE) y += 4 * .006 * (t - T_LAND) * (T_BOUNCE - t) / Math.pow(T_BOUNCE - T_LAND, 2);   // one small bounce
  card.position.set(0, y, 0);
  card.rotation.z = .25 * (1 - s5(0, T_LAND, t));                                            // flat exactly at contact
});
F.keepAbove(card, 0, { name: 'card above floor' });   // the floor of the sweep is y = 0

// ---- camera: keys + handheld that dies out into the hold; camera shutter = 0.4 x the film's shutter
const path = cameraPath([
  { t: 0, target: [0, .02, 0], az: -24, el: 24, dist: .46, mm: 50, fstop: 4 },
  { t: T_LAND + .3, az: -10, el: 30, dist: .42 },
  { t: T_HOLD, hold: 1, az: 0, el: 34, dist: .40, fstop: 5.6 },
  { t: LEN, hold: 1 },
]);
F.camera(t => {
  const tc = Math.round(t * FPS) / FPS;           // the frame this subframe belongs to
  const tq = tc + (t - tc) * .4;                  // squeeze the camera's subframe times to 0.4 of the shutter
  return handheld(path(tq), tq, .7 * (1 - s5(T_LAND, T_HOLD, tq)));
});

// ---- sound: one cue per visible action, hits one frame after contact
F.cue(T_LAND + 1 / FPS, 'clink', { gain: .9 });
F.cue(T_BOUNCE + 1 / FPS, 'click', { gain: .4 });
F.cue(T_NAME, 'ting', { gain: .6 });

// ---- overlay: 2D text in output pixels (W1 x H1), drawn after tone mapping
F.overlay((X, t) => {
  const a = sst(T_NAME, T_NAME + .5, t); if (a <= 0) return;
  X.globalAlpha = a;
  T(X, 'A card, printed in code', W1 / 2, H1 - 150, font(600, 64), '#f3efe8', 'center');
  X.globalAlpha = 1;
});

F.setLook({ exposure: 1.1 });                       // after the stage: change only what you need
await F.start();                                    // sets window.READY, INFO, renderAt, renderFrame, grab, EVENTS, CONFLICTS
</script></body></html>
```

What the CLI needs from the page: `window.READY === true` within 300 s (`--timeout` changes it;
a page error or a missing `.js` / `.json` file before READY aborts at once with the error text), `window.INFO`,
`window.renderAt(t, n)`, `window.renderFrame(f, n)`, `window.grab()` (and the faster
`window.grabTo(url)`), `window.EVENTS`, `window.CONFLICTS`. `F.start()` sets all of them.
Open the page only through the CLI (or any local http server): `file://` cannot fetch
`film.json` or the modules.

## 2. `engine/glint.js`

### createFilm

`const F = await createFilm(opts = {})`

| opts | default | meaning |
|---|---|---|
| `config` | fetched | a film.json object (skip the fetch) |
| `configUrl` | `'./film.json'` | where to fetch it |
| `canvas` | a new full-page canvas | your own canvas |

film.json keys it reads: `width` (1440), `height` (1800), `fps` (60), `frames` (else
`seconds` x fps, else 8 s), `loop` (false), `shutter` (0.5, fraction of a frame), `name`.
The URL `?res=` sets the render scale: `half` 0.5, `1x`, `1.5x`, `2x`, or a number.

Fields on `F`: `THREE`, `cfg`, `W1`/`H1` (output px, from film.json), `W`/`H` (render px =
output x `S`), `S` (render scale), `RES`, `FPS`, `NF` (frames), `LEN` (seconds = NF / FPS),
`LOOP`, `SHUTTER`, `scene`, `renderer`, `gl`, `cam` (driven by the engine, do not move it),
`RENDERER` (GPU name), `near` (0.02 m), `far` (200 m), `events`, `conflicts`, `look`,
`envIntensity`. Change `F.near` / `F.far` before `start()` if the set is tiny or huge.

### F methods (all chainable unless they return something)

| method | purpose |
|---|---|
| `F.animate(fn)` | `fn(t, F)` poses the world; called for every subframe, in order of registration |
| `F.afterPose(fn)` | `fn(t, F)` runs after all `animate` functions (followers: shadows, labels, sky dome) |
| `F.camera(fn \| state)` | `fn(t, F)` returns a camera state (section 5); a plain object = a locked camera |
| `F.overlay(fn)` | `fn(X, t, F)` draws 2D on top in output px (section 7); `null` turns it off |
| `F.setLook(o)` | post settings (below) |
| `F.cue(t, kind, o = {})` | adds `{ t, kind, ...o }` to `window.EVENTS` (section 8); `t` rounded to 0.1 ms. A cue before 0 or after `LEN` is dropped with a `glint:` warning (a loop wraps it round instead); a field that is `null`, `undefined` or not a finite number (gain: undefined) is dropped with a warning naming it |
| `F.shadow(obj, cast = true, receive = true)` | sets cast / receive on every mesh under `obj`; returns `obj` |
| `F.softLight(light, radius)` | moves `light` over a disc of `radius` m (across its aim) every subframe: soft shadows. Only for lights YOU add: every ENV setup and stage already makes its key, sun and lamp soft. A second call on the same light only changes its radius (and warns); for stage lights use `S.soften` |
| `F.keepAbove(obj, y = 0, { name, tol = .0005 })` | conflict when the lowest visible vertex under `obj` is below `y - tol`. `y` is WORLD height: for parts on a tilted or moving group (a deck at an angle, a lid) write an `addCheck` in the group's own space (example in section 6) |
| `F.keepApart(a, b, { gap = 0, name, ra, rb, shape = 'sphere' })` | conflict when the bounding spheres come closer than `gap` m; `ra` / `rb` override the radii. A group (or a mesh with child meshes) is measured over all its visible meshes. `shape: 'box'` tests world boxes instead (flat parts side by side) |
| `F.keepNested(inner, outer, { gap = .0005, name })` | for one object INSIDE another (a liquid or a stopper in a vessel, a die in a cup): conflict when a point of `inner` leaves the inside of `outer` (a `M.vessel` / `M.vesselGeometry` profile, else its box) |
| `F.orbitLoop(o)`, `F.loopPath(keys)` | periodic cameras for loops (section 5, references/camera.md); the loop length is filled in |
| `F.addCheck(name, fn)` | `fn(t)` returns a message string when something is wrong, else `null` |
| `F.t2f(t)`, `F.f2t(f)` | seconds to frame (rounded) and back |
| `F.project(p, t)` | world point `[x, y, z]` or Vector3 to `[px, py, depth]` in output px for the camera at `t` (depth <= 0: behind the camera) |
| `F.applyEnv(k = F.envIntensity)` | sets `envMapIntensity = k * material.userData.envK (default 1)` on every mesh; `start()` calls it, call it again for materials added later |
| `F.renderAt(t, n = 1)` | renders time `t` with `n` subframes; returns `{ ms }` |
| `F.renderFrame(f, n = 1)` | `renderAt(f / FPS, n)` |
| `F.grab()` | base64 RGB of the canvas (top row first); `F.grabTo(url)` POSTs raw rows (the CLI path) |
| `await F.start()` | wires glass shadows, sorts cues, compiles shaders, warms up, clears warm-up conflicts, publishes the `window.*` API, sets `READY` |

`F.setLook` keys and defaults: `exposure` 1, `tone` `'soft'` (`'none' | 'soft' | 'agx' |
'aces'`), `bloom` 0.04, `bloomThreshold` 0.95 (linear value where bloom starts), `vignette`
0.14, `grain` 0.010, `saturation` 1. `soft` keeps colours and rolls off only above 0.7; `agx`
is the filmic choice for very bright highlights; `aces` is punchier and darker.

### Math, easing, noise

All easings take `x` (or `a, b, x`) and clamp to 0..1.

| name | what |
|---|---|
| `TAU`, `PI`, `DEG` | 2pi, pi, pi/180 |
| `clamp(x, a = 0, b = 1)`, `lerp(a, b, t)`, `fract(x)`, `mod(a, n)` | basics (`mod` is always positive) |
| `lin(a, b, x)` | 0 -> 1 linearly while x goes a -> b |
| `sst(a, b, x)`, `s5(a, b, x)` | smoothstep and smootherstep over [a, b] (`s5` is the default for moves) |
| `eoc(x)`, `eoq(x)`, `eic(x)`, `eio(x)` | ease out cubic, out quint, in cubic, in-out cubic |
| `backOut(x, k = 1.70158)`, `backIn(x, k)` | overshoot / wind-up |
| `elasticOut(x, p = .32)` | springy settle |
| `spring(t, f = 2.2, z = .32)` | damped spring 0 -> 1, `t` seconds since release, `f` Hz, `z` < 1 overshoots |
| `bump(a, b, c, d, x)` | 0 -> 1 over [a, b], holds, back to 0 over [c, d] (fades in and out) |
| `track(keys)` | `[[t, value, hold?], ...]` -> `t => value`, monotone Hermite (no overshoot), `hold` = zero speed at that key |
| `hsh(i, seed = 0)` | seeded hash in [0, 1): per-item variation that never changes between frames |
| `noise1(x, seed = 0)` | smooth value noise in [-1, 1] (drift, sway) |
| `rng(seed = 1)` | `{ next, range(a, b), int(a, b), pick(arr), sign(), normal() }` for BUILDING the world once, never per frame |
| `mulberry(seed)`, `halton(i, base)` | the generators under `rng` and the subframe jitter |
| `V3(x, y, z)` | `new THREE.Vector3` |

### Geometry

| function | defaults | notes |
|---|---|---|
| `roundedBox(w, h, d, r = .02, seg = 5, { uv })` | | box with rounded edges. `uv: 'grid'` (default, BoxGeometry-style: the flat part of a face gets only the middle of the UV range) or `'planar'` (UVs from position per face: a print or legend fills the flat face undistorted) |
| `slab(w, h, d, r = .01, b = .002, curveSeg = 8)` | | card / tile / plaque blank, centred, faces +z and -z. Material groups: 0 = front + back (UV 0..1 across the face, back mirrored so a print reads right), 1 = sides. Pass `[faceMat, sideMat]` |
| `rrShape(w, h, r)` | | rounded-rect `THREE.Shape` for your own extrusions |
| `lathe(profile, seg = 96)` | | `[[radius, y], ...]` bottom to top, smooth normals; radius 0 is clamped to 1e-5 |
| `warp(geo, fn)` | | bends any geometry: `fn(v)` moves the Vector3 `v` in place (object space); normals follow exactly, so rounded and hard edges keep their shading. Returns `geo` |
| `shear(geo, { along: 'y', by: 'z', k: .1 })` | | `p[along] += k * p[by]`: a product case taller at the back (typing angle), a leaning slab |
| `taper(geo, { axis: 'y', from: 1, to: .85, scale: 'xz' })` | | the `scale` axes go linearly from `from` at the lowest point to `to` at the highest along `axis`: a case narrower at the top, a tapered leg, a bottle shoulder |
| `creased(geo, { angle = 8, radius = .0018 })` | | folded paper: finds the fold edges of a faceted mesh (faces meeting at more than `angle` degrees), rounds the fold over `radius` m and writes an `aCrease` attribute (+1 mountain, -1 valley) that `M.paper` draws as a soft crease line. Returns a new geometry; UVs are kept |
| `ringFace(rin, rout, seg = 192, rings = 4)` | | a flat ring facing +z with polar UVs: u runs clockwise from 12 o'clock (one turn), v from the inner edge (0) to the outer (1). A wide canvas of text reads clockwise round the ring with letter tops outwards: dials, bezels, engraved rings, coin faces |

```js
const caseGeo = shear(roundedBox(.32, .03, .12, .006), { along: 'y', by: 'z', k: -.1 });   // 12 mm taller at the back
const dial = new THREE.Mesh(ringFace(.08, .1), engraved);   // engraved.map = canvasTex(mkC(4096, 256) with the text)
dial.rotation.x = -Math.PI / 2;                              // lay it flat, face up
```

Merge many static parts with `three/addons/utils/BufferGeometryUtils.js` (vendored);
`three/addons/loaders/GLTFLoader.js` loads `.glb` files you ship in the project.

### Canvas 2D helpers (overlay, printed faces, labels)

| function | notes |
|---|---|
| `SANS`, `SERIF`, `MONO` | font stacks (Inter / Iowan / JetBrains Mono first, system fallbacks after) |
| `font(weight, px, family = SANS)` | `'600 64px "Inter", ...'` |
| `mkC(w, h)` | a canvas |
| `T(X, s, x, y, f, c, align = 'left', baseline = 'alphabetic', letterSpacing = '0px')` | one line of text |
| `rr(X, x, y, w, h, r)`, `fRR(..., r, colour)`, `sRR(..., r, colour, lw = 1)` | rounded rect path, fill, stroke |
| `LG(X, x0, y0, x1, y1, stops)`, `RG(X, x, y, r0, r1, stops)` | gradients, `stops = [[0, '#fff'], [1, '#000']]` |
| `wrap(X, s, maxW)` | lines that fit `maxW` (set `X.font` first); a two-line result with a one-word second line is rebalanced |
| `fitPx(X, s, maxW, weight, px, family = SANS, minPx = 8)` | the largest size <= `px` at which `s` fits |
| `inkBox(X, s, f)` | `{ w, asc, desc }`: the real ink above and below the baseline |
| `canvasTex(c, { srgb = true, aniso = 8, repeat = null })` | canvas -> mipmapped texture; set `tex.needsUpdate = true` after redrawing |
| `loadFonts([{ family, url, weight, style }])` | loads font files shipped in the project; returns the families that loaded |

### Low level

`camSolve(state, W1, H1)` (eye, axes, focal px, lens radius), `CAM_KEYS`, `GLINT_U` (shared
uniform `uGlSeed`, new every subframe), `stochasticDepth(opacity = .3, { distance })` (a
shadow material that blocks `opacity` of the light by dithering; the engine attaches it
automatically to meshes whose material has `userData.shadowOpacity < 1`).

## 3. Materials (`engine/materials.js`)

`import * as M from './engine/materials.js'`. Every preset returns a
`MeshPhysicalMaterial` (change any standard property afterwards, e.g. `m.map = canvasTex(c)`).
Solid detail is computed from object-space position in metres (no UVs, no stretching,
mesh scale respected, fades out below a pixel). Presets marked UV need UVs for their
directional detail (lines run along U).

| preset | knobs (defaults) | use it for |
|---|---|---|
| `glass` | `tint '#cfeee6'`, `thickness .2`, `roughness 0`, `ior 1.5`, `absorb .7` (m to reach the tint; 0 = colourless), `shadow .22`, `iridescence 0`, `rim .6`, `lamp .85`, `cap 1.4`, `flat 1`, `roll 1.6` (flat-facet roll-off, look.md) | clear thick glass, lenses, cards with an edge. Needs a dark set and a rim or back light |
| `frostedGlass` | `tint '#e4f1f2'`, `thickness .2`, `roughness .42`, `frost .7`, `milk .14`, `glow .1`, `absorb .9`, `grain .0006` (m), `seed 3`, `shadow .35` | etched panels, soft glowing tiles |
| `ice` | `tint '#a9dcff'`, `thickness .25`, `roughness .05`, `bumps .6`, `bubbles .6`, `cracks .6`, `cloud .5`, `absorb .45`, `size .15` (block size, m), `seed 5`, `shadow .3` | ice blocks and cubes; set `size` to the real block size |
| `brass` | `color '#dcb46a'`, `roughness .24`, `brushed .8`, `tarnish 0`, `smudge .5`, `scale 2`, `seed 11` | warm metal, mechanisms. UV when `brushed > 0` |
| `silver` | `color '#eeedea'`, `roughness .09`, `brushed 0`, `tarnish 0`, `smudge .5`, `scale 2`, `seed 13` | polished steel / silver |
| `copper` | `color '#f0a27c'`, `roughness .2`, `brushed .4`, `tarnish 0`, `smudge .5`, `scale 2`, `seed 17` | copper; UV when brushed |
| `goldLeaf` | `color '#f2c55c'`, `roughness .16`, `crinkle .7`, `sheet .055` (m), `breaks .5`, `seed 7` | gilded surfaces: sheets, seams, crinkle, bole showing through |
| `porcelain` | `color '#e9e2d6'`, `roughness .5`, `glaze 1`, `peel .5`, `glow .15`, `gloss 1` (soft-box reflection on the coat), `seed 19` | white ceramics |
| `glaze` | `color '#2f6f8f'`, `roughness .14`, `pooling .6`, `breaking .6` (thin pale glaze on crests and rims), `rings .4`, `ringGap .0065` (m, throwing rings), `speckle .35`, `drip .3`, `crackle 0`, `clay` (raw foot below `dip`, default a pale stoneware), `clearcoat 1`, `gloss 3` (how strongly the coat mirrors the soft boxes), `dip 0` (height in m below which the clay is raw), `seed 23` | coloured ceramic glaze, curvature-driven pooling and breaking |
| `lacquer` | `color '#b3261e'`, `roughness .35`, `peel .5`, `flake 0`, `clearcoat 1`, `coatRoughness .015`, `seed 47` | painted / printed objects, candy paint (`flake`); lower `clearcoat` for satin paint |
| `plastic` | `color '#e8e4dc'`, `finish 'pbt'` (`pbt` matte keycap, `soft`, `satin`, `gloss`), `roughness` (from the finish), `grain .6`, `clearcoat 0`, `coatRoughness .06`, `seed 67` | keycaps, toys, appliances, injection-moulded parts |
| `blackGlass` | `roughness .02`, `tint '#060608'` | glossy black plinths, screens, slate (opaque) |
| `satin` | `color '#7a1a38'`, `sheen 1`, `roughness .3`, `scale 3`, `seed 29`, `side FrontSide` | ribbon and cloth. UV (threads along U) |
| `felt` | `color '#35588f'`, `fuzz 1`, `fibre .9`, `seed 31` | wool, felt |
| `paper` | `color '#f2eee5'`, `fibers 1`, `translucency .35` (warm glow when lit from behind), `light '#ffdcae'` (its tint), `print` (canvas: ink in the paper), `verso` (canvas for the back), `versoFlip true`, `show .35` (print showing through), `cockle .5`, `crease .6`, `roughness .88`, `seed 41`, `side DoubleSide` | paper, card stock, folded paper (`creased(geo)`), printed pages |
| `clay` | `color '#cf7650'`, `roughness .7`, `prints .6`, `seed 43` | plasticine, hand-made shapes |
| `wood` | `species 'oak'`, `finish 'oil'`, `axis 'x'`, `figure 'cathedral'`, `contrast`, `planks [width, length]`, `chatoyance`, `pith [-.22, .08]`, `slope [.05, .12]`, `grain 0` (= species ring width), `color`, `seed 37`, `scale 1` | tables, boxes, boards |
| `plaster` | `color`, `trowel`, `tone` | gallery walls |
| `backdrop` | `color`, `mottle`, `grain`, `warm` | painted canvas or paper sweeps |
| `slate` | `color`, `roughness`, `cleft` | dark stone table tops |

Wood: `species` = `oak | paleOak | walnut | maple | ash | cherry | ebony`; `finish` = `raw | oil |
varnish | lacquer`; `figure` = `cathedral | straight | burl`; `planks: [w, l]` glues boards
(each its own log and tone, fine seams); `axis` is the grain direction in object space; `pith`
is where the log's centre line passes in the other two axes (far away = flatter grain, long
arches on faces). Real figure: broken latewood lines, pores, rays, colour streaks.

Metals (`brass`, `silver`, `copper`, `goldLeaf`) also take `lamp` (.75, how strongly real lamps
show in them) and `cap` (1.6, soft roll-off of lamp highlights, so a strong key never blows to
a white blob). The environment cards do most of the shine.
`M.PRESETS` maps every name to its function (swatches, quick tries).

Glass vessels with a liquid (bottles, tumblers, jars, vials): never nest a transmissive mesh in
another one (three.js shows the inner one wrong). Use one traced vessel instead:

```js
const bottle = M.vessel({ box: [.07, .1, .035], corner: .008, neck: [.011, .02] }, {
  wall: .003, glass: { tint: '#f4efe6', absorb: .9, ior: 1.5 },
  liquid: { color: '#e8a54a', level: .7, density: 1, meniscus: .002, glow: .12 } });
F.scene.add(bottle);                         // a Group: .glass, .liquid, .levelY, .setLevel(f), .setLevelY(y)
F.animate(t => bottle.setLevel(lerp(.2, .7, s5(1, 3, t))));   // it fills
```

Shapes: a lathe profile `[[radius, y, roundBlend?], ...]`; `{ box: [w, h, d], corner, neck: [r, h] }`;
`{ profile, sides, corner }` (faceted); `{ profile, aspect, corner }` (oval). Options `wall .0025`,
`base`, `bevel`, `segments`, `lip true`; `glass: { tint, absorb, ior, roughness, inner, liquidLens,
edge, flat, lamp, cap, roll }` (flat, lamp, cap, roll as `glass`); `liquid: { color, level (0-1) | levelY, density 1, ior 1.36, meniscus, glow .12, gap }`.
Glass and liquid are traced per pixel (absorption colour, total internal reflection at the
edges, meniscus). One draw per vessel: fine for up to about 20 in frame; the liquid shows faint
noise below 12 subframes. `M.vesselGeometry(shape, opts)` returns only the glass shell geometry
(cups, bowls, no liquid). Looks and lighting: `references/look.md` "Glass vessels and liquid".

Card reflections: every stage gives metals (metalness >= .5) and any material with
`userData.cards = true` an extra environment with soft boxes (`F.cardEnv`), so light metal
stays light on any stage. `userData.cards = false` opts one material out; the stage option
`metalCards` (1) scales it, 0 turns it off; `ENV.hdr(F, { ..., metalCards: [cards] })` does the
same outside stages. A light metal that still reads dark: raise `userData.envK` on it only.

See-through presets (`glass`, `frostedGlass`, `ice`) set `userData.shadowOpacity`; any
material can: `m.userData.shadowOpacity = .4` gives a partial, soft shadow. Set
`m.userData.envK` to scale one material's reflection strength (the sweep uses 0.3 in the
dark studio).

`M.procedural(material, { key, main, uniforms, functions })` injects your own solid-detail GLSL into any
`MeshPhysicalMaterial`. Inside `main` you get `P` (object position, m), `NO` (object
normal), `E` (point -> eye), `FW` (one pixel in metres) and may set `diffuseColor.rgb`,
`gRM` (roughness x), `gRA` (roughness +), `gH` (bump height, m), `gCC` (clear-coat bump),
`gMet` (metalness override), `gTr` (transmission x), `gTk` (colour of light seen through),
`gEm` (emission), `gDS` (lamp highlight x), `gCap` (soft highlight cap), `gCCk` (clear-coat
amount x, per pixel: glazed and raw parts on one mesh), `gThk` (refraction thickness x), `gSpec`
(all reflections x, lamps and environment), `gSCap` (soft ceiling of the environment reflection,
0 = none), `gCCR` (clear-coat soft-box reflection x), `gBT` (light let through from behind, a
colour: thin sheets); it can read `gAn` (fades directional detail where
UVs pinch). `gEnv(dir, rough)` samples the environment (for your own glints). Helpers: `gHash`, `gHash3`, `gNoise`, `gFbm(p, oct, gain)`, `gRidge`,
`gVor`, `gTri(tex, p, n, scale)`, `gIrr(n)`. Give every different `main` its own `key`
(the shader program is cached by it). `thin: true` makes a two-sided thin sheet: correct
shadows on both faces, `gBT` lit by lights behind it, and the crease varying `vGCr` from
`creased()`.

`main` is pasted INSIDE a block of the fragment shader's `main()`: declare locals freely, but
a GLSL function cannot be declared there (compile error). Put your own functions in
`functions` (a string placed at file scope, before `main`); share one string between materials.
A glazed and a raw zone on one object: `gCCk = 1. - raw; gRA += raw * .6;` in one material.

Recipe: frosted glass that clears where a wet line passes. On a transmissive material, `gRA`
per pixel drives the blur of what you see through it (frosted -> clear in one uniform), and
`discard` works inside `main` (cut a sheet around tiles, follow a moving shoreline). Uniforms
are declared for you from their values (float, vec2/3/4, Color, texture). `procedural` replaces
a preset's own detail shader, so start from a plain material:

```js
const U = { uX: { value: -1 } };
const glassMat = new THREE.MeshPhysicalMaterial({ transmission: 1, thickness: .01, roughness: .04, ior: 1.5, color: '#eef6f4' });
glassMat.userData.shadowOpacity = .3;
M.procedural(glassMat, { key: 'wipe', uniforms: U, main: `
  float dry = smoothstep(uX - .01, uX + .01, P.x);   // dry (frosted) right of the line uX (m, object space)
  gRA += .45 * dry;
  if (P.z > .2) discard;                             // cut the sheet` });
F.animate(t => { U.uX.value = lerp(-.3, .3, s5(1, 3, t)); });
```

`M.maps.*` are tileable 512 px procedural maps for your own UV-mapped parts, cached by seed,
each returning `{ normal, rough, height?, color?, tone? }` (`tone` is a Float32Array):
`brushed(seed)`, `leaf(seed, size, sheets = 4)`, `paper(seed)`, `felt(seed)`,
`weave(seed, size, threads = 128)`, `wood(seed, species = 'oak')`, `frost(seed)`,
`peel(seed)`. Example: `const t = M.maps.paper(3); mat.normalMap = t.normal;
mat.roughnessMap = t.rough;`.

## 4. Light, environment, backdrops (`engine/env.js`)

`import * as ENV from './engine/env.js'`. Each setup adds real lights with jittered soft
shadows and a procedural HDR environment (prefiltered) for reflections. Use ONE setup per
film; tune it with the knobs.

### ENV.stage(F, name, opts): start here

A stage is a complete, art-directed set: backdrop or room, floor or table top, key, fill, rim,
reflection environment, contact-tight shadows and a matching `setLook`. It looks right with no
tuning. Pick the stage first, then light for your object (move the key, add `cards`), never the
other way round. A plain grey sweep is not a default; it reads as unfinished.

| name | the set | good for |
|---|---|---|
| `gallery-day` | sunlit white-plaster gallery, warm sun shafts through tall windows, pale oak floor, long soft shadows | bright premium, glass, porcelain, paper, gold |
| `colour-studio` | bright seamless in one saturated colour (`color`), soft top light, coloured bounce, optional `steps` (plinth tiers) | pastel-bright product looks, toys, candy colours |
| `tabletop-window` | walnut, oak or slate table top by a window (`surface: 'walnut' \| 'oak' \| 'slate'`), low warm key, cool fill, long soft shadow | small products, food, desk objects, a launch |
| `studio-dark` | deep graded sweep (`color`), long strip lights for line highlights, rim, real blacks | metal, glass edges, black objects, moody launch |
| `night-warm` | dark room, warm practical lamp pools (`lamp`), cold window (`moon`), faint beams | cosy, emotional, evening |

| opt | default | meaning |
|---|---|---|
| `scale` | 1 | the set size in metres, about what the camera frames (a 10 cm object on a table: 0.4). It places the lights, fits the shadow camera, bias and normal bias (no detached shadows on small parts), sizes the room |
| `target` | `[0, .12 * scale, 0]` | what the light aims at; the floor or table top is `y = 0` |
| `cards` | `[]` | extra soft boxes or strips in the reflections: `[{ az, el, w, h, k, color, soft, shape }]` (degrees, as in `makeHDR`) |
| `look` | the stage's | `false` keeps your own `setLook`; else the stage sets exposure, tone, bloom, vignette (call `setLook` after it to change one) |
| `env` | 1 (night 0.9) | reflection strength |
| `metalCards` | 1 | soft boxes only metals (and `userData.cards = true`) see; 0 = off |
| stage | its own opts (defaults) | returns |
|---|---|---|
| `gallery-day` | `sun { az -74, el 26, intensity 6.5, color }`, `wall '#efe8de'`, `floor 'paleOak'`, `planks [.15, 1.8]`, `shafts .5` (sun beams, 0 = off), `back` (wall z, -1.05 x scale) | `sun, hemi, bounce, wall, floor, skirting, beams` |
| `colour-studio` | `color '#f2a03d'`, `key { az, el, intensity }`, `rim { ... }`, `glow 1` (halo on the paper), `steps 0` (risers behind the subject), `stepH`, `stepD`, `bounce 1` (how much paper colour the light carries onto objects: .3 keeps a product colour true, 0 neutral) | `key, rim, fill, hemi, halo, backdrop, steps` |
| `tabletop-window` | `surface 'walnut'`, `sun { ... }`, `wall '#a99987'`, `planks` | `sun, cool, hemi, table, wall, floor, pool` |
| `studio-dark` | `color '#1d1f25'` (painted sweep), `key { ... }`, `rim { ... }` | `key, rim, rim2, pool, backdrop` |
| `night-warm` | `surface`, `lamp { az, el, intensity, color }` or a lamp in shot `lamp { at, aim, shade, ... }` (ENV.lamp), `moon { ... }` (cold window), `shafts .35` | `lamp, practical, moon, hemi, table, wall, floor, beams` |

Tune what it returns: `S.sun.intensity *= .8`. Shadow bias and normal bias follow `scale`
(0.0012 x scale), so small parts keep their contact shadows.

Every stage also returns `target` and three helpers:
- `S.aim(light, { az, el, dist })`: puts a light at that direction (degrees) around its target;
  omitted values keep the current ones. Call it in `F.animate` to move a light.
- `S.soften(light, radius)`: shadow softness in metres of source size (0 = hard). Replaces
  the stage's value; never call `F.softLight` on a stage light (it would stack and warn).
- `S.setGobo({ gobo, panes, pane, frame, blur, offset } | canvas, light = sun or moon)`: swap
  the pattern the sun throws (`window`, `blinds`, `leaves`, `arch`, `none`, or your canvas);
  the stage's beams follow.

Sun knobs on `gallery-day` and `tabletop-window`: `sun: { az, el, intensity, color, soft (m),
patch (m, the lit area), aim ([x, y, z] the patch centre), gobo, panes [2, 3], pane, frame,
blur, offset, slats, seed }`. A small `patch` with shade around it gives a sunlit rectangle on
the wall for contrast. `studio-dark` takes `key: { radius }`; `night-warm` `lamp: { soft }` and
`moon: { soft, gobo }`. `colour-studio` is a seamless cyclorama in `color` with a key
front-left, a rim back-right, a coloured bounce and a `halo` on the paper (`glow` 1 scales it);
it returns `key, rim, fill, hemi, halo, backdrop, steps` (`steps` 0 = no risers). Every stage
takes `metalCards` (1, see section 3).

The returned lights may be animated: set their intensity, colour or position in `F.animate`
(a sun that wanders, a lamp that dims for the TURN, a light sweep at the WOW). The soft-light
jitter saves and restores the position every subframe, so it stays soft while it moves.
Keep the change slow (over 1 s or more): a jump in a stage light reads as a cut.

```js
const S = ENV.stage(F, 'gallery-day', { scale: .6, sun: { patch: .8, gobo: 'blinds' } });
const I0 = S.sun.intensity;
S.soften(S.sun, .02);                                                     // crisp window edges
F.animate(t => {
  S.aim(S.sun, { az: lerp(-80, -66, s5(0, LEN, t)) });                    // the patch drifts across the wall
  S.sun.intensity = I0 * lerp(1, .55, s5(T_TURN - .6, T_TURN + .6, t) * (1 - s5(T_WOW, T_WOW + .8, t)));  // dims for the turn, back at the WOW
});
```
Every stage already has a low, wide horizon card in its reflections, so flat metal seen at a
low angle stays bright instead of going brown. `ENV.STAGE_NAMES` lists them.

```js
const S = ENV.stage(F, 'tabletop-window', { scale: .5, surface: 'walnut', cards: [{ az: 160, el: 20, w: 40, h: 8, k: 2 }] });
```

### ENV.lamp(F, opts): a practical lamp in shot

`ENV.lamp(F, { at, aim, shade 'dome', size .14, finish 'brass', shadeColor, color '#ffc78a',
intensity 8, angle (deg, from the shade), penumbra .75, soft (bulb radius), decay 0, shadow
true, on 1, glow 1 })` -> `{ group, light, bulb, shade, inner, setOn(k), aimAt(p), moveTo(p) }`.
The lamp head sits at `at` with its opening turned to `aim`; the spot light sits in the bulb and
aims at the same point, so moving or re-aiming the lamp moves both. `shade`: `dome | cone |
drum | none`; `finish`: `brass | lacquer | paper` or your own material; `on` a number or
`t => 0..1`. Add the arm, cord or stand yourself. `night-warm` with `lamp: { at, aim, ... }`
uses it for the stage lamp (the stage returns it as `practical`).

### ENV.studio(F, opts) -> `{ key, rim, fill, pool, backdrop }`

The lower-level studio the stages grew from. Prefer `stage('studio-dark')` unless you need a
knob below. New: `scale` (as in stages: key distance, radius, shadow fit, sweep size) and
`lights` / `cards` (extra reflection cards, same spec as `makeHDR` lights). Calling
`ENV.hdr()` after any setup REPLACES its reflections: add cards through `lights` / `cards`
instead.

| opt | default | meaning |
|---|---|---|
| `mood` | `'dark'` | `'dark'` product shot (charcoal sweep, two strip lights behind for edge lines) or `'light'` airy cream studio |
| `backdrop` | dark `'#26272b'`, light `'#e9e3d9'` | sweep colour; `null` or `''` = no sweep |
| `target` | `[0, .1, 0]` | what the lights aim at |
| `extent` | 1.2 | m, sizes the key's shadow range |
| `env` | 1 | reflection strength |
| `key` | `{ az: -40, el: 46, intensity: 1.9 (light 1.8), color: '#fff2e3', radius: .55, dist: 6, angle: 26 }` | soft spot key with shadows; `radius` = source size (shadow softness) |
| `rim` | `{ az: 155, el: 28, intensity: 1.6 (light .8), color: '#eef3ff' }` | back rim, no shadow |
| `fill` | `{ intensity: .14 (light .35), color: '#e9efff' }` | fill from `key.az + 110` |
| `pool` | `{ intensity: 4 (light 1.2), color: '#fff4e8', angle: 22, y: .7 }` | pool of light on the backdrop wall at height `y` |
| `strips` | true | the two strip lights in reflections |
| `back`, `curve` | -1.6, 1.2 | backdrop wall z and bend radius |

### ENV.windowLight(F, opts) -> `{ sun, fill, backdrop }`

Low sun through a window: gobo with mullions, long soft shadow, cool sky fill, window in
reflections. Opts: `target [0, .2, 0]`, `env 1`, `backdrop 'wall'` (`'wall' | 'sweep'`,
anything else = none), `wall '#5d5148'`, `floor '#3b2f27'`, `room '#2a221d'`, `back -1.6`,
`floorY 0`, `sun { az: -70, el: 18, intensity: 6, color: '#ffd7a8', soft: .16, dist: 9,
patch: 2.6 }` (`patch` = lit area width, m), `sky { intensity: 1, color: '#bcd0ff' }`,
`window { panes, frame .045, blur 7, offset [.09, .17], extra [] }` (`panes` is
`[3, 2]` in the gobo and `[2, 3]` in reflections when not given; `offset` moves the
window pattern in the beam; `extra` = more HDR light specs). The starter film uses it.

### ENV.night(F, opts) -> `{ lamp, moon, backdrop }`

`mood 'warm'` (one practical lamp, cold rim) or `'cold'` (moonlight key, moon casts
shadows). Opts: `target [0, .1, 0]`, `env .8`, `backdrop '#191b22'` (falsy = none),
`lamp { az: -30, el: 55, intensity: 9 (cold 2.2), color: '#ffb46e', soft: .18, dist: 4,
angle: 32 }`, `moon { az: 140, el: 30, intensity: 1.2 (cold 3.2), color: '#9db6ff', soft: .25 }`.

### ENV.sky(F, opts) -> `{ sun, dome, ground }`

Open sky dome + sun (golden hour at low `el`). Opts: `target [0, 0, 0]`, `extent 2`,
`env 1`, `top '#5d8fd6'`, `horizon '#dfe8f2'`, `ground '#6b6658'`, `exposure 1.2`,
`ground_plane true`, `groundColor '#8d8577'`, `sun { az: -40, el: 30, intensity: 4,
color: '#fff1dc', soft: .05 (x dist = disc radius), dist: 20 }`.

### Your own environment

`ENV.hdr(F, spec, intensity = 1)` sets a procedural panorama; `ENV.makeHDR(spec, W = 1024)`
returns the raw texture. `spec = { top: [colour, k], horizon: [colour, k], ground: [colour,
k], horizonWidth: 14, size: 1024, lights: [{ az, el, w, h, k, color, soft: 2, falloff: .35,
shape: 'rect' | 'disc' | 'window', panes: [2, 3], bar: 1.2, roll }] }` (angles and sizes
in degrees). It only lights reflections and image-based light: add real lights for shadows.

### Backdrops and grounding

- `ENV.sweep(F, { color '#d9d4cc', material null, width 12, front 6, back -1.6, curve 1.2,
  height 6, y 0, roughness .9 })`: seamless paper sweep (floor, bend, wall). Returns the mesh.
- `ENV.wallFloor(F, { wall '#d8cfc2', floor '#b9ab98', wallMaterial, floorMaterial, back
  -1.6, y 0, size 14 })` -> `{ wall, floor }`: a matte wall and floor (pass `floorMaterial:
  M.wood(...)` for a table-top world).
- `ENV.contactShadow(F, obj, { size .3, opacity .55, y 0, lift .25, stretch [1, 1], point,
  amount, angle })`: a soft dark pool on the surface under `obj`. It grows and fades as the
  object lifts (`1 + height / lift`). `point(t)` places it (e.g. the touching corner),
  `amount(t)` 0..1 fades it, `angle(t)` turns a stretched pool. Use one on every object that
  touches a surface; real shadows alone read as floating. A pool at a fixed or scripted spot
  needs no object: `ENV.contactShadow(F, null, { point: t => [x, 0, z], size: .1 })` (with
  `point` the pool always shows; fade it with `amount`).
- `ENV.caustic(F, obj, light, { on 'floor', y 0, size, strength .8, color '#fff6e6',
  pattern 'lens', dispersion .25, sharp .6, speed 0, phase 0, push .6, offset, seed 1, clip true,
  cone true })`: the focused light glass, liquid or ice throws. `on`: `'floor'`, `'wall'`, a
  mesh, or `{ point, normal }`; `pattern`: `lens` (a bright focused spot), `ripple` (a moving
  web, water), `prism` (rainbow edges, `dispersion`), `facets` (bright panes with focused edges,
  cut glass), or your own: a canvas / texture (RGB light, centred) or a function
  `(x, y) => v | [r, g, b]` over -1..1. Soft rim always; `clip` keeps it on the receiving mesh's
  bounds, `cone` inside a spot's cone and its gobo. `size`, `strength` and `phase` take a number or
  `t => value` (a caustic that blooms as the bottle fills). `offset: [x, y, z]` nudges it;
  wall caustics need it tuned by eye. Returns the mesh (`.uniforms`). A flat object lying ON
  the floor puts a floor spot under itself: lift its pivot or use `offset`. More in
  `references/look.md` "Caustics".
- `ENV.beams(F, spotLight, { box: [[x0, y0, z0], [x1, y1, z1]], density .5, color, dust .6,
  penumbra .2, scale 1, fade })`: light shafts in the air through the spot's gobo (window), marched
  and jittered per subframe, thinner near the floor. Keep them faint: air, not fog. The
  `gallery-day` and `night-warm` stages already have them (`shafts`).
- `ENV.haze(F, { color '#d9d4cc', density .02 })`: exponential fog, capped at 0.08.
  Use it only for depth in a deep set (many metres). Do NOT use it on a tabletop or product
  shot, on dark sets (it greys the blacks), or above about 0.04 (milky). Most films need none.

## 5. Camera

A camera state (every key optional except a target):

| key | default | meaning |
|---|---|---|
| `target` | `[0, 0, 0]` | aim point, m |
| `az`, `el`, `roll` | 0 | degrees: round to the right, above, tilt of the horizon |
| `dist` | 3 | metres from the target |
| `pos` | | `[x, y, z]` eye position; when set, `az` / `el` / `dist` are ignored |
| `mm` | 50 | focal length, 35 mm equivalent on the frame diagonal |
| `fstop` | 0 | aperture; 0 = everything sharp. Pick it from the distance (table below), never from a habit |
| `focus` | `dist` | focus distance, m |
| `shift` | `[0, 0]` | output px: the aim sits this far right of / above the frame centre (`[0, -70]` puts it 70 px low) |

`cameraPath(keys)`: `[{ t, hold?, ...state }]` -> `t => state`. Each value is its own
monotone Hermite track; a value missing in a key is taken from the key before (or the first
key that has it). `hold: 1` makes every value rest at that key (ease in and out). Angles
interpolate as plain numbers (from 350 to 10 goes the long way: write -10). Use either
`pos` keys or orbit keys in one path, not both. Once any key sets `focus`, all keys have one.

`handheld(state, t, amount = 1, seed = 7)`: slow drifts of az / el / roll / dist (amount 1
= about a third of a degree). Fade it to 0 on the END hold.

Lens and focus: focal px = `mm x diagonal / 43.27`; lens radius = `mm / 1000 / (2 x fstop)`
m. Keep `focus` on the active subject (ease it during rack pulls); DOF shows only with more
than one subframe (none in `preview` at `--sub 1`).

Depth of field shrinks with the square of the distance. The depth that stays phone-sharp (blur
under 4 px on a 1440 px wide frame) is about `+- 0.03 x fstop x focus^2 x (50 / mm)^2` metres.
At 0.3 m and 50 mm, f/4 keeps only +- 1 cm sharp: a card tilted away from the camera blurs over
half its face. Tabletop work needs f/8-16; f/4 is for subjects a metre away. Full table:
`references/camera.md`, "Depth of field".

Subframes and shutter. A rendered frame is `n` subframes accumulated in linear light. Each
subframe re-poses the world at `t + ((k + 0.5) / n - 0.5) x shutter / fps` (centred on the
frame), jitters the pixel (anti-aliasing), the eye over the aperture (DOF) and every
`softLight` over its disc (soft shadows). With `n >= 4` a depth-aware blur also fills the
aperture between samples. `n = 1` is a plain render (no blur, no DOF, hard shadows).

| setting | where | typical |
|---|---|---|
| object shutter | film.json `shutter` | 0.4-0.5 (0.5 = 180 degrees) |
| camera shutter | your `F.camera` function | 0.4 x object shutter (the skeleton's `tq` lines) |
| subframes | film.json `render.sub`; `still --n`, `stills --n`, `preview --sub`, `time --sub`, `final --sub` | 16 final, 3-4 stills, 1 preview |
| render scale | film.json `render.res`; `--res` | 1.5x final (supersampled, then Lanczos to output size), half for previews |

The engine has one shutter; the camera shutter is done by squeezing the camera's time
around the frame (`tc + (t - tc) x 0.4`) as in the skeleton.

Cuts. A cut is a switch between camera paths. Choose the path by the frame's CENTRE time `tc`,
never by the subframe time, so the subframes of one frame never straddle the cut (that would
blend two shots into one ghosted frame). Put the cut half way between two frame centres so no
float rounding can move it:

```js
const T_CUT = (Math.round(2.6 * FPS) - .5) / FPS;           // between two frames
const shotA = cameraPath([...]), shotB = cameraPath([...]);  // each path keyed in film time
F.camera(t => {
  const tc = Math.round(t * FPS) / FPS, tq = tc + (t - tc) * .4;   // frame centre, camera shutter 0.4
  return tc < T_CUT ? shotA(tq) : shotB(tq);                       // decided per frame, not per subframe
});
```

The objects keep their own (full) shutter, so motion blur stays continuous across the cut.
The gate lists the cut frame as a frame-step outlier (a warning, expected for intended cuts).

## 6. Timeline, staging and clearance

- The film is a pure function of `t`. No `Math.random`, `Date`, `performance.now` or
  values carried from the previous frame: subframes and chunks render out of order. Seeded
  variation: `hsh(i, seed)`; organic drift: `noise1(t * speed, seed)`.
- Put every beat time in named constants at the top (`T_LAND`, `T_WOW`, `T_END`) and derive
  picture, camera, overlay and cues from them. Derive the action from `LEN` when the film
  length may change (`const TF = Math.max(3, LEN - 4.2)` in the starter film).
- A beat = an eased 0..1 progress: `const k = s5(T_A, T_A + .6, t)`; place with
  `lerp(from, to, k)`; overlapping beats are sums of such terms. Settle with `spring(t - T)`
  or `backOut`; fade in and out with `bump`; sequences of values with `track`.
- Physics that needs integration: integrate once at build time into a table with a fixed
  step and look it up by `t` (the starter film's spin and roll do this).
- Contact by construction: pose an object about its touching point (pivot at the tip, the
  edge, the corner) so it cannot sink, rather than correcting afterwards.

Clearance checks run at the main time of every rendered frame (after the pose) and fill
`window.CONFLICTS` with `{ t, f, name, msg }` (one per check and frame, at most 2000).
`keepAbove` samples up to about 3000 vertices per mesh (it ignores `InstancedMesh`
instances: use `addCheck` for those). `keepApart` uses bounding spheres, so it is cautious
for long thin objects: give `ra` / `rb`, or write an `addCheck` with the real distance.
`keepAbove` compares WORLD y, so a part resting on a tilted or moving group (a keyboard deck
at its typing angle, a lid) is checked against the wrong floor: test it in the group's space.
`still`, `stills` and `preview` print conflicts; `final` writes `out/conflicts.json`;
`check` fails when it is not empty. Empty CONFLICTS means nothing sank below a floor or
touched what it must not; it does not prove there is no other intersection, so register
every moving part.

```js
F.keepApart(cardA, cardB, { gap: .002, name: 'cards apart' });
// a key on a tilted deck: lowest point in the deck's own space must stay above its top (y = 0 there)
const v = new THREE.Vector3();
F.addCheck('key above deck', t => { key.updateWorldMatrix(true, false); v.set(0, -KEY_H / 2, 0).applyMatrix4(key.matrixWorld); deck.worldToLocal(v);
  return v.y < -.0005 ? `key ${(v.y * 1000).toFixed(2)} mm into the deck` : null; });
F.addCheck('lid closed after 3 s', t => t > 3 && lid.rotation.x > .01 ? 'lid open ' + lid.rotation.x.toFixed(3) : null);
```

## 7. Overlay and text

`F.overlay((X, t, F) => { ... })` draws on a transparent 2D canvas in OUTPUT pixels
(`F.W1 x F.H1`, the engine scales it to the render size), cleared every frame and drawn once
per frame at the frame's time (no motion blur: animate text by fading and small moves). It
is laid over the image after tone mapping, so colours are exact sRGB; grain goes on top.

- `T(X, 'Name', x, y, font(600, 64), '#f3efe8', 'center')`; `X.globalAlpha` for fades.
- `wrap(X, s, maxW)` with `X.font` set, `fitPx(...)` to shrink a long name to fit,
  `inkBox(X, s, f)` to measure ascent and descent so list rows never touch.
- Labels that follow a 3D object: `const [x, y, z] = F.project(obj.getWorldPosition(new
  THREE.Vector3()), t); if (z > 0) T(X, label, x, y - 40, ...)`. For moving cameras the
  label tracks the frame-centre camera.
- Text printed on objects (faces, cards, screens): draw on `mkC` canvases, `canvasTex`, set
  as `material.map`; sizes in canvas px, judge them on screen.
- Fonts: the stacks fall back to system fonts, which differ per OS. For identical output
  ship `.woff2` files in the project and `await loadFonts([...])` BEFORE drawing any canvas
  (`start()` only waits for fonts that are already requested).

Phone text sizes (cap height on a 1440 px wide frame; scale by frame width, 1920 px: x1.33,
1080 px: x0.75): item name >= 60 px, one-line function >= 24 px, header label >= 34 px, text
inside a demo >= 18 px on screen, END list names 28-32 px, END list lines 20-22 px, strokes
>= 2 px; safe margin 64 px. Details in `references/items.md`.

## 8. Sound cues

`F.cue(t, kind, { gain, pan, note, dur, ... })` before `start()`. `glint.py events` saves
them to `out/audio/events.json`, `glint.py sound` builds the score around them. Kinds (see
`sound/README.md` for the sound of each):

`ting chime musicbox bell piano mallet pluck sub kick brush snare shaker tick tock clock
impact hit clink click whoosh swish cloth riser swell crackle frost creak room`

| field | meaning |
|---|---|
| `t` | seconds; the sound's anchor lands exactly here. Hits (attack anchor): contact + 1 frame, `T_HIT + 1 / FPS`. Passes (`whoosh`, `swish`, `cloth`: peak anchor): the moment of closest pass. `riser`, `swell` (end anchor): the moment they lead into. `crackle`, `frost`, `creak`, `room` (start anchor): when it starts |
| `gain` / `db` | linear level (1 = the kind's default) or dB |
| `pan` | -1 left .. 1 right: `F.project(p, t)[0] / F.W1 * 2 - 1` |
| `note` | MIDI number or name (`'D5'`); pitched kinds without one get a chord tone, repeats within 2 s climb |
| `dur` | length for whoosh, swish, creak, crackle, riser, swell, room |
| `vel`, `seed` | strike hardness 0..1 (0.8), variation |
| extras | `speed` (whoosh 0.3..2.5), `peak`, `pan_from` / `pan_to`, `hard` (impact), `notes` (swell chord), `duck` (dB the music dips) |

One cue per visible action, from the same constants as the picture. Music sections live in
film.json `music.sections` (`hook`, `build`, `lift`, `wow`, `end`), not in cues. The beat grid
is `music.offset + k x 60 / bpm`: set `offset` (seconds) so the hook's landing at 0.3-0.5 s sits
on beat 1, and derive later landings from the same grid
(`const beat = k => (F.cfg.music.offset || 0) + k * 60 / F.cfg.music.bpm`).

Warning: a picture that reads `F.cfg.music` moves when `bpm` or `offset` change. Set them
BEFORE the first stills you judge (the template's defaults are not your film's), and know
that they then belong to the picture: `final` detects `.music` or `beat(` in your film's own
html / js and adds `bpm offset meter sections` to the chunk hash (it says so in its first
line), so changing them later needs `final --fresh`. Films that do not read `music` keep the
music free to change while the final renders.

Tuning cues after the final: put sound-only edits in `cues.json` next to film.json. The page
never reads it and the chunk hash skips it, so the chunks stay valid. `events` stores the
page's cues in `out/audio/events_page.json` and writes `events.json` = page cues + edits;
`sound` re-applies `cues.json` on every run without booting the page.

```json
{ "gain":  { "tock": 1.6, "clink@2.40": 0.7 },
  "shift": { "whoosh": -0.04 },
  "drop":  [ "tick@3.10" ],
  "add":   [ { "t": 5.2, "kind": "chime", "gain": 0.6, "note": "A5" } ] }
```

`kind` matches every cue of that kind, `kind@2.40` the one nearest 2.40 s (within 0.06 s);
a key that matches nothing prints a warning. Move picture-synced cues in film.html instead
(they must stay on the picture's numbers); `cues.json` is for level, small nudges and extras.

## 9. Performance

Measured on a mid-range desktop GPU (RTX 4060 Ti class), 4:5, 16 subframes:

| scene | 1x (1440 x 1800) | 1.5x (2160 x 2700) |
|---|---|---|
| card on a dark studio sweep (the skeleton) | 0.41 s/frame (GPU 0.03, read-back 0.38) | 0.93 s/frame |
| 16 presets incl. glass and ice | 0.53 s/frame (GPU 0.07) | 1.02 s/frame (GPU 0.11) |
| test films: armillary loop / keyboard launch / sea-glass list | | 0.94 / 1.2-1.5 / 1.7 s/frame |
| preview, `--res half --sub 1` | 0.1-0.2 s/frame (more with many canvas textures) | |

A 30 s film (1800 frames) at 1.5x is 30-50 minutes. Read-back of the big frame dominates on
light scenes. Run `glint.py time` before every final: it reads `render.res` and `render.sub`
from film.json, renders a spread of frames once first (so a material that first appears late
does not put its shader compile into the timing) and prints minutes for the whole final.

Speed tips for the work loop:
- Every command boots the page once (about 5-15 s: modules, build, shader compile). Batch:
  `glint.py stills 0.5,2,4.2,7` renders all times in one boot; 4 separate `still` calls pay
  the boot 4 times.
- `stills` at `--res half --n 4` for layout and timing; `still T --n 16 --res 1x` only for a
  look judgement; never judge DOF or motion blur in a `--sub 1` preview.
- `preview --from 20 --to 24` renders only the part you are fixing.
- `sheet --from 20 --to 23 --fps 10` reads frames from the newest video (preview or final)
  when it is newer than film.html, so a WOW sheet costs seconds, not a render.
- Debug switches without editing film.html: `still 3 --query hide=water` and in the page
  `const Q = new URLSearchParams(location.search); if (Q.get('hide') === 'water') water.visible = false;`
  (`final` never passes a query, so a forgotten switch cannot reach the final).

What costs GPU time (paid once per subframe, so x16 in the final):
- Transmission (`glass`, `frostedGlass`, `ice`): three.js renders the scene again into a
  transmission buffer. Keep see-through objects few; `ice` also marches 22 steps per pixel.
- Shadow maps: every shadow-casting light redraws every casting mesh each subframe (map size
  grows with render scale, 1024-4096). Do not set `castShadow` on the backdrop, far props or
  tiny details; prefer one key with shadows and fills without.
- Draw calls: hundreds of separate meshes slow every pass. Use `THREE.InstancedMesh` for
  repeats (tiles, beads, cards; per-instance matrices in `animate`) or merge static parts
  with `BufferGeometryUtils.mergeGeometries`. Share materials between identical parts.
- Geometry density: a 192-segment lathe is fine; millions of triangles are not.
- DOF gather (12 taps, only when `fstop > 0` and `n >= 4`) and bloom are cheap.
- CPU per subframe: everything in `animate`. Precompute tables at build time; do not
  allocate new vectors per call in hot loops.

Final renders are resumable. `glint.py final` renders chunks (`render.chunks`, else one per
600 frames) as lossless FFV1 files `c_00000.mkv` in `--chunks DIR` (default `out/chunks`;
put it on a big disk; `--nchunks` overrides the count), one fresh browser per chunk, 3 retries. Run the same command again
after a crash and it skips finished chunks. `glint_chunks.json` stores a hash of the
project's html / js / json / glsl / image / model / font files (outside `out/`, without
`cues.json`) and the settings. Of film.json only the picture keys count (`width height fps
frames shutter loop render`, plus `music` bpm / offset / meter / sections when your film reads
them, section 8), so you can change the music and `cues.json` while the final renders
(final || sound). Cue gains written in film.html ARE picture code: tune levels in `cues.json`. After any
picture change it refuses to mix versions until you pass `--fresh`. Then
`glint.py encode --chunks DIR`. Each chunk renders a spread of frames once before its first
frame, so late materials never stall the middle of a chunk. Progress prints every 20 frames
with s/frame, frames left and the clock time it should end. `time` warns when the GPU is
already busy (another render, a game): its estimate is then for a shared GPU.

## 10. Troubleshooting

| symptom | cause and fix |
|---|---|
| `no GPU WebGL2 found` / `software WebGL (SwiftShader)` | Chromium fell back to a CPU renderer. Update the GPU driver; run `glint.py doctor` to see which switch worked. Finals refuse software WebGL; `--allow-cpu` allows slow previews and stills |
| GPU switches tried | Windows: ANGLE D3D11, then ANGLE GL. macOS: ANGLE Metal, then GL. Linux: ANGLE Vulkan, then ANGLE GL, then EGL (headless servers need Mesa / Vulkan drivers; `llvmpipe` = software) |
| `the film page failed before READY` | printed at once with the error text and line: a JS error in film.html, a missing import name, `film.json` invalid, a 404 on a module path (import map) |
| `did not get READY in 300 s and threw no error` | `await F.start()` missing or never reached; an await that never resolves (font, texture, model, a Promise without resolve); an endless loop; or a really heavy build: `--timeout 900`. The message names the last engine stage reached |
| `ffmpeg` not found in a terminal | the CLI uses the ffmpeg bundled with `imageio-ffmpeg`, which is usually not on PATH: run it as `glint.py ffmpeg <args>` |
| a soft light shows as 4-6 separate hot spots on water, glass or gloss | `F.softLight` stacked on a light that a stage or ENV setup already made soft (older engines moved it twice per subframe). Remove your call (to change a stage light's softness use `S.soften(light, radius)`); mirror-like surfaces show the light at every subframe position, so a big radius on a mirror reads as a ring of dots: keep the radius small or roughen the surface slightly |
| black frame or black patches | a NaN in a shader spreads through bloom: geometry without normals (`computeVertexNormals()`), a UV preset (`satin`, brushed metals, maps) on geometry without UVs, a zero-size scale. Also: the camera inside an object, `pos` equal to `target`, a set beyond `F.far` (200 m) or nearer than `F.near` (0.02 m) |
| grey, flat blacks | haze on or exposure too high: remove `ENV.haze`, lower `exposure` in `setLook` |
| text looks different between machines | system font fallback: ship fonts and `loadFonts` before drawing |
| printed texture blurry or shimmering | canvas too small for its screen size (aim for about 1 canvas px per output px); keep `aniso` 8 |
| conflicts in the gate | `out/conflicts.json` lists name, time and frame: fix the staging, not the check |
| chunks refused | the film or settings changed since they were rendered: `final --fresh` |
| port or server errors | the CLI serves the project on 127.0.0.1 on a free port picked by the OS, so ports never clash; nothing is exposed to the network. A project without its own `engine/` folder is served the skill's engine |
| out of GPU memory at 2x | use 1.5x; 2x float buffers at 2880 x 3600 are large |
