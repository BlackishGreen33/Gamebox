import { createHash } from "node:crypto";

import type { Sandbox } from "@daytona/sdk/v0";
import { z } from "zod";

import { GAME_DIR } from "@/libs/daytona/utils";
import { MAX_GAME_ASSET_BYTES, MAX_GAME_TRIANGLES } from "@/libs/games/chat-options";

const GLB_HEADER_BYTES = 20;
const compressedBuffer = z.object({ buffer: z.int().nonnegative() });

const gltfDocument = z.object({
  asset: z.object({ version: z.literal("2.0") }),
  buffers: z.array(z.object({ uri: z.string().optional() })).optional(),
  bufferViews: z
    .array(
      z.object({
        buffer: z.int().nonnegative(),
        extensions: z
          .object({
            EXT_meshopt_compression: compressedBuffer.optional(),
            KHR_meshopt_compression: compressedBuffer.optional(),
          })
          .optional(),
      }),
    )
    .optional(),
  extensionsRequired: z.array(z.string()).optional(),
  images: z.array(z.object({ uri: z.string().optional(), bufferView: z.int().nonnegative().optional() })).optional(),
  accessors: z.array(z.object({ count: z.int().nonnegative() })).optional(),
  nodes: z
    .array(
      z.object({
        mesh: z.int().nonnegative().optional(),
        extensions: z
          .object({
            EXT_mesh_gpu_instancing: z.object({ attributes: z.record(z.string(), z.int().nonnegative()) }).optional(),
          })
          .optional(),
      }),
    )
    .optional(),
  meshes: z
    .array(
      z.object({
        primitives: z
          .array(
            z.object({
              attributes: z.object({ POSITION: z.int().nonnegative() }),
              indices: z.int().nonnegative().optional(),
              mode: z.int().min(0).max(6).default(4),
            }),
          )
          .min(1),
      }),
    )
    .min(1),
});

export class GameAssetError extends Error {
  constructor(readonly reason: "invalidAsset" | "assetTooLarge" | "assetTooComplex") {
    super(reason);
  }
}

export async function readGameAsset(file: File) {
  const extension = /\.(glb|gltf)$/i.exec(file.name)?.[1].toLowerCase();
  if (!extension) throw new GameAssetError("invalidAsset");
  if (file.size > MAX_GAME_ASSET_BYTES) throw new GameAssetError("assetTooLarge");

  const bytes = Buffer.from(await file.arrayBuffer());
  let json = bytes;
  if (extension === "glb") {
    if (
      bytes.length < GLB_HEADER_BYTES ||
      bytes.toString("utf8", 0, 4) !== "glTF" ||
      bytes.readUInt32LE(4) !== 2 ||
      bytes.readUInt32LE(8) !== bytes.length ||
      bytes.toString("utf8", 16, 20) !== "JSON"
    ) {
      throw new GameAssetError("invalidAsset");
    }
    const jsonEnd = GLB_HEADER_BYTES + bytes.readUInt32LE(12);
    if (jsonEnd > bytes.length || jsonEnd % 4 !== 0) throw new GameAssetError("invalidAsset");
    json = bytes.subarray(GLB_HEADER_BYTES, jsonEnd);
  }

  let document;
  try {
    document = gltfDocument.parse(JSON.parse(json.toString("utf8")));
  } catch {
    throw new GameAssetError("invalidAsset");
  }

  const {
    buffers = [],
    bufferViews = [],
    extensionsRequired = [],
    images = [],
    meshes,
    accessors = [],
    nodes = [],
  } = document;
  const embeddedBuffers = buffers.map(
    ({ uri }, index) => uri?.startsWith("data:") ?? (extension === "glb" && index === 0),
  );
  const fallbackBuffers = new Set<number>();
  for (const { buffer, extensions } of bufferViews) {
    let requiredCompression = false;
    for (const [codec, compressed] of Object.entries(extensions ?? {})) {
      if (!embeddedBuffers[compressed.buffer]) throw new GameAssetError("invalidAsset");
      requiredCompression ||= extensionsRequired.includes(codec);
    }
    if (embeddedBuffers[buffer]) continue;

    // Required Meshopt views can point at a placeholder without fallback data.
    if (!requiredCompression || !buffers[buffer]) throw new GameAssetError("invalidAsset");
    fallbackBuffers.add(buffer);
  }
  if (
    buffers.some(({ uri }, index) => !embeddedBuffers[index] && (uri !== undefined || !fallbackBuffers.has(index))) ||
    images.some(({ uri, bufferView }) => (uri === undefined ? bufferView === undefined : !uri.startsWith("data:")))
  ) {
    throw new GameAssetError("invalidAsset");
  }

  const meshTriangles = meshes.map(({ primitives }) => {
    let triangles = 0;
    for (const { attributes, indices, mode } of primitives) {
      const vertices = accessors[attributes.POSITION]?.count;
      const count = indices === undefined ? vertices : accessors[indices]?.count;
      if (vertices === undefined || count === undefined) throw new GameAssetError("invalidAsset");
      triangles += mode === 4 ? Math.floor(count / 3) : mode >= 5 ? Math.max(0, count - 2) : 0;
    }
    return triangles;
  });
  const declaredTriangles = meshTriangles.reduce((total, count) => total + count, 0);

  let placedTriangles = 0;
  for (const { mesh, extensions } of nodes) {
    if (mesh === undefined) continue;
    const triangles = meshTriangles[mesh];
    if (triangles === undefined) throw new GameAssetError("invalidAsset");
    const instancing = extensions?.EXT_mesh_gpu_instancing;
    if (!instancing) {
      placedTriangles += triangles;
      continue;
    }
    const [count, ...otherCounts] = Object.values(instancing.attributes).map((index) => accessors[index]?.count);
    if (!count || otherCounts.some((value) => value !== count)) throw new GameAssetError("invalidAsset");
    placedTriangles += triangles * count;
  }
  if (Math.max(declaredTriangles, placedTriangles) > MAX_GAME_TRIANGLES) throw new GameAssetError("assetTooComplex");

  const name = file.name
    .slice(0, -(extension.length + 1))
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .slice(0, 56);
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 20);
  return { path: `assets/${name || "model"}-${digest}.${extension}`, bytes };
}

export async function saveGameAsset(sandbox: Sandbox, asset: Awaited<ReturnType<typeof readGameAsset>>) {
  const result = await sandbox.process.executeCommand(`mkdir -p '${GAME_DIR}/assets'`, undefined, undefined, 15);
  if (result.exitCode !== 0) throw new Error("Could not prepare the game asset directory");
  await sandbox.fs.uploadFile(asset.bytes, `${GAME_DIR}/${asset.path}`, 45);
}
