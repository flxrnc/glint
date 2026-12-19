# Idea: one crafted hero object that carries the content

Read this before you write a single line of scene code. Most weak films are weak at the idea,
and no amount of lighting or polish saves them later.

## The one rule

A film is ONE crafted, physical hero object that carries the content by itself.

- The object is the carousel, the stage and the ending. There is no themed world around it.
- The content (items, product, message) lives ON or IN the object: its faces, pages,
  cards, tiles, screens, folds, layers.
- The object is made of a real material that transforms by itself (the material WOW).
- The object fills 55-70 % of the frame height in most shots. Never a tiny diorama.

Good shapes of this idea (patterns, do not copy them literally):

| Hero object | How items appear | WOW | End |
|---|---|---|---|
| A deck of black and gold cards | each flourish lands a new card face | a rosette of cards turning | cards dealt into a list |
| One endless satin ribbon | screens ride along the ribbon | the ribbon ties itself into a knot | the strands slide apart into rows |
| A glossy black glass puzzle cube | each twist lands a lit face | the cube explodes into floating cubelets | the cube unfolds into a flat net = list |
| A hanging brass mobile of glass cards | each card drops onto a wire | the whole mobile spins, tiers at own speeds | all cards turn to camera = list |
| A paper flipbook | riffled pages bring each drawing to life | every drawn object alive together | the book's own last page = list |
| A colouring book | crayon fills, the drawing peels up in 3D | the whole page alive | the back page holds the list |

## Material WOW

Every pitch must name (a) the transforming material and (b) the scale reveal.

Materials that transform by themselves and read instantly:
- ink blooming in water, watercolour bleeding into wet paper
- neon gas filling glass tubes, light running through fibre
- a pencil sketch turning into full colour, line art growing into 3D relief
- washi paper folding itself, pop-up paper standing up
- molten glass or metal cooling and changing colour
- gold leaf laid square by square and burnished
- bricks, tiles or cubes building a shape, then the shape turning
- frost crystals growing across a pane, ice clearing to show what is inside

The scale reveal: the camera pulls back (or the object opens up) and the viewer sees that all
the small moments were parts of one big beautiful thing. That is the WOW.

Reject ideas that are only "an object plus panels/plaques next to it". A plain object with
labels has no spectacle.

## Familiar objects beat metaphors

Each item is shown as a FAMILIAR thing that says its function: a TV or phone playing a video,
a film reel, a browser window, a house with a check mark, a printed page, a camera.
Metaphor creatures (a whale for a video model, a fox for an avatar tool) make viewers ask
"what is going on" and they scroll away.

Bright, warm, simple beats ambitious and dark. A sunlit wall, a warm desk, a pearl studio,
a soft grey sweep. Night, fog and travelling open worlds read as murk on a phone.

## The hook: something already happening at frame 0

- Frame 0 is mid-action: a card already falling, a cube already mid-twist, ink already
  blooming. Never a still establishing shot, never a fade from black.
- Frame 0 as a still image must sell the film. It is also the thumbnail on many players.
- The first payoff (a catch, a click, a reveal) lands by 0.25-0.5 s, with a clear sound hit.
- The title or label is readable in frame 0 if the film has one.
- The hook is not a cut-out piece of the ending. A film that opens on its ending feels like
  a loop glitch or a trailer, not a film.

## Design it so clipping is impossible

Do not plan to "fix intersections later". Each one costs a round. Choose staging that rules
clipping out by construction, and say how in the brief:

- Fixed grid and slot table: every item has a fixed slot; slots are farther apart than the
  item size plus a margin.
- Rigid trees: a mobile, an arm, a ribbon path is one rigid structure with a known envelope.
  Give each tier or layer its own height band so tiers can never touch whatever they do.
- No physics, no free simulation. Motion is closed-form (springs with known damping, ballistic
  arcs to precomputed landing slots, eased rotations).
- Arrivals start OUTSIDE the frame (or behind the hero, or folded flat), never hanging in view
  above their slot: a closed-form drop that starts in frame shows the item hovering still
  before it falls. Check the first frame of every arrival in a still.
