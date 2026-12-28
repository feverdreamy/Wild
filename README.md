# Wild

Potted plants that live on your desktop and evolve.

![Twelve plants from twelve seeds](pictures/garden.jpg)

Every plant grows from its own seed by rules taken from real plants. Its buds make mistakes, the mistakes build on each other, and
the way you look after it stays in its shape for good. So nobody has seen your plant before, and nobody can say what it will become.

They stand along the bottom of your screen, on the wallpaper and behind your windows. You can water them, cut them, cross them,
give them other pots, and play them music.

## Get it

For Windows 10 and 11. Take one of these from the [newest release](https://github.com/feverdreamy/Wild/releases/latest):

- **Wild-Setup.exe**: the whole garden, with as many plants as you like.
- **Wild-One-Setup.exe**: one plant, for good. Its seed is drawn on your computer when you first open it, you choose its pot, and
  from then on it is yours.

Windows may say that it doesn't know this program, because it isn't signed. *More info* and then *Run anyway* opens it.
The setup needs no administrator rights and asks where you want the icon. To remove the program, use Windows' own list of apps; it
asks whether to keep your plants, and leaves the pictures you took.

## Looking after them

| On the desktop | |
|---|---|
| Hold the mouse on a plant | Water it. About six seconds fills a dry pot, and a full one lasts about four days |
| Drag a pot | Move it anywhere |
| Double-click a plant | A close look |
| Right-click a plant | Everything else: another pot, pollen, how much it dances to music |
| The small flower by the clock | Click to hide or show them, right-click for the settings |

![A close look](pictures/close.jpg)

In the close look you can turn the plant, water it, brush its leaves, cut a branch, carry pollen from one flower to another, change its
pot, take its picture, replay its whole life from the first leaf, and save that life as a short film.

Nothing you do can kill a plant. A dry one slows down and changes colour, and picks up again when it is watered. They keep growing
while your computer is off.

*Keep a copy of my plant*, in the settings, saves a plant as one small file. *Bring my plant here* opens it again on another computer, in Wild or in
Wild One.

## What makes each one different

- **Buds make mistakes.** Each growing tip carries its own copy of the genes. Now and then one changes, and the whole branch that grows
  from it is different. The next mistake builds on that one.
- **The wiring evolves too.** Every tip has a small network of genes that switch each other on and off. Mistakes can rewire it, copy
  whole genes, or wake a look the plant has never shown. Bands, spirals of colour, sudden giant leaves and flowers inside flowers
  come from here, and it has no end.
- **Markings grow.** Spots, stripes and marbling are a chemistry spreading over the leaf, as in nature.
- **Branches compete.** The ones that catch light grow, the shaded ones stall. The mutations on one plant are in a race.
- **Your care shapes them.** Water, light, season, the moon and the music in the room change how they grow. Every line answers in its own
  way, so the same room never makes everyone the same plant.

Plants live faster than we do. The first leaves come within minutes, most kinds flower on the second or third day, two weeks make a full plant,
and after a few months it is old and strange.

## Music

![Dancing to music](pictures/music.jpg)

They dance to whatever your computer is playing. *Dancing to music* goes from **Off** to **Full bloom**: a gentle sway at first, then
the whole body, with light running along the veins to glowing edges, and at the far end a cloud of glowing pollen that circles the plant.
**Strong** and **Full bloom** have quick flashes and fast movement.

## Pots

![The shelf](pictures/pots.jpg)

Every plant comes in a clay pot of its own, and there are thirty-four more on the shelf. There is only one of each. The paintings on them
are made from the plant's own leaves and flowers.

## Private by design

Wild never goes online. It hears the sound your computer is playing, not the microphone. No sound is kept, only how much bass
and treble there was each day, because that shapes how a plant grows. Your plants are small files on your own computer, and the settings
can open their folder.

## Run it from the source

You need [Node.js](https://nodejs.org) 22.12 or newer.

```
npm install
npm start
```

This opens the same garden as the installed program. `npm run setup` makes both setup files in `dist`. That part uses only what comes with Windows.
[DESIGN.md](DESIGN.md) explains the rules the plants grow by.

There is one rule for changes: a plant that is already growing must never look different afterwards. What it has grown stays, and
new rules only count for what grows from then on.

## Licence

[MIT](LICENSE). The 3D drawing uses [three.js](https://threejs.org), and the program runs on [Electron](https://www.electronjs.org).
