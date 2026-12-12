import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";
import { z } from "zod";

const script = readFileSync(new URL("../src/libs/daytona/game-versions.py", import.meta.url), "utf8");
const responseSchema = z.object({
  status: z.enum(["ok", "stale", "unavailable", "busy"]),
  versions: z.unknown().optional(),
});
const versionsSchema = z.object({
  revision: z.string().regex(/^[0-9a-f]{64}$/),
  canRestore: z.boolean(),
  canPublish: z.boolean(),
  shareId: z.uuidv4().nullable(),
  checkpointable: z.boolean(),
});

function run(game: string, command: string, ...args: string[]) {
  const output = execFileSync("python3", ["-", game, command, ...args], {
    input: script,
    encoding: "utf8",
  });
  return responseSchema.parse(JSON.parse(output));
}

function versions(game: string, command = "status", key?: string) {
  const result = key === undefined ? run(game, command) : run(game, command, key);
  expect(result.status).toBe("ok");
  return versionsSchema.parse(result.versions);
}

it("restores verified files and keeps a published version fixed", () => {
  const root = mkdtempSync(join(tmpdir(), "gamebox-versions-"));
  const game = join(root, "game");
  const index = join(game, "index.html");
  const assets = join(game, "assets");
  const shared = join(root, ".gamebox-versions", "shared");

  try {
    cpSync(new URL("../src/libs/games/runtime", import.meta.url), game, { recursive: true });
    const seed = versions(game);
    expect(seed).toMatchObject({ checkpointable: false, canRestore: false, canPublish: false });
    expect(run(game, "confirm", seed.revision)).toEqual({ status: "unavailable" });

    mkdirSync(assets);
    writeFileSync(index, "<canvas>First version</canvas>");
    writeFileSync(join(assets, "first.glb"), Buffer.from([0, 1, 2, 3]));
    const first = versions(game);
    expect(run(game, "confirm", seed.revision)).toEqual({ status: "stale" });
    expect(versions(game, "confirm", first.revision)).toMatchObject({ canRestore: false, canPublish: true });

    writeFileSync(index, "<canvas>First version</canvas>");
    expect(run(game, "confirm", first.revision)).toEqual({ status: "stale" });
    const same = versions(game);
    expect(versions(game, "confirm", same.revision).canRestore).toBe(false);

    const shareId = z.uuidv4().parse(versions(game, "publish", same.revision).shareId);
    expect(readdirSync(shared)).toEqual([shareId]);
    expect(run(game, "public", shareId)).toEqual({ status: "ok" });
    expect(run(game, "public", "../history.json")).toEqual({ status: "unavailable" });

    const writer = randomUUID();
    const otherWriter = randomUUID();
    expect(run(game, "claim-write", writer, "1200")).toEqual({ status: "ok" });
    expect(run(game, "claim-write", writer, "300")).toEqual({ status: "ok" });
    expect(run(game, "claim-write", otherWriter)).toEqual({ status: "busy" });
    expect(run(game, "release-write", otherWriter)).toEqual({ status: "busy" });

    writeFileSync(index, "<canvas>Second version</canvas>");
    rmSync(join(assets, "first.glb"));
    writeFileSync(join(assets, "second.glb"), Buffer.from([3, 2, 1]));
    const second = versions(game);
    expect(run(game, "public", shareId)).toEqual({ status: "ok" });
    for (const command of ["confirm", "restore", "publish"]) {
      expect(run(game, command, second.revision)).toEqual({ status: "busy" });
    }
    expect(run(game, "release-write", writer)).toEqual({ status: "ok" });
    expect(run(game, "restore", same.revision)).toEqual({ status: "stale" });
    expect(versions(game, "confirm", second.revision)).toMatchObject({ canRestore: true, canPublish: true, shareId });
    expect(versions(game, "publish", second.revision).shareId).toBe(shareId);
    expect(readFileSync(join(shared, shareId, "index.html"), "utf8")).toBe("<canvas>First version</canvas>");

    const outside = join(root, "not-a-game-file");
    writeFileSync(outside, "Private");
    symlinkSync(outside, join(assets, "outside"));
    rmSync(index);
    const broken = versions(game);
    expect(broken).toMatchObject({ checkpointable: false, canRestore: true });
    expect(run(game, "confirm", broken.revision)).toEqual({ status: "unavailable" });

    const restoredSecond = versions(game, "restore", broken.revision);
    expect(readFileSync(index, "utf8")).toBe("<canvas>Second version</canvas>");
    expect(readdirSync(assets)).toEqual(["second.glb"]);
    expect(restoredSecond.canRestore).toBe(true);

    expect(versions(game, "restore", restoredSecond.revision)).toMatchObject({ canRestore: false, canPublish: true });
    expect(readFileSync(index, "utf8")).toBe("<canvas>First version</canvas>");
    expect(readdirSync(assets)).toEqual(["first.glb"]);
    expect(readFileSync(join(assets, "first.glb"))).toEqual(Buffer.from([0, 1, 2, 3]));
    expect(readFileSync(outside, "utf8")).toBe("Private");

    expect(run(game, "claim-write", writer)).toEqual({ status: "ok" });
    expect(run(game, "revoke", shareId)).toEqual({ status: "ok" });
    expect(run(game, "release-write", writer)).toEqual({ status: "ok" });
    expect(versions(game).shareId).toBeNull();
    expect(run(game, "public", shareId)).toEqual({ status: "unavailable" });
    expect(readdirSync(shared)).toEqual([]);
    expect(versions(game, "publish", versions(game).revision).shareId).not.toBe(shareId);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("repairs an interrupted restore before reading the next version", () => {
  const root = mkdtempSync(join(tmpdir(), "gamebox-restore-"));
  const game = join(root, "game");
  const state = join(root, ".gamebox-versions");
  const staging = join(state, "restore");
  try {
    mkdirSync(game);
    writeFileSync(join(game, "index.html"), "<canvas>Saved</canvas>");
    versions(game, "confirm", versions(game).revision);
    writeFileSync(join(game, "index.html"), "Interrupted edit");

    const [digest] = readdirSync(join(state, "checkpoints"));
    mkdirSync(staging);
    cpSync(join(state, "checkpoints", digest), join(staging, "new"), { recursive: true });
    writeFileSync(join(staging, "target"), digest);
    renameSync(game, join(staging, "old"));

    expect(versions(game).canRestore).toBe(true);
    expect(readFileSync(join(game, "index.html"), "utf8")).toBe("Interrupted edit");
    expect(readdirSync(state)).not.toContain("restore");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("serves only the published prefix without caching or directory indexes", async () => {
  const root = mkdtempSync(join(tmpdir(), "gamebox-public-"));
  const shareId = randomUUID();
  const server = spawn("python3", ["-", root, "0"], { stdio: ["pipe", "pipe", "pipe"] });
  const stopped = once(server, "exit");
  try {
    mkdirSync(join(root, shareId, "assets"), { recursive: true });
    writeFileSync(join(root, shareId, "index.html"), "<canvas>Published</canvas>");
    writeFileSync(join(root, shareId, "assets", "ship.bin"), Buffer.from([2, 1, 0]));
    mkdirSync(join(root, "unpublished"));
    writeFileSync(join(root, "unpublished", "index.html"), "Private");
    server.stdin.end(readFileSync(new URL("../src/libs/daytona/serve-public-game.py", import.meta.url)));

    const [start] = await once(server.stdout, "data", { signal: AbortSignal.timeout(3000) });
    const port = z.coerce.number().int().positive().parse(String(start).trim());
    const request = (path: string) => fetch(new URL(path, "http://127.0.0.1:" + port));

    expect((await request("/healthz")).status).toBe(200);
    expect((await request("/")).status).toBe(404);
    expect((await request("/unpublished/")).status).toBe(404);
    expect((await request("/" + shareId + "/assets/")).status).toBe(404);
    const page = await request("/" + shareId + "/");
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(await page.text()).toBe("<canvas>Published</canvas>");
    const asset = await request("/" + shareId + "/assets/ship.bin");
    expect(Buffer.from(await asset.arrayBuffer())).toEqual(Buffer.from([2, 1, 0]));

    renameSync(join(root, shareId), join(root, "revoked"));
    expect((await request("/" + shareId + "/")).status).toBe(404);
  } finally {
    server.kill();
    await stopped;
    rmSync(root, { recursive: true, force: true });
  }
});
