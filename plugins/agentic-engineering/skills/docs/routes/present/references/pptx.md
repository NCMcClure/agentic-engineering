# The .pptx

A PowerPoint file is the one deliverable the person will open and change
without you. So what is in it has to be real PowerPoint objects, and what
you say about it has to be limited to what was checked: a .pptx that was
written but never rendered has been looked at by nobody. `P` below is the
route's command and `<name>` the deck.

## The install, on a yes

The file is written by one npm library, pptxgenjs, installed once into the
plugin's data folder and never into the project.

```
P setup --pptx --check
P setup --pptx
P setup --pptx --yes
```

`--check` says `ready`, `stale` (the plugin was updated) or `missing`, and
changes nothing. It also says whether LibreOffice and `pdftoppm` were found,
which the render needs and nothing here installs: tell the person now when
either is missing. Bare, it prints what it would download. Read that to the
person and run `--yes` only on their yes.

## Building

```
P deck pptx <name>
```

It writes `.agents/narrative/<name>/out/<name>.pptx` (or `--out <file>`),
reads the file back, and writes `text.md` (each slide's text, tables, charts
and notes) and `checks.pptx.json` to the deck's scratch folder,
`.agents/picture-this/drafts/decks/<name>/`.

Only the deck as it is goes to `out/`. `--look <id>` builds a candidate look
to `looks/<id>.pptx` in scratch, and `--no-titles` a titles-off file,
`<name>.no-titles.pptx`, for a blind read. Each writes a text dump and checks
under names of its own (`checks.pptx.<id>.json`, `checks.pptx.no-titles.json`),
so neither replaces the deliverable's.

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
| `figure` | the figure's still, light or dark as the look is. One held at a beat, or stepped through `beats` (the file is written fully built, so the last of them), takes `<figure>.<beat>.light.png` from the stills folder when it is there, and the hero still with a note (`figure-beat-still`) when it is not: "A figure held at a beat", below, has the two steps that put it there |
| `clip` | its poster frame |
| `notes.said` | the slide's speaker notes |
| `steps` | nothing: every slide is written fully built |
| `look.shape`, `look.motion` | nothing: corners and arrival are the web deck's |

Take a figure's still before the build (`P still <figure>`). A missing
still, a missing image or poster, a chart type the builder does not write,
or a chart value below 0 stops the build with nothing written
(`figure-still-missing`, `image-missing`, `chart-type`, `chart-negative`): a
file with a hole where its evidence should be is worse than no file.

## A figure held at a beat

A slide that steps a figure through `beats` ends on the last of them, and a
.pptx shows every slide as it ends. So the file needs a still of that one
beat (of `beat`, on a slide held at one), and `P still` cannot name it: with
`--beat` it writes `<figure>.light.png` and `<figure>.dark.png`, the hero
still's own names. Take the frame somewhere else, then copy it in by hand:

```
P still <figure> --beat <id> --out .agents/picture-this/drafts/decks/<name>/beat
```

Copy `<figure>.light.png` from that folder to the repo's stills folder as
`<figure>.<id>.light.png`, and the dark file likewise. Without `--out` the
command would replace the hero still, which the README shows. A still is
taken with the figure's captions on, so the picture in the file carries a
caption the web slide does not: check that it does not repeat the title.

A table or a chart always goes in as the real object, since the person
cannot correct a number in a picture of one. The file check fails a
shortfall (`table-native`, `chart-native`), so never place a picture of data
as an `image` block to get round a layout problem: fix the data.

## Fonts

The file names fonts; it does not carry them. Each font role becomes the
first real family in its stack, and one the deck leaves out becomes Arial
(Courier New for `mono`). LibreOffice substitutes a font it lacks, with
different metrics, so its render can show more or less overflow than
PowerPoint will. Tell the person which fonts the build named, and that one
their audience lacks will be swapped.

A colour role written as a token is resolved from the pinned system's token
files, from the dark declaration for a dark deck. One that cannot be
resolved takes the kit's default, and the build says so in a note.

## The file checks

After writing, the builder reads its own file back and holds it to the deck.

| Code | It found |
|---|---|
| `slide-count`, `slide-order` | the file's slides are not the deck's, in number or in order |
| `table-native`, `chart-native` | a table or chart block with no native object |
| `notes-missing` | a slide whose `said` is not in its notes |
| `placeholder-text` | leftover text such as "TODO", "TBD", "lorem ipsum" or "click to add", in a slide, a table, a chart, a description or the notes |
| `pie-series` (a note) | a pie given more than one series: only the first is drawn |
| `image-size-unknown` (a note) | a picture whose size could not be read (PNG, JPEG and GIF are): it fills its cell and may be stretched |
| `overflow-estimate` (a note) | a text box whose lines, estimated from average letter width, pass its height |

A finding exits 1 with the file still written: fix the deck and build again.
The overflow note is an estimate: a reason to look at that slide in the
render, never proof either way. A pass is one sentence:

> ok: 5 slides, their text and notes, 0 native tables, 0 native charts, no placeholder text. Nobody has looked at a slide: run `deck render`.

Its second half is the part to repeat.

## The render, and its three outcomes

```
P deck render <name>
P deck sheet <name> --target pptx
```

`render` converts the file with LibreOffice and then makes one picture per
page with `pdftoppm`. LibreOffice is found through `PT_SOFFICE`, on PATH, or
in its usual application folder. `--look <id>` and `--no-titles` render that
build, to `render.<id>/` or `render.no-titles/`, and `sheet` takes the same
flags. What it prints is one of three things, and each needs different words
to the person.

| Outcome | Exit | What happened | Tell the person |
|---|---|---|---|
| Page pictures | 0 | `render/NN.png` and `render/<name>.pdf` are written | Nothing yet. Open each page, or lay out the sheet, and run the reads: a render nobody opened is still unseen |
| PDF only | 0 | `pdftoppm` is missing, so there are no pictures and no contact sheet | That you read the PDF page by page, and that contact sheets were not made |
| Not run | 2 | LibreOffice was not found | That the file was built and its text checks ran, and that the visual check was not run: nobody has looked at a slide. Offer what they can do: install LibreOffice, or open the file themselves |

Exit 1 is a fourth case: LibreOffice ran and wrote nothing, or the page count
is not the deck's slide count. That is a failed check, not a skipped one.

Never turn "not run" into "passed", "looks fine" or silence. `render` writes
what happened into `checks.pptx.json` (`visualCheck`: `images`, `pdf-only`,
`not run` or `failed`, with the page count and the missing tools), a build
sets it back to `not run`, and the hand-over report carries the same words.

## Limits in this release

- Nothing in the file moves: no transitions, no build animations.
- Overflow is estimated at build time and seen only in a render, and the
  render is LibreOffice's, not PowerPoint's.
