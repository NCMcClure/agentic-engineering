# The .pptx

A PowerPoint file is the one deliverable the person will open and change
without you: fix a number, restyle a chart, paste a slide into another deck.
So what is in it has to be real PowerPoint objects, and what you say about
it has to be limited to what was checked. A .pptx that was written but never
rendered has been looked at by nobody. `P` below is the route's command and
`<name>` the deck.

## The install, on a yes

The file is written by one npm library, pptxgenjs, which the plugin does not
bundle. It is installed once, into the plugin's data folder and never into
the project.

```
P setup --pptx --check
P setup --pptx
P setup --pptx --yes
```

`--check` says `ready`, `stale` or `missing` and changes nothing. Bare, it
prints what it would download: the library and its version, the number of
packages, the size on disk, the host they come from, and that it installs
with scripts off. Read that to the person and run `--yes` only on their yes.
`stale` means the plugin was updated and its packages changed: the same
`--yes` brings it level.

## Building

```
P deck pptx <name>
```

It writes `.agents/narrative/<name>/out/<name>.pptx` (or `--out <file>`),
reads the file back, and writes `text.md` (each slide's text, tables, charts
and notes) and `checks.json` to the deck's scratch folder,
`.agents/picture-this/drafts/decks/<name>/`. `--look <id>` builds with a
candidate look, and `--no-titles` leaves every title off for a blind read,
writing `<name>.no-titles.pptx` in the scratch folder instead.

`deck shots` writes a `checks.json` of its own to the same folder, so with
both targets read the file right after the command that wrote it.

## What maps to what

| In `deck.json` | In the file |
|---|---|
| `aspect` | the slide size: 13.333 by 7.5 inches, or 10 by 7.5 |
| the look | one slide master each for title, section, content and close slides |
| a slide's `title` | text in the title placeholder, so outline view and a screen reader find it |
| `points` | paragraphs with real bullets, never a typed bullet character |
| `table` | a native table |
| `chart` | a native chart: bar, line or pie |
| `image` | a picture, with `alt` (or the slide's `seen`) as its description |
| `figure` | the figure's still, light or dark as the look is |
| `clip` | its poster frame |
| `notes.said` | the slide's speaker notes |
| `steps` | nothing: every slide is written fully built |

A figure's still has to exist before the build, so take it first:

```
P still <figure>
```

A missing still, a missing image or poster, or a chart type the builder does
not write stops the build with nothing written (`figure-still-missing`,
`image-missing`, `chart-type`): a file with a hole where its evidence should
be is worse than no file.

## Native tables and charts

A table or a chart always goes in as the real object. A screenshot of one
looks the same on the day and fails afterwards: the person cannot correct a
figure in it, it blurs when the slide is resized, a screen reader gets
nothing from it, and nobody can check its numbers against the claim. The
file check counts native tables and charts against the deck's blocks and
fails a shortfall (`table-native`, `chart-native`), so do not place a
picture of data as an `image` block to get round a layout problem. Fix the
data: fewer rows, fewer series, or two slides.

## Fonts

The file names fonts; it does not carry them. Each font role becomes the
first real family in its stack, and a role the deck leaves out becomes Arial
(Courier New for `mono`), because the kit's web fonts are not on the machine
that opens the file. Whoever opens it sees their own machine's version of
each font, or a substitute.

LibreOffice substitutes too, with different metrics, so its render can show
more or less overflow than PowerPoint will. The build prints the fonts it
named. Tell the person which they are, and that a font their audience lacks
will be swapped.

A colour role written as a token is resolved from the pinned system's token
files into a fixed colour, since a file has no tokens. One that cannot be
resolved takes the kit's default, and the build says so in a note: read the
notes.

## The file checks

After writing, the builder reads its own file back and holds it to the deck.

| Code | It found |
|---|---|
| `slide-count`, `slide-order` | the file's slides are not the deck's, in number or in order |
| `table-native`, `chart-native` | a table or chart block with no native object |
| `notes-missing` | a slide whose `said` is not in its notes |
| `placeholder-text` | leftover text such as "TODO", "TBD", "lorem ipsum" or "click to add", in a slide, a table, a chart, a description or the notes |
| `pie-series` (a note) | a pie given more than one series: only the first is drawn |
| `overflow-estimate` (a note) | a text box whose lines, estimated from average letter width, pass its height |

A finding exits 1 with the file still written: fix the deck and build again.
The overflow note is an estimate, not a measurement. Treat it as a reason to
look at that slide in the render, never as proof either way. A pass is one
sentence:

> ok: 5 slides, their text and notes, 0 native tables, 0 native charts, no placeholder text. Nobody has looked at a slide: run `deck render`.

Its second half is the part to repeat.

## The render, and its three outcomes

```
P deck render <name>
P deck sheet <name> --target pptx
```

`render` converts the file with LibreOffice and then makes one picture per
page with `pdftoppm`. Neither is installed by this plugin; LibreOffice is
found through `PT_SOFFICE`, on PATH, or in its usual application folder.
What it prints is one of three things, and each needs different words to the
person.

| Outcome | Exit | What happened | Tell the person |
|---|---|---|---|
| Page pictures | 0 | `render/NN.png` and `render/<name>.pdf` are written | Nothing yet. Open each page, or lay out the sheet, and run the reads: a render nobody opened is still unseen |
| PDF only | 0 | `pdftoppm` is missing, so there are no pictures and no contact sheet | That you read the PDF page by page, and that contact sheets were not made |
| Not run | 2 | LibreOffice was not found | That the file was built and its text checks ran, and that the visual check was not run: nobody has looked at a slide. Offer what they can do: install LibreOffice, or open the file themselves |

Exit 1 is a fourth case: LibreOffice ran and wrote nothing, or the page count
is not the deck's slide count. That is a failed check, not a skipped one.

Never turn "not run" into "passed", "looks fine" or silence. The .pptx's
`checks.json` records `visualCheck` as `not run` until a render says
otherwise, and the hand-over report carries the same words.

## Limits in this release

- Charts are bar, line and pie. Another type stops the build; redraw it as
  one of the three, or as a table.
- A pie draws its first series only.
- A figure is a still and a clip is its poster: nothing in the file moves.
- No transitions and no build animations.
- Overflow is estimated at build time and seen only in a render, and the
  render is LibreOffice's, not PowerPoint's.
