# Delivery

A figure ends up in three places: live in a page, held for a reader who asked
for less motion, and as a picture in a README. One component serves all three,
and a slide as well.

`P` below is `../../..` from the directory this file is in: the picture-this
area. This file is read by path, so nothing fills a plugin variable in for it.

## Where things go

`init` records it in `.agents/picture-this.json`:

- **A repo with a React docs site**: put figures beside the site's own
  components, so the site's build picks them up.

  ```
  node "P/scripts/pt.mjs" init --figures docs/src/figures --stills docs/public/figures --mdx docs/src/mdx.tsx
  ```

- **A repo with no site**: leave the defaults. Figures live in
  `.agents/picture-this/figures/` and stills go to `docs/figures/`. The repo
  needs no React of its own: the studio brings it.

`land <round>/<draft> --as <name>` copies the chosen draft to
`<figures>/<name>/` and puts the kit in `<figures>/kit/` if it is not there.
A kit that is there is left as it is, since every figure in the repo draws
with it. When the plugin ships a newer one `land` says so, and `kit install`
updates it: tell the person, because it can change how every figure looks. The
one exception is a 3D draft where the kit has no 3D tier: then the whole kit
is brought up to date with the tier, and `land` says so.

## In MDX

Import the figure where it is used:

```mdx
import JobQueue from "@/figures/job-queue/figure";

<JobQueue />
```

Or register it once, so every page can use it by name. In fumadocs that is
the components file:

```tsx
import JobQueue from "./figures/job-queue/figure";

export function getMDXComponents(components) {
  return { ...defaultMdxComponents, JobQueue, ...components };
}
```

Props a page can pass: `audience="technical"`, `autoplay={false}`,
`controls={false}`, `captions={false}`, `theme="dark"`.

Things to know:

- **Next.js**: the kit's files start with `"use client"`, so a figure is a
  client component and can be used from a server page as it is.
- **Server rendering**: a figure renders its hero frame on the server and
  starts playing once it is in view. The flat `card-flow` style draws its
  threads only after the page has measured its cards.
- **Styles**: `stage.tsx` imports `kit.css`. A setup that refuses a CSS import
  from a component (the Next.js pages router) needs `kit.css` imported once,
  globally.
- **Theme**: a figure follows `.dark` or `[data-theme="dark"]` on any
  ancestor. It never reads the system setting itself, so it matches the page.
- **Fonts**: a figure inherits the page's font. For the mono labels, set
  `--pt-font-mono` on the page to the site's mono face.
- **Width**: a figure fills its column, up to its drawn size. Below about
  520 px it scrolls sideways and does not shrink its words.

## On a slide

A figure made for a deck is the same component and the same model. Three
things differ, and each is cheaper to plan in the model than to fix after
the pick, so settle them at step 1.

- **Its beats are the speaker's reveals.** The slide holds one beat per
  reveal and moves on when the speaker does, so nobody watches the motion
  between two beats: each beat has to stand as a held frame. Write the
  beats so that the middle of each, where a beat is read, shows what the
  speaker is saying at that moment. A beat that only makes sense in motion
  is wrong for a talk.
- **Its text is sized for a room.** The deck scales its stage whole and lets
  nothing under 16 stage pixels, and the slide's layout gives the figure
  less than the full stage. Use fewer labels, set larger, and check them
  in the deck's own pictures, not in the figure's sheet.
- **It is placed, not exported.** The deck route,
  `/protoform:docs present`, puts a landed figure on a slide by
  name, with a `figure` block that lists the beats in the order they are
  revealed. No GIF is made for it: a GIF loops under the speaker and cannot
  be held.

The slide draws the figure with captions and controls off, because its
title and the speaker carry the words. So the claim is the slide's title,
and no caption may hold a fact the picture does not show.

A deck sent as a .pptx shows a still. `still <name>` takes the hero frame
for it, and a figure stepped through beats needs a still of its last beat
too; the deck route's .pptx reference says where that file goes.

## A figure drawn in 3D

