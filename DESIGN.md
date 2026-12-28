# How Wild works

A garden of potted plants that lives on the desktop. Pots stand along the bottom of the screen, on the wallpaper. Each
plant grows from one seed by rule, in real time, for as long as it is kept. No plant has ever existed before and none can
be drawn in advance, including by the people who wrote the rules.

What it is for: something fractal and evolving that changes with how it is looked after, that can be tended and sprayed
with water, that gets more unique and complex as it lives. **Beauty is the main factor.**

## The rules (all taken from real botany)

1. **All is leaf.** There is one kind of organ. Leaf, bract, sepal, petal, stamen are the same surface at different
   settings of the same continuous genes, read further along a "fate" axis (0 leaf .. 1 petal .. beyond, stamen).
   So anything between a leaf and a petal is also a valid, beautiful thing, and mutations can land there.
2. **Next one goes where there's room.** A growing tip (meristem) lays organs one at a time, turning by its angle gene:
   usually near 137.508, sometimes 99.502, 151.136, 77.955, 90 crossed, 180 two-ranked, or slightly *off* golden, which
   makes slow visible spiral arms. Internode length decides rosette or stem.
3. **Internal weather.** Each tip carries a small gene network (6 to 8 genes switching each other on and off, random
   weights from the genome) that takes one step each time an organ is laid. Its outputs nudge size, internode, curl,
   colour, branching and fate. This makes rhythms nobody chose: bands, surges, rings of colour, flowers in waves.
4. **Sports.** Every tip has its own copy of the genome. When a bud forms, a gene may change: usually slightly, rarely
   a lot. Everything grown from that bud inherits it. (Real: pink grapefruit and nectarines began as one odd branch.)
   So one old plant becomes many relatives on one trunk, and its history can be read in its body.
5. **Light decides.** Tips share the plant's energy. Those that catch light grow and branch, shaded ones stall.
   So the sports on a plant compete, and the plant evolves toward its place on the shelf.
6. **The stammer.** A tip that turns to flowering can fail and go back to being a shoot, whose tip tries again, over and
   over. That is really how cauliflower and Romanesco get their fractal shape. A gene sets how often. Low: clean flowers.
   Middle: flowers with flowers inside them, spires of spires. High: living fractals. A leaf can stammer too, into
   leaflets of leaflets (ferns).
7. **Colour is pigment, not paint.** Chlorophyll (green), carotenoid (yellow to orange), anthocyanin (red to purple to blue
   by acidity), betalain (magenta), each laid down in its own pattern: along veins, edge, tip, base, underside, spots, flecks,
   stripes, sectors. Mix them subtractively. Add wax bloom (the powdery blue-white coat on succulents), hairs, gloss,
   thin-film iridescence (rare and slight), and translucency (light through a thin petal is the best thing in the world).
8. **It can't be killed.** Dry or crowded plants stop, tighten and turn stress colours (real succulents go coral and violet).
   Old leaves dry and drop. Scars stay. Water brings growth back.
9. **Handling.** Pinch a tip and side buds wake. Take a cutting from a sport and that sport gets its own pot. Carry pollen from
   one flower to another plant and the seed mixes both. Misting feeds and leaves beads that catch light.

10. **Hearing.** Sound comes in through the pot and travels up the stem, so every beat arrives at the lowest leaf first and the top flower
   last. Every organ is a little spring with its own natural pitch: long heavy leaves answer bass, small stiff ones answer high notes, stamens
   shiver at hats. So the spectrum is spread over the plant by its own anatomy, and nobody assigned it. Hearing genes shift that pitch and choose
   how the organ answers: sway, flutter, open and close, a blush of pigment running along the veins, or (rare) a soft living light. They mutate
   like any other gene, so a sport can hear differently from the branch beside it. Over months sound also shapes growth (real: plants that are
   shaken grow shorter and stouter), so a plant raised on heavy bass ends up built differently from one raised on quiet music.
   Default strength is gentle: it lives on a desktop all day. With no sound there is only a breath of air.
   How strongly they dance is a setting, see "Music" below. The everyday strength never changes.

