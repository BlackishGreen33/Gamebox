import { expect, it, vi } from "vitest";

import { readGameAsset } from "@/libs/games/assets";
import { MAX_GAME_ASSET_BYTES } from "@/libs/games/chat-options";

vi.mock("@/libs/daytona/utils", () => ({ GAME_DIR: "/game" }));

it("accepts embedded assets and rejects external resources, excess triangles, and oversized files", async () => {
  const model = (count: number, uri: string) =>
    new File(
      [
        JSON.stringify({
          asset: { version: "2.0" },
          buffers: [{ uri }],
          accessors: [{ count }],
          meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        }),
      ],
      "My Hero.gltf",
    );
  const embedded = "data:application/octet-stream;base64,AA==";

  const valid = model(300_000, embedded);
  const first = await readGameAsset(valid);
  expect(first.path).toMatch(/^assets\/My-Hero-[a-f0-9]{20}\.gltf$/);
  await expect(readGameAsset(valid)).resolves.toEqual(first);
  await expect(readGameAsset(model(300_003, embedded))).rejects.toMatchObject({ reason: "assetTooComplex" });
  await expect(readGameAsset(model(3, "mesh.bin"))).rejects.toMatchObject({ reason: "invalidAsset" });
  await expect(readGameAsset(new File([new ArrayBuffer(MAX_GAME_ASSET_BYTES + 1)], "hero.glb"))).rejects.toMatchObject({
    reason: "assetTooLarge",
  });
});

it("counts repeated meshes and glTF GPU instances toward the attachment limit", async () => {
  const model = (nodes: unknown[]) =>
    new File(
      [
        JSON.stringify({
          asset: { version: "2.0" },
          accessors: [{ count: 150_000 }, { count: 3 }],
          meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
          nodes,
        }),
      ],
      "scene.gltf",
    );

  await expect(readGameAsset(model([{ mesh: 0 }, { mesh: 0 }]))).resolves.toHaveProperty("path");
  await expect(readGameAsset(model([{ mesh: 0 }, { mesh: 0 }, { mesh: 0 }]))).rejects.toMatchObject({
    reason: "assetTooComplex",
  });
  const instances = { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 1 } } };
  await expect(readGameAsset(model([{ mesh: 0, extensions: instances }]))).rejects.toMatchObject({
    reason: "assetTooComplex",
  });
});

it.each(["EXT_meshopt_compression", "KHR_meshopt_compression"])(
  "accepts a required %s placeholder only when its compressed data is embedded",
  async (codec) => {
    const embedded = "data:application/octet-stream;base64,AA==";
    const model = (uri: string, required: boolean, rawView = false) =>
      new File(
        [
          JSON.stringify({
            asset: { version: "2.0" },
            buffers: [{ uri }, { byteLength: 36 }],
            bufferViews: [{ buffer: 1, extensions: { [codec]: { buffer: 0 } } }, ...(rawView ? [{ buffer: 1 }] : [])],
            extensionsRequired: required ? [codec] : [],
            accessors: [{ bufferView: 0, count: 3 }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
          }),
        ],
        "meshopt.gltf",
      );

    await expect(readGameAsset(model(embedded, true))).resolves.toHaveProperty("path");
    await expect(readGameAsset(model(embedded, false))).rejects.toMatchObject({ reason: "invalidAsset" });
    await expect(readGameAsset(model("mesh.bin", true))).rejects.toMatchObject({ reason: "invalidAsset" });
    await expect(readGameAsset(model(embedded, true, true))).rejects.toMatchObject({ reason: "invalidAsset" });
  },
);