- Nothing is carried or held. Hands holding cards always pass through the card.
- Merge by dissolve or cross-fade, never by pushing meshes into each other.
- 2D overlays (captions, header) live in reserved screen areas the 3D never enters.
- Register every moving part's bounds with the engine's clearance check so `window.CONFLICTS`
  lists any contact. The gate (`glint.py check`) fails if CONFLICTS is not empty.
- Avoid small props that open, pour or contain things (lids, jars, bottles being filled).

## Pitch three, then choose

Always write three different pitches, then pick one. A pitch is 6-10 lines:

1. Name (one plain word: Cube, Ribbon, Mobile, Flipbook).
2. Hero object and its material.
3. How each item appears (the repeated mechanism, with 3-5 variations of it).
4. Hook: what is happening at frame 0.
5. WOW: the material transformation plus the scale reveal.
6. END: the in-world object that becomes the list or the title, reached in one camera move.
7. Why clipping cannot happen.
8. Look in one line (light, palette, surface).
9. Sound in one line (style, signature sound of the object).

Score each pitch 1-5 on: hook at frame 0, material WOW, readability of items on a phone,
difference from your last films, safety against clipping, cost to build. Pick the highest.
If two tie, pick the one whose frame 0 is the better still.

Make the three pitches truly different (different material, different mechanism, different
light). Three variations of "cards on a table" is one pitch.

## Emotion

A film must make people feel something: a smile, a moment of "oh", a tiny ache. Beauty alone
is not enough.
- Stakes: the object must achieve something (balance, complete, survive, fit).
- A quiet beat before the WOW: one moment that slows down and breathes.
- A warm payoff: the thing becomes whole.
- When the film parodies a real interface, recreate it faithfully in canvas. A fake-looking UI
  kills the joke. Use a look-alike icon, never a real trademark logo.

## Figures, if you need any

Avoid characters unless the idea needs one. If it does:
- Collectible designer-toy look: small dot eyes, a tiny closed smile, simple solid shapes,
  visible joints, no eyelashes, soft vinyl or wood.
- Never big shiny anime eyes, open smiles and smooth AI skin.
- A "child's drawing" must look truly hand-made: wobbly crayon, gaps, wrong proportions.
  A filter over a 3D render is not a drawing.

## Ban list

Never in a film made with this skill:
- Containers that shrink the content into a diorama: snow globes, rooms behind doors,
  stickers, figurines on a music box, bubbles with demos inside.
- Plaques, paper tags, brass name plates, UI chips stuck into a 3D world. The name is
  lettered in the medium itself or set as a clean caption in reserved screen space.
- Toy or clip-art look: cone trees, lollipop trees, box houses, checker lawns, rubber ducks,
  flat sticker icons, bare primitives (plain spheres, cubes, cylinders as "props").
- AI-anime faces and generic AI-art characters.
- Generic glowing orbs, energy balls, lens-flare spam, sci-fi HUDs.
- Purple or violet gradients, neon-on-black "AI" aesthetic.
- Beige or milky haze over everything; fog that means nothing.
- Decorative particles: confetti, floating sparkles, dust that is not lit by a real beam.
- Eyebrow labels (a small all-caps word above a headline).
- Uppercase monospace text as decoration.
- 01 / 02 / 03 step counters as design elements (an index on a list is fine).
- Em dashes in on-screen copy. Use a colon, a comma or a new line.
- A slogan line under the final list ("20 tools. Try every one."). One calm pointer line
  ("All 15 links are in the post") is the maximum.
- Logos of other companies, real people, copyrighted characters or footage.

## Repeating yourself

If you make a series, keep a short list of past heroes, mechanisms, WOWs and item demos.
A new film must differ in hero, material and light from the last 5. Viewers who follow you
must expect a new WOW every time.

## Check before you move on

- [ ] Exactly one hero object, made of a named physical material.
- [ ] The material transforms by itself, and the WOW is a scale reveal of that transformation.
- [ ] Items appear as familiar things that say their function.
- [ ] Frame 0 is mid-action and works as a still; first payoff by 0.5 s.
- [ ] The END is part of the object, reached without a cut.
- [ ] The brief states in one paragraph why clipping cannot happen.
- [ ] Three pitches were written and scored; the chosen one is the best still at frame 0.
- [ ] Nothing from the ban list appears anywhere in the plan.
- [ ] There is one quiet beat and one warm payoff.