Limits keep it bounded: at most about 4000 living organs per plant. Old plants thicken and keep replacing organs instead of
growing without end, and the whole plant is scaled to stay in frame.

## Time

`age` is in plant days. Day 0 is a seed. By day 3 it is a perfect little seedling. By 20 it has its character. Around 40 to 60 it
first flowers, if it is a flowering kind. By 120 it is a proud plant with a few sports. By 400 it is a wonder.
Growth is **append-only**: every node and organ has `born` and maybe `died`, and how it looks at time t is a pure function of
(record, t). So any plant can be shown at any age and its whole life replayed as a time-lapse.

**Growing in one movement** (`stage/flow.js`): a build is a still picture of one day. What is shown lies between two of them, and every
part moves from where it is now to where the next build has it, at every pace, also backwards. It ends exactly on the build. The light
on a moving plant follows with four of its sixteen sky maps in every picture. A dry leaf or petal comes loose, drifts down and lies on
the soil for a while; what is cut off falls. All of that is only shown, never written down: a plant looks the same tomorrow whether
somebody watched or not. A stem that has died stays until its last leaf has let go (`_ghost`), what is cut parts at the very joint that was cut (`snip`), and a leaf too
small to fall just shrinks away (`fade`). A plant at rest costs what it did before (13 pictures a second).

## Technical contract

- Plain ES modules, no build step, no network, three.js 0.188 from `vendor/three` (import map in `index.html`).
- All randomness from a seeded generator. Same seed and same events give the same plant.
- **Growth** is plain JS with no three.js in it (`plant.js`), so it can run in Node and be tested.
- **Organs are drawn by one instanced grid.** Every organ's parameters sit in a float DataTexture, fetched with `texelFetch` by
  organ index, and one GLSL function `organPlace` (`stage/gl/leaf.js`, `petal.js`) makes the surface. Water beads are
  a second instanced draw that stores (organ index, u, v, size) and calls the same function, so drops sit exactly on moving leaves.
  A drop lives on a **face**: the organ's number, half a number more for its underside, and one face for the wall of the pot, whose radius
  is read from the mesh that is drawn. Mist lands on the face it is seen to meet; bare clay drinks it.
- Works over a **transparent** background: the real thing is drawn straight onto the wallpaper, which can be bright or dark. No look
  that needs a dark backdrop to work. Premultiplied alpha.
- Budget: one plant at day 400, 1440p close view, under 4 ms on a fast graphics card. Desk size, many times less.

### Laptops and display recovery

Windows chooses the adapter. On battery the desktop asks for a low-power context at startup.
`stage/power.js` also listens for changes while Wild runs. Battery power, known smaller chips or
four seconds of sustained trouble during motion cut the work on the desktop. After trouble, full painting is
tried again ten minutes later, then after twice as long each time, since another program may have been busy. Moving plants aim for
at most 30 frames per second. A still pot can reuse its picture on alternate ticks. At high display
scales each desk picture uses up to 1.25 pixels per logical pixel. The clock, plant record, sound
strength, final screen, close look and pictures keep their usual settings.

`stage/graphics.js` watches for a missing or lost graphics context. Wild saves what it can, pauses
drawing and allows five seconds for a recovery. One automatic reload is allowed per minute.
When that fails, the desktop app can offer a fresh try even if its window is still invisible.
SwiftShader took over half a second for a single desk picture, so the live app offers help before
it starts a garden on that renderer. The name of the adapter is only used locally.

## What it must look like

Two views matter. **Desk**: the whole plant and pot about 300 to 420 px tall, must read as a gorgeous little object with a clear silhouette.
**Close**: a macro photograph. Shallow depth of field, light coming through petals, crisp veins, wax, dew.

