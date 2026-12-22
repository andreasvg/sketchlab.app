# Sketch Lab

A fast desktop diagram tool (think a tiny Figma/Excalidraw). Draw shapes, connect
them with auto-snapping lines, and drop in icons. Boards are `.sketchlab` files on
your disk. macOS is the supported platform for now; Linux and Windows come later.

The same code still builds as a website, where boards live in IndexedDB instead.

## Stack

- **Rendering:** [PixiJS v8](https://pixijs.com) (WebGL) — GPU-accelerated, render-on-demand.
- **State:** [nanostores](https://github.com/nanostores/nanostores) — tiny reactive atoms. **No React.**
- **Desktop shell:** Electron, packaged with electron-builder.
- **Persistence:** `.sketchlab` files on desktop; IndexedDB via `idb-keyval` on the web.
- **Sharing:** board JSON → `lz-string` compression → query string.
- **Build:** Vite + TypeScript. The web build ships as static files (served by nginx in the Dockerfile).

## Commands

```bash
npm install
npm run dev        # desktop app with hot reload (restart after editing electron/)
npm start          # desktop app from a production build
npm run dist:mac   # build "Sketch Lab.app" and a .dmg into release/ (run on a Mac)
npm test

npm run dev:web    # website dev server (http://localhost:5173)
npm run build      # type-check + production web build to dist/
npm run preview    # serve the production web build
```

`dist:mac` signs the app ad hoc, which is enough to run it on the Mac that built it.
Giving it to other people needs an Apple Developer ID and notarization: set
`build.mac.identity` and `hardenedRuntime` in `package.json`.

## Board files

Each window shows one board, and the file name is the board's name. Once a board has a
file, edits save to it automatically; a new board asks where to go on the first ⌘S or
when you close it. If another app changes the file while it's open, Sketch Lab asks
before replacing it.

A `.sketchlab` file is indented JSON (`src/persistence/boardFile.ts`) with a `version`
number, so it works well in git. Dropped-in images are embedded.

## Claude Code skill (generate diagrams into Sketch Lab)

Agents can emit Sketch Lab `GeneratedGraph` JSON and open it with a `?g=` URL.
The skill is hosted with the app:

- Skill file: https://sketchlab.webdevcody.com/skills/sketch-lab/SKILL.md

Install into Claude Code:

```bash
mkdir -p ~/.claude/skills/sketch-lab
curl -fsSL https://sketchlab.webdevcody.com/skills/sketch-lab/SKILL.md \
  -o ~/.claude/skills/sketch-lab/SKILL.md
```

Then restart Claude Code and ask for a Sketch Lab diagram. The agent builds
`https://sketchlab.webdevcody.com/?g=<uri-encoded-json>` and opens it.

## How performance is kept flat with many shapes

- **Dirty-set updates, not full diffs.** Actions mutate the nanostore *and* tell the
  renderer exactly which node/edge ids changed (`scene.updateNode(id)`). Dragging one
  of thousands of shapes touches only that node + its incident edges.
- **Render-on-demand.** The Pixi ticker is stopped; `app.render()` is scheduled once
  per animation frame only when something is dirty.
- **Per-view redraw guards.** A shape's `Graphics` is only re-tessellated when its
  geometry/style actually changes; moving it just sets a container transform.
- **All hit-testing in world space** (not Pixi's event tree), so selection/marquee/
  connect/resize are O(changed), and the camera is a single container transform.

## Architecture

```
electron/       main process: windows, file dialogs, reading/writing files (main.ts,
                files.ts), menu (menu.ts), renderer bridge (preload.cts, api.cts)
src/
  desktop/      renderer side of the desktop app: when to save, menu commands
  state/        types, nanostore atoms (store.ts), mutation actions (actions.ts)
  render/       Pixi scene singleton (scene.ts), shape/edge view builders,
                geometry/snapping math, vector icon registry
  interaction/  controller.ts (pointer/keyboard state machine), camera, viewport,
                text-editor overlay, "/" icon palette
  persistence/  .sketchlab format (boardFile.ts); web: IndexedDB (db.ts), autosave, URL share
  ui/           dashboard, editor chrome (toolbar/colors/zoom), DOM helpers, router
  main.ts       starts the desktop app, or on the web a hash router: editor (#/board/:id), ?b= board share, ?g= GeneratedGraph import
```

## Shortcuts

`V` select · `T` text · `R` rectangle · `O` circle · `L` connector line ·
`A` arrow (directed edge) · `M` move / pan · `/` icon palette (~80 architecture icons) ·
`⌫`/`Delete` delete selection · `⌘/Ctrl+C/X/V` copy / cut / paste · `⌘/Ctrl+Z` undo ·
`⌘/Ctrl+Shift+Z` (or `Ctrl+Y`) redo · `⌘/Ctrl+G` / `⌘/Ctrl+Shift+G` group / ungroup · scroll to pan · ⌘/Ctrl+scroll to zoom · space-drag to pan.

Double-click empty canvas to drop a text object · double-click a shape/line to edit
its text/label · drop an image file onto the canvas to add it · drag a selected line's
center handle to bend it · resize handles keep a locked aspect ratio (square for shapes,
natural ratio for images).
