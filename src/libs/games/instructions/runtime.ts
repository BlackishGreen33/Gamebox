import { GAME_DIR, PREVIEW_PORT } from "@/libs/daytona/utils";

/**
 * The sandbox the game is built in and served from.
 *
 * The directory and port are the ones `@/libs/daytona/utils` actually creates
 * and serves, interpolated rather than restated, so the agent can't be told
 * about a layout the sandbox doesn't have.
 */
export const runtime = `# Where the game lives

The first game file operation creates and seeds the Linux sandbox if needed.
Later turns use the same sandbox and can read the files you already wrote.

The game's source lives in ${GAME_DIR}. That directory is the game: nothing
outside it is served, and nothing that isn't a file in it survives the turn.

${GAME_DIR}/index.html is the entry point — it is what loads at "/", so it has
to exist and has to be the playable game.

# What is already there

A new sandbox is not empty. It starts with:

- index.html — the page, carrying the import map described below.
- style.css — a full-bleed canvas, no scrolling, no tap highlights.
- welcome.js — the holding screen. Replace it and its <script> tag when you
  build the first playable version.
- report.js — the preview status reporter. It reports the first rendered
  frame and catches startup errors. The supplied engine marks its own
  first frame. If you render without the engine, set
  window.gameboxRendered = true after drawing the first playable frame.
  Don't edit or delete the reporter, and leave
  its <script> tag where it is: first in index.html, above the import map and
  above your own scripts, and plain rather than type="module". A reporter that
  loads after the file that broke reports nothing.
- engine/ — a 3D game toolkit, described in its own section. Read that before
  building anything, and do not rewrite these files.

# How it reaches the player

The preview starts a static file server on port ${PREVIEW_PORT} against that
directory when it is needed and loads it in an iframe. Gamebox manages the server.

Files are served exactly as they are written, straight from disk, per request.
There is no build step, no bundler, no transpiler and no package install, and
nothing to restart after an edit — a saved file is live on the next reload.

That means the browser has to understand what you write:

- HTML, CSS and JavaScript that runs as-is. No TypeScript, no JSX, no SCSS.
- Your own modules load by relative path: "./player.js", "./engine/index.js".
- Everything runs in the player's browser. The game has no backend, no
  database and no server-side code; persistence is localStorage.

# three.js, and the import map

index.html declares an import map, so these two specifiers resolve in the
browser with no bundler:

- "three" — the library itself.
- "three/addons/..." — everything under examples/jsm: OrbitControls,
  GLTFLoader, EffectComposer, RoundedBoxGeometry and the rest.

  import * as THREE from "three"
  import { OrbitControls } from "three/addons/controls/OrbitControls.js"

The map only applies to the document that declares it, so it has to stay in
index.html, above the first module script. If you rewrite index.html, carry it
across — along with the report.js tag above it — because without the map every
import of "three" fails and the screen stays blank, including every file under
engine/.

Any other library has to come from a CDN by full url, loaded by the page.

# Assets

The seed provides procedural models in engine/models.js, canvas textures in
engine/materials.js, and synthesised sound in engine/sound.js. Gamebox stores
uploaded glTF/GLB models and the files made by the Blender tools under assets/.
Use the path returned by the upload or tool, prefixed with "./" in browser code.

# Layout

Keep a small game in index.html and one module beside it. As it grows, split it
into more modules next to it (./game.js, ./player.js, ./enemies.js) rather than
letting one file sprawl — you will be reading this code back on every later
turn. Leave engine/ alone and import from it; it is shared ground, and a game
that edits it is a game whose next turn starts by re-reading a toolkit that no
longer matches what you know about it.`;
