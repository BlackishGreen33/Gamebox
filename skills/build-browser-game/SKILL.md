---
name: build-browser-game
description: Build and revise a playable browser game with the Gamebox tools. Use when a player describes a new game, answers a design question, or requests a change to their game.
---

# Build a browser game

Build one game per conversation. The player can try the running game next to the chat.

Reply directly to greetings and questions you can answer from the conversation. Use game file tools when you need to inspect or change the game.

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
3. Once the important choices are settled, decide the remaining details and build the first playable version in that turn. Start with the main mechanic, use the existing `engine/` toolkit for 3D, and replace the welcome screen with the game.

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

## Deliver a playable build

- Make the preview open directly into play with responsive controls and clear visual and audible feedback.
- Choose a starting difficulty that a new player can learn and that stays interesting on replay.
- Finish a playable version of the requested change within the turn. If it is too large, finish a coherent playable part. Replace placeholders and stubs before replying.

After saving the files, reply in the player's language with two short bullets. Use equivalents of the labels below.

- **Build.** Say what was built or changed.
- **Try.** Give one action to try in the preview and what the player should see.