Reference points: Karl Blossfeldt's plates, the Blaschka glass flowers, macro photographs of echeveria, Aloe polyphylla, haworthia,
passionflower, columbine, hellebore, fern crosiers, cherry on old wood, Romanesco. Not a game asset, not low-poly, not plastic, not neon.

Things that kill it: leaves that are flat cards; everything the same size; random colours; pure saturated green; petals that intersect in a mess;
stems like pipes; leaves floating off the stem; grey muddy shading; glow used to hide weak form; a pot that looks like a cylinder; symmetry
with no life in it, or noise with no order in it.

## Evolution

Plants saved with `v: 1` came from `genes.js`: about a hundred genes and a small network that steered five moods and whose wiring never changed. From `v: 2` on
(`stage/evolve.js`) a genome also carries other looks it could have (`alts`) and a network that decides where and when each of them shows. Twelve things a tip can feel go in
(`SIGNALS`: its age, its rank, light, flowering, its own slow inner tides, drought, bass, treble, moon, touch). What comes out pushes the organ along `AXES`. The wiring itself drifts, genes are
copied and take on new work, links form and break. So there is no list of what a plant may become.

- **Beauty is guarded, not chosen.** Every axis is a direction in which a plant may go and still be a good plant. `rehearse()` grows forty organs of a new genome in the head and `lively()` asks whether they
  show an order the eye can follow: frozen networks are dull, trembling ones are noise. `grace` and `mend` keep colours and proportions together.
- **The same care does not make everyone's plants alike.** A line's own genes decide what music, light or drought does to it (`moods`). Measured with 48 seeds: how much two plants change in the *same* direction
  under loud music went from 0.86 to 0.03.
- **Old plants wake.** A `v: 1` plant gets a `wake` event the first time this version sees it. Everything it has grown stays, to the last leaf, and what grows from that day on follows the new rules.
- A new seed is chosen so that it is unlike every plant already in the garden (`life/garden.js`).

**Room** (`stage/room.js`): a new leaf of a `v: 2` plant feels where the leaves around it will lie, and lifts, flattens or turns until it passes over or beside them. If a tip is so full that nothing helps, the leaf is not made.
The leaflets of a fern lie like roof tiles: each is a little rolled about its midrib, with its forward edge over the next one.
A whole compound leaf is made only where it finds room (`fits`); one that finds none is taken back as if it had never been tried (`unmake`). A flower stalk that grows up through a rosette is let through: the leaves it would pierce swing aside (`standBy`). How each stood before is kept (`moves`), and `aside` in build.js lets it go there over five days. A leaf beside the wall that withers only ever tips further (`clearOf` in build.js), it never springs back.

**Flowers that surprise** (`HOW` in evolve.js says how a shoot comes to them, `flower.js` builds them):

- *Orchid lips* (`giveLip`). The lowest petal grows into a lip: wide, fringed, pointed, a slipper or a ribbon. The threads close into a short column, and the markings gather on the lip.
  Only flowers with a few free petals round an open middle can have one (`lippable`).
- *Two colours in one flower* (`x.heart`, its `way`). The inner petals keep to a colour of their own, or one half of the flower does, or every other petal, or only the lip.
- *Another kind of flower* (`kind`). A shoot of a plant with roses may bloom like irises from then on.
- *Markings that suit what wears them* (`sit`, `suit` in marks.js). The same marking takes away green on one leaf and adds it on another. Red never turns a leaf brown, and where a marking could only be a smear there is none.
- *Free air* (`freeAir`). A flower opens clear of stems, leaves, other flowers and the pot. Its stalk leans, rises or grows longer until it is. Near the wall it may stay smaller, and where there is no way past the wall it does not open.

**The pot is in the way.** Low plants are drawn down into the soil as their lower leaves go, and back toward the middle with it. So a shoot of a `v: 2` plant knows where it will stand by then (`deep`, `sinking`),
climbs over the rim or stays beside the pot (`keepOut`), and is never drawn in so far that its tip or a shoot on it goes under (`drawIn`). A runner creeps out over the rim first, and the young plant on it begins when it has arrived.

