import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

import { isolatedDatabase, isolatedWorkspace, sessionToken } from "./fixtures/isolated-workspace";

test.skip(!isolatedDatabase, "Requires an isolated PostgreSQL with the Gamebox schema");

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function gltf(count = 3, uri = "data:application/octet-stream;base64,AA==") {
  return JSON.stringify({
    asset: { version: "2.0" },
    buffers: [{ uri }],
    accessors: [{ count }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  });
}

function glb() {
  const data = gltf();
  const chunk = Buffer.from(data.padEnd(Math.ceil(data.length / 4) * 4, " "));
  const header = Buffer.alloc(20);
  header.write("glTF");
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(header.length + chunk.length, 8);
  header.writeUInt32LE(chunk.length, 12);
  header.write("JSON", 16);
  return Buffer.concat([header, chunk]);
}

test("Game lifecycle calls Go, protects sandbox ownership and can retry cleanup", async ({ request, baseURL }) => {
  const fixture = await isolatedWorkspace();
  const { db, orgA, orgB, gameA, gameB, projectA, projectB, anna } = fixture;
  const root = new URL(baseURL!);
  const host = `http://127.0.0.1:${Number(root.port) + 3}`;
  let serial = 0;
  let refuseDeletion = false;
  let failUpload = false;
  let lateSandbox = false;
  let leaseTaken = false;
  let pauseUpload: Promise<void> | undefined;
  let saving = false;
  const sandboxes = new Map<
    string,
    { id: string; state: string; toolboxProxyUrl: string; labels: { gameId: string } }
  >();
  const commands: string[] = [];
  const uploads: string[][] = [];
  const calls: string[] = [];
  const server = createServer(async (req, res) => {
    const target = new URL(req.url ?? "/", host);
    const raw = await body(req);
    const send = (data: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    calls.push(`${req.method} ${target.pathname}`);
    const sandboxID = /^\/api\/sandbox\/([^/]+)$/.exec(target.pathname)?.[1];
    if (target.pathname === "/api/sandbox" && req.method === "POST") {
      const data = JSON.parse(raw.toString());
      const id = `fixture-${++serial}`;
      const created = { id, state: "started", toolboxProxyUrl: `${host}/toolbox`, labels: data.labels };
      sandboxes.set(id, created);
      send(created);
    } else if (target.pathname === "/api/sandbox") {
      const { gameId } = JSON.parse(target.searchParams.get("labels") ?? "{}");
      send({ items: [...sandboxes.values()].filter(({ labels }) => labels.gameId === gameId), nextCursor: null });
    } else if (sandboxID && req.method === "GET") {
      const sandbox = sandboxes.get(sandboxID);
      send(sandbox ?? {}, sandbox ? 200 : 404);
    } else if (sandboxID && req.method === "DELETE") {
      if (refuseDeletion) return send({}, 500);
      const removed = sandboxes.get(sandboxID);
      sandboxes.delete(sandboxID);
      if (lateSandbox && removed) {
        lateSandbox = false;
        sandboxes.set("fixture-late", { ...removed, id: "fixture-late" });
      }
      send({}, removed ? 200 : 404);
    } else if (target.pathname.endsWith("/files/folder")) {
      send({});
    } else if (target.pathname.endsWith("/files/bulk-upload")) {
      const form = await new Response(raw, { headers: { "content-type": req.headers["content-type"]! } }).formData();
      uploads.push([...form].flatMap(([name, value]) => (name.endsWith(".path") ? [String(value)] : [])));
      if (pauseUpload) {
        saving = true;
        await pauseUpload;
      }
      send({}, failUpload ? 500 : 200);
    } else if (target.pathname.endsWith("/process/execute")) {
      const { command } = JSON.parse(raw.toString()) as { command: string };
      commands.push(command);
      let outcome = "ok";
      if (command.includes(" claim-write ")) {
        if (leaseTaken) outcome = "busy";
        else leaseTaken = true;
      } else if (command.includes(" release-write ")) {
        leaseTaken = false;
      }
      send({ exitCode: 0, result: JSON.stringify({ status: outcome }) });
    } else {
      send({}, 404);
    }
  });
  const headers = (org = orgA) => ({ authorization: `Bearer ${sessionToken(baseURL!, anna, org)}` });
  const file = (buffer: Buffer, name = "hero.gltf") => ({ name, mimeType: "application/octet-stream", buffer });
  const upload = (buffer: Buffer, name?: string, org = orgA) =>
    request.post(`/api/games/${gameA}/assets`, { multipart: { asset: file(buffer, name) }, headers: headers(org) });
  const create = (multipart: Record<string, string | ReturnType<typeof file>>) =>
    request.post("/api/games", { multipart, headers: headers() });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject).listen(Number(root.port) + 3, "127.0.0.1", resolve);
    });
    expect((await create({ prompt: "  " })).status()).toBe(400);
    expect(await (await create({ prompt: "Wrong project", projectId: projectB })).json()).toEqual({
      error: "projectUnavailable",
    });
    expect(
      await (await create({ prompt: "Wrong reference", references: JSON.stringify([{ gameId: gameB }]) })).json(),
    ).toEqual({
      error: "referenceUnavailable",
    });
    const made = await create({
      prompt: "  星港\n 演示  ",
      mode: "plan",
      projectId: projectA,
      references: JSON.stringify([{ gameId: gameA }]),
    });
    expect(made.status(), await made.text()).toBe(201);
    const { id: noAsset } = await made.json();
    const [game] = (
      await db.query("select title, messages, project_id, sandbox_id from games where id = $1", [noAsset])
    ).rows;
    expect(game).toMatchObject({
      title: "星港 演示",
      project_id: projectA,
      sandbox_id: null,
      messages: [{ role: "user", metadata: { gameboxMode: "plan", gameboxReferences: [{ gameId: gameA }] } }],
    });
    expect(game.messages).toHaveLength(1);
    expect(game.messages[0].parts[0].text).toBe("星港\n 演示");
    expect((await upload(Buffer.from(gltf()), "hero.gltf", orgB)).status()).toBe(404);
    expect(await (await upload(Buffer.from(gltf(3, "https://example.test/remote.bin")))).json()).toEqual({
      error: "invalidAsset",
    });
    expect(await (await upload(Buffer.from(gltf(300_003)))).json()).toEqual({ error: "assetTooComplex" });
    expect(await (await upload(Buffer.alloc((4 << 20) + 1))).json()).toEqual({ error: "assetTooLarge" });
    expect(calls).toEqual([]);

    const exact = Buffer.alloc(4 << 20, 32);
    exact.write(gltf());
    const uploaded = await upload(exact);
    expect(uploaded.status(), await uploaded.text()).toBe(200);
    expect((await uploaded.json()).path).toMatch(/^assets\/hero-[\da-f]{20}\.gltf$/);
    expect(uploads[0]).toHaveLength(20);
    expect(uploads[0].some((name) => name.endsWith("/index.html"))).toBe(true);
    expect(commands.map((command) => command.split("\n")[0]).join("\n")).toContain("claim-write");
    expect(commands.at(-1)?.split("\n")[0]).toContain("release-write");
    const release = Promise.withResolvers<void>();
    pauseUpload = release.promise;
    const first = upload(Buffer.from(gltf()));
    try {
      await expect.poll(() => saving).toBe(true);
      expect(await (await upload(Buffer.from(gltf()))).json()).toEqual({ error: "assetUploadFailed" });
    } finally {
      release.resolve();
      pauseUpload = undefined;
    }
    expect((await first).status()).toBe(200);

    failUpload = true;
    const failed = await create({ prompt: "Failed seed", asset: file(glb(), "hero.glb") });
    expect(await failed.json()).toEqual({ error: "assetUploadFailed" });
    expect(sandboxes.size).toBe(1);
    failUpload = false;
    const built = await create({ prompt: "With asset", asset: file(glb(), "hero.glb") });
    expect(built.status(), await built.text()).toBe(201);
    const { id: withAsset } = await built.json();
    const [seeded] = (await db.query("select sandbox_id, messages from games where id = $1", [withAsset])).rows;
    expect(seeded.messages[0].metadata.gameboxAsset).toMatch(/^assets\/hero-[\da-f]{20}\.glb$/);

    const remove = (org = orgA) => request.delete(`/api/games/${withAsset}`, { headers: headers(org) });
    const before = calls.length;
    expect((await remove(orgB)).status()).toBe(404);
    expect(calls).toHaveLength(before);
    refuseDeletion = true;
    expect((await remove()).status()).toBe(500);
    expect((await db.query("select id from games where id = $1", [withAsset])).rows).toEqual([{ id: withAsset }]);
    refuseDeletion = false;
    lateSandbox = true;
    expect((await remove()).status()).toBe(204);
    expect(sandboxes.has(seeded.sandbox_id)).toBe(false);
    expect(sandboxes.has("fixture-late")).toBe(false);
    expect((await db.query("select id from games where id = $1", [withAsset])).rows).toEqual([]);
  } finally {
    if (server.listening) await promisify(server.close.bind(server))();
    await fixture.clean();
  }
});

