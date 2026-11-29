import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import type { Sandbox } from "@daytona/sdk/v0";
import { z } from "zod";

import { GAME_DIR } from "@/libs/daytona/utils";
import { readGameAsset } from "@/libs/games/assets";
import { gameAssetPath, MAX_GAME_ASSET_BYTES } from "@/libs/games/chat-options";
import { describeError, logger } from "@/libs/observability";

const exporter = readFileSync("src/libs/games/skills/build-browser-game/export_blender_asset.py");
const coordinate = z.number().finite().min(-20).max(20);
const dimension = z.number().finite().min(0.03).max(20);

export const blenderAsset = z.object({
  name: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,47}$/)
    .describe("A lowercase filename without its extension."),
  parts: z
    .array(
      z.object({
        shape: z.enum(["box", "sphere", "cylinder", "cone"]),
        size: z.tuple([dimension, dimension, dimension]).describe("Width, height, depth in metres."),
        position: z
          .tuple([coordinate, coordinate, coordinate])
          .describe("Center in Three.js X, Y (up), Z coordinates."),
        yaw: z.number().finite().min(-360).max(360).optional().describe("Rotation around Y in degrees."),
        color: z
          .string()
          .regex(/^#[a-fA-F0-9]{6}$/)
          .describe("Hex color for the part."),
      }),
    )
    .min(1)
    .max(64),
});

export async function buildBlenderAsset(sandbox: Sandbox, spec: z.infer<typeof blenderAsset>) {
  return exportBlenderModel({
    sandbox,
    bytes: Buffer.from(JSON.stringify(spec)),
    file: "input.json",
    operation: "export",
    path: `assets/${spec.name}.glb`,
  });
}

export async function optimizeBlenderAsset(sandbox: Sandbox, assetPath: string) {
  try {
    const { bytes, file } = await readBlenderInput(sandbox, assetPath);
    return await exportBlenderModel({
      sandbox,
      bytes,
      file,
      operation: "optimize",
      path: assetPath.replace(/\.(glb|gltf)$/, "-baked.glb"),
    });
  } catch (error) {
    logger.warn("Could not optimize Blender asset", describeError(error));
    return { status: "failed" as const, message: "Could not read the original model or save the baked copy." };
  }
}

type BlenderInputFile = "input.json" | "model.glb" | "model.gltf";

async function exportBlenderModel({
  sandbox,
  bytes,
  file,
  operation,
  path,
}: {
  sandbox: Sandbox;
  bytes: Buffer;
  file: BlenderInputFile;
  operation: "export" | "optimize";
  path: string;
}) {
  return runBlender(sandbox, bytes, file, async ({ command, invoke, scratch }) => {
    const exported = await invoke(`${operation} ${scratch}/${file} ${scratch}/output.glb`, 120);
    const triangles = exported.result.match(/^GAMEBOX_TRIANGLES=(\d+)$/m)?.[1];
    if (exported.exitCode !== 0 || !triangles) {
      return {
        status: "failed" as const,
        message:
          exported.result.match(/^GAMEBOX_ASSET_ERROR=([^\r\n]{1,200})$/m)?.[1] ??
          "Blender could not bake, validate, or export this model.",
      };
    }
    const published = await command(
      `mkdir -p '${GAME_DIR}/assets' && mv -f ${scratch}/output.glb '${GAME_DIR}/${path}'`,
    );
    if (published.exitCode !== 0) throw new Error("Could not save the Blender asset");
    return {
      status: "ready" as const,
      path,
      triangles: Number(triangles),
      checks: ["Manifold mesh", "UVs inside the texture", "Ground-centered origin", "Baked WebP lighting", "Draco"],
    };
  });
}

const inspectionReport = z.object({ triangles: z.int().nonnegative(), issues: z.array(z.string()) });

async function readBlenderInput(sandbox: Sandbox, assetPath: string) {
  const target = `${GAME_DIR}/${gameAssetPath.parse(assetPath)}`;
  const info = await sandbox.fs.getFileDetails(target);
  if (info.isDir || info.size > MAX_GAME_ASSET_BYTES) throw new Error("Invalid model size");
  const bytes = await sandbox.fs.downloadFile(target, 45);
  await readGameAsset(new File([new Uint8Array(bytes)], assetPath.slice("assets/".length)));
  const file = assetPath.endsWith(".glb") ? "model.glb" : "model.gltf";
  return { bytes, file } as const;
}

export async function inspectBlenderAsset(sandbox: Sandbox, assetPath: string) {
  try {
    const { bytes, file } = await readBlenderInput(sandbox, assetPath);
    return await runBlender(sandbox, bytes, file, async ({ invoke, scratch }) => {
      const result = await invoke(`inspect ${scratch}/${file}`, 60);
      const report = result.result.match(/^GAMEBOX_INSPECTION=(.+)$/m)?.[1];
      if (result.exitCode !== 0 || !report) {
        return { status: "failed" as const, message: "Blender could not import this model for inspection." };
      }
      const { triangles, issues } = inspectionReport.parse(JSON.parse(report));
      return {
        status: issues.length ? ("needs_changes" as const) : ("passed" as const),
        path: assetPath,
        triangles,
        issues,
      };
    });
  } catch (error) {
    logger.warn("Could not inspect Blender asset", describeError(error));
    return {
      status: "failed" as const,
      message: "The model could not be read or validated. Use a self-contained GLB or glTF attachment.",
    };
  }
}

async function runBlender<T>(
  sandbox: Sandbox,
  source: Buffer,
  file: BlenderInputFile,
  run: (context: {
    command: (value: string, timeout?: number) => ReturnType<Sandbox["process"]["executeCommand"]>;
    invoke: (args: string, timeout: number) => ReturnType<Sandbox["process"]["executeCommand"]>;
    scratch: string;
  }) => Promise<T>,
) {
  const command = (value: string, timeout = 15) => sandbox.process.executeCommand(value, undefined, undefined, timeout);
  if ((await command("command -v blender")).exitCode !== 0) {
    return { status: "unavailable" as const, message: "Blender is unavailable in this game sandbox." };
  }

  const scratch = "/tmp/gamebox-blender-" + randomUUID();
  if ((await command(`mkdir -m 700 ${scratch}`)).exitCode !== 0) {
    throw new Error("Could not prepare the Blender directory");
  }
  try {
    await sandbox.fs.uploadFiles(
      [
        { source: exporter, destination: `${scratch}/asset.py` },
        { source, destination: `${scratch}/${file}` },
      ],
      45,
    );
    const invoke = (args: string, timeout: number) =>
      command(
        `blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python ${scratch}/asset.py -- ${args}`,
        timeout,
      );
    return await run({ command, invoke, scratch });
  } finally {
    try {
      await command("rm -rf " + scratch);
    } catch (error) {
      logger.warn("Could not clean up the Blender workspace", describeError(error));
    }
  }
}