**What is said is true** (`tell` in evolve.js). A saying is not read off the gene that changed. The shoot is grown in the head on three kinds of days, beside the shoot it came from and beside the stem it stands on, and only what is
plain to see on all of them is said. That works only if the shoot in the head feels what the real one will (`feels` and `starts` in plant.js): its rank and its light, the state of its own network, how freely networks speak at that age, the weather, and the sap of
the stem below, whose own network goes on meanwhile. Its leaves come out as `make()` would make them, its spikes have as many flowers as they will get. Where there is nothing to see on four mistakes, four more are tried. Only
then the change stays a small one, and nothing is said. Whoever gives a tip something new to feel, or lets something new act on a leaf, has to tell the head too.

**A long life** (`stage/plant.js`). At the quickest pace a plant is a thousand days old within a month, so old age is normal and has to be the finest age. It lives by letting go:

- *Shares* (`thin`). Leaves and flowers each have their part of what may live. Room is made before there is none: leaves hidden deep inside go first, no shoot is stripped bare, and the shoots become fewer
  rather than thinner. Shadows go with the leaf that cast them (`cast`, `lift`).
- *Balance* (`letGo`, `resprout`). A limb that has grown long and bare drops back to its last living shoot, and old bare wood sprouts again. A trunk remembers all it ever carried, a side branch forgets,
  so limbs stay slimmer than what they stand on.
  A shoot that is given up makes no more flowers, waits until the last of them is over (`blooms`, `leaving`) and goes together with its last leaf (`die`, `dieback`), so no bare stick is ever left standing and no open flower falls.
- *Heirs*. Living fractals wither after 130 to 220 days and what follows is often something new. When the first rosette is gone, the next takes its place in the pot. The young that hang over the rim are at
  most five, end in pale roots, and leave the front of the pot in view (`seat`).
- *What stood before a plant woke stays*, and never gets thinner than on that day (`old`, `awaken`). Where such wood is bare at its end it sprouts again.

**Growing on** (`stage/grower.js`): the worker keeps every plant's growth and only adds the new days. It starts from the seed again only when the past itself has changed (an undone cut).
A new cut happens in the present, so the kept plant takes it (`takes`): it is carried out when the day it falls in is done, whenever in that day it was made.

**Kept markings** (`stage/kept.js`): painting the tiles of the markings takes about twice as long as growing the plants, so every plant's finished tiles are kept in IndexedDB. They are found by the full recipe of the marking and the blade, so an old tile can never be used for something else. Whoever changes how markings are painted raises `PAINT` in marks.js.

**Kept looks** (the same file): what `build()` gives for each plant is kept too, every twenty minutes and at once when its past changes. The next time the garden opens, every plant stands there within a second or
two however old it is, while the worker grows it again behind that picture and flow carries it on to today. A look counts only for the same seed, genome and events (`past` in grower.js), and the store has three seconds to
answer; without a look the garden waits for the plant as it always did. Whoever changes what `build()` gives, or how plants grow, raises `LOOK` in kept.js.

