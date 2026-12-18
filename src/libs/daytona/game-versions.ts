import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import type { Sandbox } from "@daytona/sdk/v0";
import { z } from "zod";

import { GAME_DIR } from "@/libs/daytona/utils";
import { describeError, logger } from "@/libs/observability";

const resultSchema = z.object({ status: z.enum(["ok", "stale", "busy", "unavailable"]) });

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
