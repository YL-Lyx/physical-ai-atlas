# Physical AI Atlas

**Open it: https://yl-lyx.github.io/physical-ai-atlas/**

A zoomable map of robotics and physical AI for people new to the field. It starts with the one loop every robot brain runs, and lets you zoom in step by step down to the modules of individual models and the code, experiments and runs that implement them.

```
Framework ─► Route ─► Method ─► Module ─► Project
 7 layers    RUA, VLA,   ACT, π0.5,   one block     your folder: files, code,
 of the      WAM, JEPA,  DreamerV3,   of a method,  tasks (data, simulate,
 loop        MBRL,       Roll-JEPA …  step by step  train, evaluate, deploy)
             Imitation                              and their live logs
```

- **Framework.** Every approach predicts something and uses the prediction to choose actions. The loop has seven layers: goal, high-level reasoning, world model, evaluation, action selection, perception and memory, low-level control. Hover a route to see which layers it builds; click a layer to see an animation of how it works.
- **Route.** How one family of approaches works, as an animated diagram you can walk through step by step, with its methods below.
- **Method.** The module flow of one model, for example ACT or V-JEPA 2-AC. Modules with a red corner open.
- **Module.** What happens inside one block, step by step, with links to the reference code and to your own projects that implement it.
- **Project.** Your own folder: browse the directory tree, read code, and run the tasks you defined. Logs stream into the page.

Everything is in one interface. Explanations appear next to the part of the diagram they explain, only while you walk through it.

## Run it

The knowledge map is a static site. Projects need the small local server (Python 3.9 or newer, standard library only):

```
python server/atlas_server.py --open
```

On Windows you can double-click `start.cmd`. The site opens at http://127.0.0.1:8765.

Keyboard: `→` and `←` step through a walkthrough, `Esc` goes up one level, `/` searches.

## Projects

Projects are listed in `workspace/projects.json`. That file stays on your computer and is not committed. Add projects from a module page (**+ Add project**) or from **Projects** in the top bar, or copy `workspace/projects.example.json` and edit it.

A project can run on this computer or inside WSL:

```json
{
  "id": "act-aloha",
  "name": "ACT on ALOHA sim",
  "path": "\\\\wsl.localhost\\Ubuntu\\home\\you\\lerobot_aloha",
  "runner": {"type": "wsl", "distro": "Ubuntu", "cwd": "/home/you/lerobot_aloha"},
  "attach": ["act", "act/tdec"],
  "tasks": [
    {"id": "train", "label": "Train ACT", "kind": "train", "command": "source .venv/bin/activate && lerobot-train ..."}
  ]
}
```

- `attach` links the project to a method (`act`) or to one module (`act/tdec`). It then shows up on those module pages.
- Task kinds: `check`, `data`, `simulate`, `train`, `evaluate`, `deploy`, `other`.
- `"real_robot": true` makes the page ask for confirmation before every run.
- Run records and logs are kept in `workspace/runs/`.

The server binds to 127.0.0.1, only answers requests whose Host is its own address, and only accepts changes from its own pages. It only runs commands that are listed in the registry.

## Content

All knowledge content is in [`content/atlas.js`](content/atlas.js): layers, routes, methods and modules, each with a small diagram description. The format is documented at the top of the file. Facts carry links to their papers and code; please keep it that way when you add to it.

## Deploy

The repository root is the static site (`index.html`, `css/`, `js/`, `content/`). It can be served by GitHub Pages or any static host. On a public host the knowledge map works fully; the project workspace needs the local server.

## Layout

```
index.html            app shell
css/atlas.css         styles (light and dark)
js/engine.js          SVG diagrams, animated flow, walkthroughs
js/anim.js            principle animations, one per layer
js/app.js             routing and views
js/workspace.js       project tree, code viewer, tasks and runs
content/atlas.js      knowledge content
server/atlas_server.py  local server: static files + project API
workspace/            local projects and runs (git-ignored, except the example)
```
