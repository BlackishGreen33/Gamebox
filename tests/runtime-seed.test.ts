import { access } from "node:fs/promises";

import { expect, it } from "vitest";

import { readRuntimeFiles } from "@/libs/games/seed";

it("maps the entry page and nested engine files into the same sandbox tree", async () => {
  const { files, folders } = await readRuntimeFiles("/sandbox/game");

  expect(folders).toContain("/sandbox/game/engine");
  expect(files.map(({ destination }) => destination)).toEqual(
    expect.arrayContaining([
      "/sandbox/game/index.html",
      "/sandbox/game/report.js",
      "/sandbox/game/welcome.js",
      "/sandbox/game/engine/index.js",
    ]),
  );
  await Promise.all(
    files.map(({ source }) => {
      if (typeof source !== "string") {
        throw new Error("Expected the runtime seed to upload a local file");
      }
      return access(source);
    }),
  );
});
