import { expect, test } from "@playwright/test";

import { REFERENCE_CONTEXT_PREFIX } from "../src/libs/games/conversation-reference";
import { isolatedDatabase, isolatedWorkspace, sessionToken } from "./fixtures/isolated-workspace";

test.skip(!isolatedDatabase, "Requires an isolated PostgreSQL with the Gamebox schema");

test("Go references, branches and public text snapshots retain their boundaries", async ({
  request,
  page,
  baseURL,
}) => {
  const fixture = await isolatedWorkspace();
  const { db, orgA, orgB, gameA, gameB, projectA, anna } = fixture;
  const origin = baseURL!;
  const post = (data: object, org: string | null = orgA) =>
    request.post("/api/conversations", {
      data,
      headers: { authorization: `Bearer ${sessionToken(origin, anna, org ?? undefined)}` },
    });
  const source = { gameId: gameA.toUpperCase(), messageId: "m-last-visible" };
  const share = (action: string, org?: string) => post({ action, gameId: gameA }, org);
  const saved = [
    { id: "m-system", role: "system", parts: [{ type: "text", text: "private system instructions" }] },
    {
      id: "m-start",
      role: "user",
      parts: [
        { type: "text", text: "遊戲主題 🎮" },
        { type: "text", text: REFERENCE_CONTEXT_PREFIX + "inherited hidden source" },
      ],
      metadata: { gameboxMode: "plan", gameboxAsset: "assets/fixture.glb" },
    },
    {
      id: "m-last-visible",
      role: "assistant",
      parts: [
        { type: "text", text: "Choose a world" },
        {
          type: "tool-ask_player",
          toolCallId: "question",
          state: "output-available",
          input: { question: "Where?" },
          output: { optionId: "space", label: "Space" },
        },
        { type: "tool-read_file", output: "private file contents" },
      ],
    },
    { id: "m-after", role: "assistant", parts: [{ type: "text", text: "After the cutoff" }] },
  ];
  const setMessages = (messages: unknown[]) =>
    db.query("update games set messages = $2 where id = $1", [gameA, JSON.stringify(messages)]);
  const context = async (references: object[]) => {
    const response = await post({ action: "context", gameId: gameA, references });
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()).context as string | null;
  };
  try {
    await db.query("update games set project_id = $2, sandbox_id = 'fixture' where id = $1", [gameA, projectA]);
    await setMessages(saved);
    expect(await (await post({ action: "resolve", reference: source })).json()).toEqual({ title: "Game A" });
    expect(await (await post({ action: "resolve", reference: { ...source, messageId: "missing" } })).json()).toEqual({
      error: "Message not found",
    });
    expect((await post({ action: "resolve", reference: source }, orgB)).status()).toBe(404);
    expect((await post({ action: "resolve", reference: source }, null)).status()).toBe(401);
    expect((await post({ action: "context", gameId: gameB, references: [source] })).status()).toBe(404);
    expect((await post({ action: "context", gameId: gameA, references: [{ gameId: gameB }] })).status()).toBe(404);
    expect(await context([])).toBeNull();
    const attached = await context([source, { gameId: gameA, messageId: "m-start" }, source, source]);
    expect(attached?.startsWith(REFERENCE_CONTEXT_PREFIX)).toBe(true);
    const excerpts = JSON.parse(attached!.slice(REFERENCE_CONTEXT_PREFIX.length));
    expect(excerpts).toHaveLength(4);
    expect(excerpts[0]).toEqual({
      title: "Game A",
      truncated: false,
      transcript: "user: 遊戲主題 🎮\n\nassistant: Choose a world\n\n> Where?\n>\n> Space",
    });
    expect(excerpts[1].transcript).toBe("user: 遊戲主題 🎮");
    expect((await post({ action: "context", references: Array(5).fill(source) })).status()).toBe(400);

    for (const length of [5999, 6000, 6001, 6007]) {
      const transcript = `user: 🎮${"字".repeat(length - 8)}`;
      await setMessages([{ id: "long", role: "user", parts: [{ type: "text", text: transcript.slice(6) }] }]);
      const result = await context([{ gameId: gameA }]);
      expect(JSON.parse(result!.slice(REFERENCE_CONTEXT_PREFIX.length))).toEqual([
        { title: "Game A", truncated: length > 6000, transcript: transcript.slice(-6000) },
      ]);
    }

    await setMessages(saved);
    const fork = await post({ action: "fork", reference: source, title: "  Branch title  " });
    expect(fork.status(), await fork.text()).toBe(200);
    const { id: branchId } = await fork.json();
    const [branch] = (
      await db.query("select title, sandbox_id, project_id, forked_from_id, messages from games where id = $1", [
        branchId,
      ])
    ).rows;
    expect(branch).toMatchObject({
      title: "Branch title",
      sandbox_id: null,
      project_id: projectA,
      forked_from_id: gameA,
    });
    expect(branch.messages.map(({ id }: { id: string }) => id)).toEqual(["m-start", "m-last-visible"]);
    expect(branch.messages[0].metadata).toEqual({ gameboxMode: "plan" });
    expect(branch.messages[1].metadata).toEqual({ gameboxTurnOutcome: "idle" });
    expect(JSON.stringify(branch.messages)).not.toContain("private file contents");

    expect(await (await share("getShare")).json()).toEqual({ id: null });
    expect((await share("share", orgB)).status()).toBe(404);
    const published = await share("share");
    expect(published.status(), await published.text()).toBe(200);
    const { id } = await published.json();
    const link = `/api/conversation-shares/${id}`;
    const snapshot = await request.get(link);
    expect(snapshot.headers()["cache-control"]).toBe("private, no-store");
    expect(snapshot.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    const view = await snapshot.json();
    expect(view).toEqual({
      title: "Game A",
      transcript: [
        { role: "user", text: "遊戲主題 🎮" },
        { role: "assistant", text: "Choose a world\n\n> Where?\n>\n> Space" },
        { role: "assistant", text: "After the cutoff" },
      ],
    });
    await setMessages([{ id: "new", role: "user", parts: [{ type: "text", text: "A later edit" }] }]);
    expect(await (await share("share")).json()).toEqual({ id });
    expect(await (await request.get(link)).json()).toEqual(view);

    await page.route("https://**/*", (route) => route.abort());
    const publicPage = await page.goto(`/share/${id}`);
    expect(publicPage?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Game A" })).toBeVisible();
    await expect(page.getByText("Space", { exact: true })).toBeVisible();
    await expect(page.getByText("private file contents")).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
    expect((await share("revokeShare", orgB)).status()).toBe(404);
    expect((await share("revokeShare")).status()).toBe(200);
    expect((await request.get(link)).status()).toBe(404);
    expect((await page.reload())?.status()).toBe(404);
  } finally {
    await fixture.clean();
  }
});
