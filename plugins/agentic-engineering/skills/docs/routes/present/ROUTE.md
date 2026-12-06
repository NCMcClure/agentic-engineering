---
name: present
description: "Plan, build, and check a presentation: a web deck in React, or a PowerPoint file with native tables and charts. Every slide cites a beat of the narrative plan, its title states its point, the words are agreed before any design, and each slide is rendered and read cold before the deck is called done. Use when asked for a deck, slides, a talk, or a pitch, on the web or as a .pptx."
argument-hint: "[the ask, or a plan name] [--web] [--pptx]"
---

# present: a deck whose words are agreed before it is designed

`W` below is `../..` from the directory this file is in: the area's own directory. `G` below is `../../../design` from the directory this file is in: the design area. `L` below is `../../../../lib` from the directory this file is in: the plugin's `lib` folder. Write each out as an absolute path wherever a command says its letter.

`P` below is `node "W/scripts/pt.mjs"`, and `R` below is `node "G/scripts/pl.mjs"`. Every command takes `--help`. Exit codes: 0 done or passed, 1 a check found something, 2 usage or environment.

A deck designed before its argument is settled gets redesigned every time the argument moves, and a deck nobody rendered ships text that runs off its slide. So this route settles the words first, in a `deck.json` beside the narrative plan it cites (`.agents/narrative/<name>/`), and calls nothing checked that was not rendered and read. `<name>` below is that folder's name.

**Three stops, and only the person passes them:** the contract, the slide plan in words, the look. With no person to ask (a subagent, a headless run), write the slide plan, run its checks, and return it with its questions: design nothing.

## 0. Which path

- **Five slides or fewer, and no plan:** the light path, below.
- **A plan that is accepted:** `node "L/narrative-plan.mjs" check ".agents/narrative/<name>" --ready` exits 0. Go on.
- **Anything larger with no plan, or a plan that is not accepted:** offer `/agentic-engineering:writing narrative` and stop there. A long deck built on an unagreed argument is rebuilt when the argument is.

Never mark a plan accepted by hand: only `accept` writes it, after the person's own yes, and the checker fails a hand-made one.

*Done when: you are on the light path, or `check --ready` passed.*

## 1. The contract, read back

Read four lines back from the plan's contract, in plain words: who it is for, what should change for them, the one message, how it is delivered. Add what a deck needs settled: presented live or sent as a pre-read, the minutes of the slot, and the targets (web, .pptx, or both). Then **wait for a yes**. Do not write a slide before it: live and pre-read are different decks, and a slide written for the wrong one is thrown away.

*Done when: the person said yes to those lines.*

## 2. The slide plan, in words

```
P deck new <name> --targets web,pptx --delivery live --minutes 20
```

It writes a title, one stub slide per beat, and a close. Then, per `references/outline.md`, give every slide a title that states its point, what the audience sees and what the speaker says (`notes.seen`, `notes.said`), a treatment, a tier, and its seconds. `references/plan.md` has the fields.

```
P deck check <name> --stage plan
P deck show <name> --titles
```

`show --titles` writes `titles.txt`, the ghost deck. Dispatch `agentic-engineering:fresh-reader` with only that file's path and no question about intent, and compare the message it states with the contract's. A different message is a fault in the titles or their order, so fix it here, where a fix costs a sentence.

Show the plan as `P deck show <name>` prints it, with the reader's sentence above it, and **wait for a yes** on the words. Nothing is designed, installed, or rendered before it: every later step is cheaper to redo than this one is to get wrong.

*Done when: the plan-stage check passes, the ghost read is compared, and the person said yes.*

## 3. Tools, on a yes

```
P setup --check
P setup --pptx --check
```

The first is for a web deck (the studio and its browser), the second for a .pptx (its builder). For one that is missing, run it without `--check` to print what it would download, tell the person, and run it with `--yes` only on their yes. Do not download without that yes.

A .pptx is rendered for the visual check by LibreOffice (`soffice`), with `pdftoppm` for page pictures. This route installs neither. If LibreOffice is missing, say so now, and that the visual check will be reported as not run.

*Done when: each target's tool is ready, or the person knows what will not run.*

## 4. Two or three looks, one pick

Read `references/look.md`. Write two or three candidate looks as `looks/<id>.json` in the deck's scratch folder, `.agents/picture-this/drafts/decks/<name>/`, differing on ONE real variable. Write the blocks of this deck's title slide and one content slide, then render both in each look:

```
P deck shots <name> --look <id> --slide 1 --slide <content slide>
```

