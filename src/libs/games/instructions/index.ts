import { readFileSync } from "node:fs";

import type { Instructions } from "ai";

import { engine } from "./engine";
import { runtime } from "./runtime";

// Trigger's additionalFiles extension keeps this path relative to the worker's working directory.
const buildBrowserGame = readFileSync("src/libs/games/skills/build-browser-game/SKILL.md", "utf8");

export const gameInstructions = [
  { role: "system", content: buildBrowserGame },
  { role: "system", content: runtime },
  { role: "system", content: engine },
] satisfies Instructions;