**Safe plants** (`save` and `retire` in app.js, `electron/files.cjs`): a plant is put away only after it has been written, a plant that has left is never written back, a finished day is written at once (what was heard can't be worked out again), and a file that is in the way is set aside, never written over.

## Music

`life/ears.js` listens, `stage/gl/motion.js` is the everyday dance. The strength (`settings.reaction`) is 0, .5, 1, 1.75 or 2.5; 1 is what the first version did and must stay exactly that.
Above 1, `stage/gl/show.js` decides how far it goes (`uWild`: how far, power, surge of a big moment, beyond Strong), and everything is a function of the moment alone, so it always comes home exactly.
The rule for all of it: the light and the movement belong to the plant. Nothing is added beside it that the plant itself doesn't do.

- **The ear for it** (`ears.sway`, a second picture beside the everyday one, 24 bands by 96 moments): x is a spring that a beat throws out and that swings back past its rest, slower for low notes; y loudness; z the light of a beat, fast up and gone in a fifth of a second; w the lean of the whole plant, one side per beat.
- **Dance** (`dance()` and `swing()` in `stage/gl/motion.js`): stems lean across the picture; a leaf moves in its joint first and in its blade a moment later, so it whips instead of tilting; loudness opens rosettes and flowers. `WHEN` says how late a beat arrives: `climb` up the stem, `after` from the heart of a flower or rosette to its outside. How far out an organ stands comes from `nests()` in `stage/build.js`.
- **Light** (`danceLight` in `stage/gl/tissue.js`): the beat runs along the veins and out to the edge, the sound of the last moments flows from the midrib outward, and the edge is a fine bright line. Between two beats it goes dark, or there would be no pulse. Light over a whole blade stays faint, or it hides the pattern the plant grew. Petals get even less, they turn milky.
- **Glimmer**: glints on the edges (in `danceLight`) and stars sitting on the real surface of leaves and petals (`glintVs` in `stage/gl/leaf.js`). There as long as there is music, brighter with high notes.
- **Pollen** (`MOTE` in `stage/gl/show.js`): grains leave the tips of flowers and leaves, and circle the plant's middle (`uHeart`). They run with the clock of the light, which the music drives. A few on Strong, many on Full bloom.
- **Colours** (`stage/gl/sap.js`): two per plant, from its petals if they are vivid, else the seed picks them (`tintsOf` in `stage/build.js`), so a garden shines in many colours. On Full bloom they drift.
- A second picture beside the first holds only the light the plant makes itself; `stage/gl/post.js` lets that spill. Light that reaches the edge of its picture has to end softly there (`uSoft`, and `vE` in the halo).

All programs of the graphics card are finished ahead of time in quiet moments (`Draw.rehearse`), because a card that prepares one in the middle of a song stops everything for a second. The desk picture always has two layers for the same reason.

## Chosen pots

The shelf (`stage/potsets.js`) has ten sets of three and four single ones, and each pot exists once, so no two plants ever stand in the same one: `holder()` in app.js knows who has it, and `wear()` swaps. `stage/gl/potones.js` has the four that are not painted; two of them listen.

Every plant comes in a pot its seed decided, and it has grown against that shape, so the shape stays for life. A chosen pot (`p.pot = { kind, n }`,
null for its own) is a dress: another line of the wall inside the old outline, another material, and a painting made from the plant's own leaves and flowers.
`stage/potkinds.js` says which kinds there are, how each is built and which colours it takes. `stage/potart.js` draws leaves, flowers, scrolls, branches and
borders as strips; `stage/potpaint.js` lays them the way that craft would (cobalt washes, gold leaf, wires and enamel, carving). `stage/potwork.js` does it
in a worker. `stage/gl/potbake.js` turns the strips into pictures and grows what is not painted (crystals, gold powder, tarnish);
`stage/gl/potskin.js` lights them. Each pot has one small set of pictures for the desk; from close by the part in view is painted again, about one texel
to a pixel of the screen, a tile a frame into a second set, so turning a pot never waits. Relief that is finer than a texel turns into roughness, not glitter.
Things a craftsman would not do never happen: a crack runs to an edge or squarely into another crack, a wire never runs in under a leaf.
Gold is a mirror with a colour, never yellow paint: it needs a window, a dark side and a table to reflect. A plain part of a pot is not a mistake. On a smooth pale wall a leaf's shadow has nothing to hide in, so there it is softer and
without the leaf's colour (`PLAIN_WALL` in light.js).

## Shared data format (fixed, so any grower works with any renderer)

`grow(seed, days, env?)` in `plant.js` returns `{ seed, name?, nodes:[...], organs:[...], genomes:[...] }`. Plant space: metres-ish units, pot rim centre
at the origin, +Y up, a day 120 plant roughly 1 unit tall or wide.

node: `{ parent, x, y, z, born, r, slow, wood, pig:[chl,car,ant,bet], order }`. `r` is mature radius, `slow` the days to reach most of it, `wood` 0 green .. 1 bark.
Segments join node to parent. Radii follow the pipe rule (a stem is as thick as what it carries).

organ: plain object, packed by the renderer into 16 RGBA32F texels in this order:

| texel | x | y | z | w |
|---|---|---|---|---|
| 0 | pos x | pos y | pos z | born (day) |
| 1 | quat x | quat y | quat z | quat w |
| 2 | length | width | died (1e9 if alive) | days to full size |
| 3 | widest (0 base .. 1 tip) | tip (-1 notched, 0 round, 1 long point) | base (0 narrow, 1 clasping) | stalk (fraction of length) |
| 4 | curl along length (rad, + toward the axis) | cup across (rad) | twist (rad) | ruffle |
| 5 | lobe count | lobe depth | teeth | thickness (0 petal .. 1 fat succulent) |
| 6 | chlorophyll | carotenoid | anthocyanin | betalain |
| 7 | acidity (0 red .. 1 blue) | translucency | gloss | wax bloom |
| 8 | edge pattern | vein pattern | tip pattern | base pattern |
| 9 | spots | stripes | sector | hairs |
| 10 | fate | random 0..1 | iridescence | veins (0 net .. 1 parallel) |
| 11 | closed (rad folded toward the axis at birth) | sag (rad as it ages) | path length from pot | genome index |
| 14 | marking: how strong 0..1 | what it does to the tissue, packed | its two layers in uMarks, the first + 256 times the second | how it is drawn, packed |
| 15 leaf | red while young | yellow while young | share of green held back while young | how long it stays young, in days to full size |
| 15 petal | red added as it ages | yellow added or lost | share of pigment lost | change of acidity |

Texels 14 and 15 are 0 on every plant whose organs carry no `mk`, `mark` or `turn`, and then the plant keeps programs of its own that know nothing of them (`DYED` in the shaders, `_dress` in draw.js),
so it looks and compiles as if there were no markings at all. Say `stage.warm(true)` when some plant has them, and their programs come first.

**Living markings** (`stage/marks.js`). A marking is a small chemistry that is inherited: one substance wakes its neighbours, another spreads further and calms
them. It grows on the outline of the very blade that carries it, so spots stay round, bands follow the ribs, and nothing is cut off at the margin. `build()` lets each marking grow
on each shape of blade that is in use, in four to six ways, and hands the tiles over once (`marks` in what it returns). Every organ wears two of those ways, each turned and
drawn a little out of shape by its own number, and somewhere on the blade the one passes into the other: no leaf is a print of another. A tile holds the distance to the nearest shore, so an edge is
crisp at any distance, and whether a place is marked at all, whose mipmaps melt into the average from afar. The shaders never paint: a marking takes or adds chlorophyll, red,
yellow, or air under the skin, and the pigment model does the rest. The shore belongs to the tissue: between ribs whole small fields of the net turn or do not (`uCell`), in a
succulent or a strap each file of cells runs its own length, on a petal pigment creeps along the veins. Large shapes need an order (ribs, a direction, a place, a small pattern
inside) or they read as camouflage: `tidy()` and `fleshy()` see to that, and `face()` sends back whatever looks at you.

Organ frame: +Y runs from base to tip, +Z is the upper face, +X across. The quaternion is the frame at maturity. When young the organ is folded toward the
axis by `closed`, easing to 0 at full size, then `sag` slowly lowers it as it ages. That is how a rosette keeps opening from the middle.
Pattern amounts say how strongly the anthocyanin/betalain (or missing chlorophyll) is concentrated in that place.

## Before changing how plants grow

A saved plant is only a seed and a record, so any change to plant.js, flower.js, forms.js, genes.js or envOf() in garden.js reshapes
every plant that already exists. If the change is wanted, keep the old way for plants
saved with a lower `v` and raise VERSION in garden.js.