Every look writes the same `web/NN.png`, so copy each pair aside before the next. Show the pictures with nothing written on them but the deck's own words. **Wait for the pick.** With one real look (a repo pinned to a design system often has one), say so and ask for the yes on it. Write the picked look into `deck.json`.

*Done when: the person picked, and `look` holds the pick.*

## 5. Build

Write the blocks for every slide. For the web, `references/web.md`; for a .pptx, `references/pptx.md` and:

```
P deck pptx <name>
```

- **A mechanism to show** is a figure: `/agentic-engineering:docs figure`, then a `figure` block. A .pptx places the figure's still, so run `P still <figure>` first.
- **A film** comes from `/agentic-engineering:design video`, copied into the deck's media folder with a poster frame.
- **Every line of slide copy and speaker notes** goes through the writing area's voice rules, `/agentic-engineering:writing`. They are not restated here.

*Done when: every slide has its blocks, and each target builds.*

## 6. Render, look, fix

Measured checks first, since a script counts what an eye skims past:

```
P deck check <name>
P deck shots <name>
P deck pptx <name>
P deck render <name>
```

Then the blind reads, per `references/review.md`. The evidence read: shoot with `--no-titles`, lay out `P deck sheet <name>`, and dispatch `agentic-engineering:cold-reader` with only the sheet's path; compare what it says each slide shows with that slide's title. Defects: dispatch `agentic-engineering:vision-critic` with slides as picture `A` at full size, six to a call, and fixed neutral observables phrased as questions (is every word inside the slide; does what is under the title show what the title says), never the plan or what changed. With no subagents, say the read was not independent and show the person the sheet.

Fix what was found and re-render only what changed (`--slide`). Two rounds at most: a third tunes the deck to one simulated reader. A repo pinned to a design system also runs `/agentic-engineering:design check`.

Never write that a deck was looked at when the render did not run. `P deck render` says which of three things happened, and the report repeats it.

*Done when: the checks pass, the reads are scored, and what was not run is written down.*

## 7. Taste, on one page

What is left is the person's to rule on, not yours to fix: how dense, which of two plausible slides. Queue each as one question with its pictures, the options, and your recommendation, then build the page:

```
R review add --id <slug> --title "<the slide>" --question "<one question>" --image "a=<path>" --image "b=<path>" --option "a=<action>" --option "b=<action>" --recommend a
R review build
```

The mechanics, and applying the answers, are `/agentic-engineering:design judge`'s.

*Done when: the page is built and the person has its path.*

## 8. Hand over

Give the person each file's path; how to present (the keys and the presenter window, in `references/web.md`); the PDF (`P deck pdf <name>`, and `--notes` for the speaker's copy); and, when they want the copy checked, `/agentic-engineering:writing audit` on the deck's text. Then one report: what was checked, what was not run, and what is theirs to decide.

*Done when: the person has the paths and a report that claims no more than a check showed.*

## The light path

For five slides or fewer with no plan. Ask one inline question that carries the whole contract (who it is for, the one message, live or pre-read, the target), each part with the answer you recommend. On the yes, write a plan to the same shape from `node "L/narrative-plan.mjs" skeleton --light`, and in the turn after that yes run:

```
node "L/narrative-plan.mjs" accept ".agents/narrative/<name>" contract plan
P deck new <name> --light
```

No candidate looks: one look, shown as built. One critic pass, no second round. Steps 2, 3, 5, 6 and 8 still run, the words stop included.

## Changing a deck that exists

Edit `deck.json`: a title, a block, a slide's seconds. Never edit the plan's accepted structure from here: a change to what the piece says goes back through `/agentic-engineering:writing narrative`. After a plan changes, read the slides against the changed beats, then:

```
P deck check <name> --rebind
```

Re-render the slides that changed, and only those.

## Rules

- A title states the point. A label names a topic and leaves the audience to guess the point.
- One idea a slide: two ideas split the room's attention and neither lands.
- A number names its claim, so a figure on a slide can be traced to its source.
- A deck is not called checked when the render did not run.
- A pass says shape: the file holds together, never that the deck is good.

## References

- `references/plan.md`: before writing or changing `deck.json`: every field, the limits, the finding codes
- `references/outline.md`: step 2: titles, the ghost deck, seen and said, treatments, tiers, time
- `references/look.md`: step 4: roles, candidates, the swap test, type floors, contrast
- `references/web.md`: step 5 and step 8, for a web deck: the kit, steps, presenting, shots and PDF
- `references/pptx.md`: steps 3, 5 and 6, for a .pptx: the install, what maps to what, the render's three outcomes
- `references/review.md`: step 6 and step 7: the measured checks, the three reads, the bounded loop