`land` on a 3D draft copies the kit's 3D tier (`<figures>/kit/three/`) along
with the figure, and says what the figure needs where it is shown: `three`,
`@react-three/fiber` and `@react-three/drei`. With what they depend on, that
is about 165 MB in `node_modules` (measured beside React 19); far less of it
reaches a reader's browser, and how much has not been measured.
Copying the files adds no package. **Adding them is the person's call**: say
which three, that they are for this figure, and wait for a yes.

- **Stills need nothing.** The studio has the packages, so `still` and
  `sheet` work in a repo that has none of them. A README-only repo never
  needs to add anything.
- **On a no**, the figure can still land for its stills, or the round's 2D
  twin can land in its place: the model and the layout are the same.
- **Server rendering**: the canvas is loaded in the browser, never on a
  server. Until its first frame, and in a browser without WebGL, the figure
  shows the same scene in 2D hairlines at the hero frame.
- **Weight**: the kit loads three.js when the figure mounts. To keep it out
  of a page's first load altogether, import the figure itself lazily
  (`next/dynamic`, `React.lazy`).
- **Versions**: built and checked with React 19, `@react-three/fiber` 9,
  `@react-three/drei` 10 and `three` 0.187. A React 18 site would need
  fiber 8 and drei 9, which this kit has not been run against.
- `kit install --three` puts the 3D tier in a repo without landing anything.

## In a README

```
node "P/scripts/pt.mjs" still job-queue
```

writes `<stills>/job-queue.light.png` and `.dark.png` at twice their size and
prints the Markdown:

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/job-queue.dark.png">
  <img alt="..." src="docs/figures/job-queue.light.png" width="880">
</picture>
```

GitHub shows the dark image to a reader on a dark theme. A renderer that does
not honour `<picture>` shows the light one, which is why the light one is the
`img`. GitLab is in that second group as far as its documentation says.

`--from <dir>` makes the paths right for a Markdown file that is not at the
repo's root. `--technical` takes the technical captions. `--beat` and `--at`
take a frame other than the hero.

A 3D figure's still takes a few seconds, because the camera draws it in
software: that is what makes it the same picture on every machine.

Commit the stills with the figure. Retake them whenever the figure or its
model changes: `stills` is the skill for that.

### The story, not only its best frame

Two more exports show more than one frame. Each is made by holding the
figure's clock at chosen instants and photographing it, never by recording
the screen, so the same command twice gives the same file.

```
node "P/scripts/pt.mjs" still job-queue --strip
node "P/scripts/pt.mjs" still job-queue --gif
```

| Export | Files | What it is |
|---|---|---|
| Beat strip | `job-queue.strip.light.png`, `job-queue.strip.dark.png` | the told beats in one row inside one frame, numbered, each held at its middle with its plain caption under it (`--technical` for the other track), the claim once beneath |
| Looping GIF | `job-queue.gif`, and `job-queue.dark.gif` with `--dark` | one whole loop of the figure with its captions, 720 px wide at 15 frames a second |

Each prints its own snippet. With either flag the hero still is not retaken.

Choose by what the reader needs. The strip is for a system whose point is
the order of its steps, and for a page that must hold still; its words are
set large enough to read once a README has shrunk the row to its column,
though the labels inside each small picture are only legible when the image
is opened. The GIF is for a system whose point is the motion.

A GIF is paid for by every reader, so its cost is capped and said out loud:

- The size is printed after every export. The worked example's loop of 10.4
  seconds is 549 KB.
- Past 5 MB the GIF is written with a warning. Past 10 MB, the most GitHub
  shows, it is not written and the command exits 1.
- To bring one down: `--width` (520 at the least), then `--fps` (5 to 30),
  then a shorter loop in the model. If none is enough, use the strip.
- It is one GIF pixel per CSS pixel and at most 256 colours, with no
  dithering. That suits flat colour and hairlines; it is rougher than the
  live figure and than a still, which is taken at twice the size.
- It moves for every reader, including one who asked for less motion, so it
  goes beside the prose that explains the system and never replaces it.
