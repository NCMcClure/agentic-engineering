---
name: modeling
description: "Use to make, change, check or export a 3D model in Blender or Plasticity: a command line, mdl.mjs, that runs a script in the app, measures the file it made, and draws pictures of it."
user-invocable: false
---

# modeling

One command line that works with Blender and with Plasticity:

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/modeling/scripts/mdl.mjs" <command> [options]
```

| Command | What it does |
| --- | --- |
| `probe` | which modeling tools are here, their versions, and what each can do |
| `run` | run a script in a tool, keep its files, and check the model it made |
| `stats` | facts from a tool's own document that an export loses |
| `export` | write a tool's document to a file, and check the file |
| `capture` | pictures of the model from named views |
| `check` | measure a GLB, glTF, STL, OBJ or PLY against a profile and a brief |
| `scan` | place a scan of a real object in mm, Z up, and show what is in it |
| `fit` | compare a model with a placed scan: what is inside it, what is close |
| `profiles` | what each target is held to, and where every limit comes from |

Every command takes `--help`, which lists its options, and `--json`. The tools are named `blender` and `plasticity`, as in `run blender <script>`, and `run <tool> --help` adds that tool's own options.

Exit codes: 0 passed, 1 a check or a job failed, 2 usage or environment.