test("Go preview, versions and public play keep the live game and text share separate", async ({
  request,
  page,
  baseURL,
}) => {
  const fixture = await isolatedWorkspace();
  const { db, orgA, orgB, gameA, gameB, anna } = fixture;
  const port = Number(new URL(baseURL!).port) + 3;
  const sandboxID = "old-sandbox";
  const root = mkdtempSync(join(tmpdir(), "gamebox-go-version-"));
  const gameDir = join(root, "game");
  const files = join(gameDir, "index.html");
  mkdirSync(gameDir);
  writeFileSync(files, "<canvas>First game</canvas>");
  const script = readFileSync(new URL("../src/libs/daytona/game-versions.py", import.meta.url), "utf8");
  const version = (args: string[], input = script) =>
    execFileSync("python3", ["-", gameDir, ...args], { input, encoding: "utf8" });
  let stopped = true;
  let previewReady = false;
  let failPublic = true;
  let versionError = false;
  let signedPublic = 0;
  const firstSignature = Promise.withResolvers<void>();
  const calls: string[] = [];
  const server = createServer(async (req, res) => {
    const target = new URL(req.url ?? "/", baseURL);
    const send = (value: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };
    calls.push(target.pathname);
    const sandbox = `/api/sandbox/${sandboxID}`;
    if (target.pathname === sandbox) {
      return send({
        id: sandboxID,
        state: stopped ? "stopped" : "started",
        toolboxProxyUrl: `http://127.0.0.1:${port}/toolbox`,
      });
    }
    if (target.pathname === `${sandbox}/start` && req.method === "POST") {
      stopped = false;
      return send({});
    }
    if (target.pathname === `${sandbox}/ports/3000/signed-preview-url`) {
      expect(target.searchParams.get("expiresInSeconds")).toBe("3600");
      firstSignature.resolve();
      return previewReady ? send({ url: "https://private.gamebox.test/?signature=fixture" }) : send({}, 425);
    }
    if (target.pathname === `${sandbox}/ports/3001/signed-preview-url`) {
      expect(target.searchParams.get("expiresInSeconds")).toBe("3600");
      signedPublic++;
      return failPublic ? send({}, 503) : send({ url: "https://public.gamebox.test/" });
    }
    if (!target.pathname.endsWith("/process/execute")) return send({}, 404);
    const { command } = JSON.parse((await body(req)).toString()) as { command: string };
    const [first, ...lines] = command.trimEnd().split("\n");
    const args = /^python3 - '[^']+' (.+) <<'GAMEBOX_VERSIONS_PY'$/.exec(first)?.[1];
    if (args) {
      if (versionError) return send({ exitCode: 1, result: "fixture provider error" });
      const embedded = lines.slice(0, -1).join("\n");
      expect(embedded).toBe(script);
      return send({ exitCode: 0, result: version(args.split(" "), embedded) });
    }
    if (command.includes("http://localhost:3000/__gamebox_preview_health")) {
      expect(command).toContain("ThreadingHTTPServer");
      expect(command).toContain('"Cache-Control", "no-store"');
      const result = previewReady ? "reused" : "";
      await firstSignature.promise;
      previewReady = true;
      return send({ exitCode: 0, result });
    }
    expect(command).toContain("/.gamebox-versions/shared' 3001");
    expect(command).toContain("class PublicGameHandler");
    return send({ exitCode: 0, result: "" });
  });
  const headers = (org: string | null = orgA) => ({
    authorization: `Bearer ${sessionToken(baseURL!, anna, org ?? undefined)}`,
  });
  const previewURL = `/api/games/${gameA}/preview`;
  const versionURL = `/api/games/${gameA}/versions`;
  const change = (action: object, org = orgA) => request.post(versionURL, { data: action, headers: headers(org) });
  const readPreview = async () => {
    const response = await request.get(previewURL, { headers: headers() });
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    return response.json();
  };
  const action = (type: string, revision: string) => ({ action: type, revision });
  try {
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
    await db.query("update games set sandbox_id = $2, messages = $3 where id = $1", [
      gameA,
      sandboxID,
      JSON.stringify([{ id: "fixture-text", role: "user", parts: [{ type: "text", text: "Conversation only" }] }]),
    ]);
    for (const authHeaders of [{}, headers(null), headers(orgB)]) {
      expect((await request.get(previewURL, { headers: authHeaders })).status()).toBe(404);
      expect(
        (await request.post(versionURL, { data: action("restore", "a".repeat(64)), headers: authHeaders })).status(),
      ).toBe(404);
    }
    expect((await request.get("/api/games/not-a-uuid/preview", { headers: headers() })).status()).toBe(404);
    expect((await request.get(`/api/games/${gameB}/preview`, { headers: headers(orgB) })).status()).toBe(409);
    expect(
      (
        await request.post(`/api/games/${gameB}/versions`, {
          data: action("restore", "a".repeat(64)),
          headers: headers(orgB),
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await request.post(versionURL, { data: {}, headers: { ...headers(), "sec-fetch-site": "cross-site" } })
      ).status(),
    ).toBe(403);
    expect((await request.post(versionURL, { data: "{}", headers: headers() })).status()).toBe(415);
    expect((await change(action("restore", "invalid"))).status()).toBe(400);
    expect((await change({ action: "revoke", shareId: "wrong" })).status()).toBe(400);
    expect(calls).toEqual([]);

    const first = await readPreview();
    const firstRevision = first.versions.revision as string;
    expect(new URL(first.url).searchParams.get("revision")).toBe(firstRevision);
    expect(new URL(first.url).searchParams.get("signature")).toBe("fixture");
    expect(calls).toContain(`/api/sandbox/${sandboxID}/start`);
    expect(calls.filter((call) => call.includes("/ports/3000/"))).toHaveLength(2);
    versionError = true;
    expect(await readPreview()).not.toHaveProperty("versions");
    versionError = false;
    expect(await (await change(action("restore", firstRevision))).json()).toEqual({ error: "unavailable" });
    expect((await change(action("confirm", firstRevision))).status()).toBe(200);
    const publish = await change(action("publish", firstRevision));
    expect(publish.status()).toBe(200);
    const { shareId } = (await publish.json()).versions;
    writeFileSync(files, "<canvas>Unpublished edit</canvas>");
    expect(await (await change(action("restore", firstRevision))).json()).toEqual({ error: "stale" });
    const revision = (await readPreview()).versions.revision;
    const lease = randomUUID();
    version(["claim-write", lease]);
    expect(await (await change(action("restore", revision))).json()).toEqual({ error: "busy" });
    version(["release-write", lease]);
    expect((await change(action("restore", revision))).status()).toBe(200);
    expect(readFileSync(files, "utf8")).toBe("<canvas>First game</canvas>");
    expect(readFileSync(join(root, ".gamebox-versions", "shared", shareId, "index.html"), "utf8")).toBe(
      "<canvas>First game</canvas>",
    );
    const textShare = await request.post("/api/conversations", {
      data: { action: "share", gameId: gameA },
      headers: headers(),
    });
    expect(textShare.status()).toBe(200);
    const { id: textID } = await textShare.json();
    expect(await (await request.get(`/api/conversation-shares/${textID}`)).json()).toEqual({
      title: "Game A",
      transcript: [{ role: "user", text: "Conversation only" }],
    });
    expect((await request.get(`/api/conversation-shares/${shareId}`)).status()).toBe(404);
    expect((await request.get(`/api/public-games/${gameA}/${textID}`)).status()).toBe(404);
    expect(signedPublic).toBe(0);
    expect((await request.get(`/api/public-games/${gameA}/${shareId}`)).headers()["referrer-policy"]).toBe(
      "no-referrer",
    );
    expect(signedPublic).toBe(2);

    await page.route("https://**/*", (route) => route.abort());
    await page.setExtraHTTPHeaders({ "accept-language": "en-US" });
    const publicPath = `/play/${gameA}/${shareId}`;
    expect((await page.goto(publicPath))?.status()).toBe(200);
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    failPublic = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator("iframe")).toHaveAttribute("src", `https://public.gamebox.test/${shareId}/`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    await expect(page.getByText("Conversation only")).toHaveCount(0);
    expect((await change({ action: "revoke", shareId }, orgB)).status()).toBe(404);
    expect((await change({ action: "revoke", shareId })).status()).toBe(200);
    expect((await page.reload())?.status()).toBe(404);
    expect((await request.get(`/api/conversation-shares/${textID}`)).status()).toBe(200);
  } finally {
    await page.close();
    server.closeAllConnections();
    if (server.listening) await promisify(server.close.bind(server))();
    rmSync(root, { recursive: true, force: true });
    await fixture.clean();
  }
});
