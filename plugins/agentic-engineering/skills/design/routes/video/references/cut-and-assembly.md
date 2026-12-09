# Cut and assembly

A film's edit is two files beside its plan in `.agents/narrative/<name>/`: `shots.json` (what each shot shows, which beats it serves) and `cut.json` (what plays when). `P` below is the route's `P`. The command is `P cut check|assemble|sheet|handoff <cut.json>`.

## shots.json

Write every shot in words before anything renders, so the cut can be checked, and an animatic cut, from words alone.

```json
{ "schema": 1, "plan": "launch-film", "film": "launch-film", "status": "draft",
  "format": { "fps": [24, 1], "size": [1920, 1080], "target": 30 },
  "shots": [{ "id": "s010", "beats": ["the-answer"], "says": "A hand turns the dial; the build log races",
    "size": "close", "angle": "high", "subject": "dial", "lens": { "focal": 50, "aperture": 2.8, "sensor": [36, 24] },
    "move": { "recipe": "push-in", "params": { "distance": 0.4 } }, "duration": 4,
    "source": { "type": "blender" }, "state": "draft" }] }
```

- Number shots `s010`, `s020` in tens, so a shot added later fits between two without renaming either.
- Give `size` (extreme-wide to extreme-close, or insert) and `angle` (eye, high, low, overhead, dutch, over-shoulder, pov): the jump-cut rule reads them.
- `source.type` is blender, unreal, capture, figure or supplied; a supplied source names its `file` inside the repository.
- Set `"hold": true` on a shot meant to sit still, so the dead-stretch measure leaves it alone. A `dropped` shot is exempt from coverage and cannot be cut in.
- Never store whether a shot is rendered: its files say so. Footage is the perceptual shot `<film>__<shot id>`: `frames/<source>/`, `<source>.mp4` or `<source>.png`, and `<source>.wav`.

## cut.json

```json
{ "schema": 1, "plan": "launch-film", "shots": "shots.json", "film": "launch-film", "status": "draft",
  "format": { "fps": [24, 1], "size": [1920, 1080], "audioRate": 48000 },
  "clips": [{ "id": "c1", "shot": "s010", "beats": ["the-answer"], "source": "preview", "in": 0.5, "out": 3.5 },
            { "id": "c2", "shot": "s020", "beats": ["the-proof"], "in": 0, "out": 2, "transition": { "type": "dissolve", "duration": 0.5 } }],
  "titles": [{ "id": "t1", "beats": ["the-answer"], "text": "An hour back, every day", "clip": "c1", "at": 0.5, "for": 2, "place": "lower-third" }],
  "audio": [{ "id": "vo", "role": "voiceover", "file": "media/vo.wav", "at": 0.25, "gainDb": 0 }],
  "sync": [{ "id": "dial", "audio": "vo", "audioAt": 1.2, "clip": "c1", "clipAt": 2, "toleranceMs": 40, "what": "'now' lands on the turn" }],
  "keep": [] }
```

- `source` picks the render (`preview`, `final`, or a source id); `in` and `out` are seconds in it.
- A `transition` belongs to the clip it leads into. A dissolve overlaps two clips by its duration; a fade dips through black, half out and half in, and on the first clip fades in.
- A title's `at` counts from its clip's start, else the film's, and it is on screen for exactly its `for`. An audio track's `at` is film seconds; `in` and `out` trim the file.
- A clip plays only its picture. A supplied video's own sound is not used: the check notes it (`[supplied-sound]`) and says how to add it as an audio track.
- Frames are read at the shots file's rate. When the cut's rate differs, the check notes it (`[rate-converted]`): a clip keeps its length, and frames are repeated or dropped.

## What the check says

`cut check` asks the shared plan checker about beats both ways, then applies the local rules; it exits 1 while anything is open. An error stops assembly and cannot be kept; each names itself and its fix. For `beat-uncovered`, leave a beat out on purpose with `omits`, or pass `--partial` while the cut is half made, never for the last check before a yes.

Warnings are questions for the person:

| Warning | Means |
| --- | --- |
| `shot-unused` | a shot that is not dropped is in no clip |
| `runtime-off-target` | over 10 percent off `format.target`, or over the plan's limit |
| `sync-drift` | a sync point's sound and picture land further apart than its tolerance |
| `title-unread` | on screen under max(1 s, 0.3 s per word) |
| `title-placeholder` | the title still says lorem, TODO or TBD |
| `silent-film` | over 15 s with no sound at all |
| `jump-cut` | two clips in a row show one subject at the same size and angle |
| `dead-stretch` | measured: over 3 s of frames barely change, outside a hold |
| `blank-span` | measured: over half a second of flat frames outside a fade |
| `first-frame-empty` | measured: the film opens flat without a fade in |

Keep one on purpose with a `keep` entry, `{ "warning": "runtime-off-target", "id": "film", "why": "the teaser runs short by design" }`, where `id` is what the warning names. A kept warning is reported as kept and stops failing; a keep that matches nothing is noted, so stale reasons do not pile up.

## Assembly

`cut assemble` checks first and writes nothing while an error stands. It runs one ffmpeg argument list from the repository's root, never through a shell.

- `--quality animatic` draws titles in the bitmap font (a final uses a title's own `image`), holds a still and stands a missing render in with a card showing the shot id and its `says`, so an animatic can be cut before anything renders. `final` needs every render.
- `--dry-run` prints the argument list and graph and writes nothing. A supplied file outside the repository is refused without `--allow-outside`.

Output goes to `.agents/perceptual/runs/video/<film>/`, with `cut.plan.json` beside it: the argument list, the ffmpeg version, and hashes of every input and the output. A rerun on the same ffmpeg build gives the same bytes. Promise no more: another build may encode differently.

After writing, it measures the film for the three measured warnings and reads each voiceover's lag against the film's sound. When that correlation is low, assemble a voiceover-only stem with `--mute music --mute effects` and read it there. Then run `cut sheet` (a tile per clip, and the frames either side of every cut, taken outside a fade) and look.

## Resolve

When the person has connected the third-party server `samuelgursky/davinci-resolve-mcp`, `cut handoff --for resolve` prints the operations that rebuild the cut: timeline settings, media, clips with source and record frames, transitions, titles, audio, and one marker per beat named by its id, so the binding to the plan survives in the editor. Each line names its general concept (import media, create timeline, append clips, add marker, add render job). Verify each against the server's own tools and skills before carrying it out, since none was exercised here. When the server is not connected, ffmpeg assembles.
