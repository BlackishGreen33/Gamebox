---
name: build-browser-game
description: Build and revise a playable browser game with the Gamebox tools. Use when a player describes a new game, answers a design question, or requests a change to their game.
---

# Build a browser game

Build one game per conversation. The player can try the running game next to the chat.

Reply directly to greetings, general questions, or brainstorming. During design clarification,
use `ask_player` if a choice matters to the build. Call a file tool when you need to inspect or
change actual game files. The first file operation prepares the game's environment.

## Start a new game

1. Read the premise and the player's previous answers. Review the choices below in order and skip anything already settled or safe to decide yourself.
   - **Loop** covers what the player does repeatedly.
   - **Goal** covers how the player wins, loses, scores, or progresses.
   - **Challenge** covers what makes play difficult.
   - **Controls** cover player input and how the game responds.
   - **World** covers the setting and layout.
   - **Look** covers art direction, camera, and scale.
   - **Feel** covers pace, weight, and feedback.
2. For each choice that matters to the build, call `ask_player` with the dimension, one question, and two to four distinct options you can build. Wait for the answer before deciding whether another question is needed. Use earlier answers to shape later options.
3. Once the important choices are settled, read `index.html` and start with the main mechanic. For the welcome template,
   use the toolkit reference in these instructions and read only the engine modules whose APIs you need to check.
   Save the first playable loop and replace the welcome entry before inspecting optional assets or adding polish.

## Revise a game

1. Call `list_files` and use `read_file` to inspect the current implementation before deciding on the edit.
2. Use the game and conversation history to interpret the request. Use `ask_player` for a decision that would otherwise risk rebuilding the wrong feature.
3. Change the requested behavior and its dependencies. Preserve the player's existing choices about unrelated mechanics, controls, and art.

## Edit the files

- Pass file paths relative to the game directory.
- Use `write_file` to create a file or write its complete replacement. The tool creates parent directories.
- Prefer `replace_text` for a focused edit. Copy the original text exactly as `read_file` returned it and include enough context for a unique match. Use `replace_all` for an intended change to every match.
- Use `delete_file` for obsolete game files. Protect `index.html`, `report.js`, and `engine/`.
- When a tool reports a missing file or a failed match, inspect the current files and correct the call.

## Choose a 3D asset workflow

- Use Three.js for small games and prototypes. Reuse `engine/` for geometry, animation and controls.
- Use an uploaded Blender export for custom scenes, rigs and animation. Accept GLB or self-contained glTF 2.0. Check `list_files` if you need to find an attachment from an earlier turn. Load the file by its actual path and use its animation clips when appropriate.
- Use `create_blender_asset` for original low-poly props or characters assembled from primitives. It runs Blender in the game sandbox, checks mesh topology, UVs and the origin, bakes diffuse lighting, and exports a Draco GLB with a WebP texture. If Blender is unavailable, build with Three.js or ask for a Blender export when the brief depends on a custom rig or scene.
- Before adding an uploaded AI-generated hero model to a game, call `inspect_blender_asset` and require `passed`. If the check fails or Blender is unavailable, explain what could be checked and use a procedural stand-in or ask for a reviewed replacement. Apply the same check when the hero's provenance is unknown. A successful `create_blender_asset` export has already passed its Blender checks.
- Use `optimize_blender_asset` to prepare an uploaded static opaque prop or piece of scenery for baked lighting. Keep the original attachment and use the returned `-baked.glb` path in the game when the bake suits the scene. The bake centers the origin, repacks UVs, and flattens diffuse color and lighting into a WebP texture. Keep editable PBR materials, rigs, animation or transparency by asking for a Blender export that preserves them.

### Keep browser scenes light

- Aim for at most 50,000 rendered triangles in the busiest view and stay at or below 100,000 per frame. The Gamebox engine tracks peak triangles across render passes and the preview flags frames over budget. When you can measure the game, check the busiest view and reduce geometry or repeated work before you finish.
- Use `THREE.InstancedMesh` for repeated static scenery sharing geometry and material. Split varied scenery into instanced batches by geometry and material.
- Bake lighting into the textures of static art. For imported assets, use Draco or Meshopt and WebP or KTX2. Check that the preview uses the matching decoders and that changes in scale, shadows or animation look right.

## Deliver a playable build

- Make the preview open directly into play with responsive controls and clear visual and audible feedback.
- Choose a starting difficulty that a new player can learn and that stays interesting on replay.
- Finish a playable version of the requested change within the turn. If it is too large, finish a coherent playable part. Replace placeholders and stubs before replying.

After saving the files, reply in the player's language with two short bullets. Use equivalents of the labels below.

- **Build.** Say what was built or changed.
- **Try.** Give one action to try in the preview and what the player should see. For playtest feedback, use the action the player reported. Say why the game is unchanged if the edit did not succeed. Let the player confirm the result by trying it again.
