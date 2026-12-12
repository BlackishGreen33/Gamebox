import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Sandbox } from "@daytona/sdk/v0";
import { z } from "zod";

import { GAME_DIR } from "@/libs/daytona/utils";
import { type GameVersionAction, gameVersionActionSchema, gameVersionsSchema } from "@/libs/games/version-contract";
import { describeError, logger } from "@/libs/observability";

const resultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), versions: gameVersionsSchema.optional() }),
  z.object({ status: z.enum(["stale", "busy", "unavailable"]) }),
]);

export const PUBLIC_GAME_ROOT = path.posix.join(GAME_DIR, "../.gamebox-versions/shared");

async function runVersionCommand(sandbox: Sandbox, args: readonly string[]) {
  const script = await readFile("src/libs/daytona/game-versions.py", "utf8");
  const result = await sandbox.process.executeCommand(
    `python3 - '${GAME_DIR}' ${args.join(" ")} <<'GAMEBOX_VERSIONS_PY'\n${script}\nGAMEBOX_VERSIONS_PY`,
    undefined,
    undefined,
    40,
  );
  if (result.exitCode !== 0) throw new Error("The sandbox could not manage game versions");
  return resultSchema.parse(JSON.parse(result.result));
}

export async function readGameVersions(sandbox: Sandbox) {
  const result = await runVersionCommand(sandbox, ["status"]);
  return result.status === "ok" ? result.versions : undefined;
}

export function changeGameVersion(sandbox: Sandbox, input: GameVersionAction) {
  const action = gameVersionActionSchema.parse(input);
  return runVersionCommand(sandbox, [action.action, action.action === "revoke" ? action.shareId : action.revision]);
}

export async function hasPublishedGame(sandbox: Sandbox, shareId: string) {
  return (await runVersionCommand(sandbox, ["public", z.uuidv4().parse(shareId)])).status === "ok";
}

export function gameWriteLease(sandbox: Sandbox, leaseSeconds?: 1200) {
  const id = randomUUID();
  return {
    async claim() {
      const args = leaseSeconds ? ["claim-write", id, String(leaseSeconds)] : ["claim-write", id];
      return (await runVersionCommand(sandbox, args)).status === "ok";
    },
    async release() {
      try {
        await runVersionCommand(sandbox, ["release-write", id]);
      } catch (error) {
        logger.warn("Could not release game write lease", { "sandbox.id": sandbox.id, ...describeError(error) });
      }
    },
  };
}
