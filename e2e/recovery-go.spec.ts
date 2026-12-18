import { createServer } from "node:http";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

import { REFERENCE_CONTEXT_PREFIX } from "../src/libs/games/conversation-reference";
import { isolatedDatabase, isolatedWorkspace, sessionToken } from "./fixtures/isolated-workspace";

test.skip(!isolatedDatabase, "Requires an isolated PostgreSQL with the Gamebox schema");

const prompt = { id: "prompt", role: "user", parts: [{ type: "text", text: "Build Lantern Walk" }] };
const question = {
  id: "question",
  role: "assistant",
  parts: [
    {
      type: "dynamic-tool",
      toolName: "ask_player",
      toolCallId: "controls",
      state: "input-available",
      input: { question: "How should the player move?", options: [{ id: "walk", label: "Walk" }] },
    },
  ],
};
const answer = {
  ...question,
  parts: [{ ...question.parts[0], state: "output-available", output: { optionId: "walk", label: "Walk" } }],
};
const reply = { id: "reply", role: "assistant", parts: [{ type: "text", text: "The lanterns are blue." }] };
const settled = { ...reply, metadata: { gameboxTurnOutcome: "idle" } };

const event = (seqNum: number, message: object) => ({
  seqNum,
  data: JSON.stringify({ kind: "message", payload: { trigger: "submit-message", message } }),
});
const complete = (seqNum: number, resume: number | undefined, observed: number) => ({
  seqNum,
  headers: [
    ["trigger-control", "turn-complete"],
    ["session-in-consumed-id", String(observed)],
    ...(resume === undefined ? [] : [["session-in-event-id", String(resume)]]),
  ],
});

test("Next and Go replay accepted turns, retain stops, and query only the authorized Trigger branch", async ({
  request,
  page,
  baseURL,
}) => {
  const fixture = await isolatedWorkspace();
  const { db, orgA, orgB, gameA, anna } = fixture;
  const origin = baseURL!;
  const apiPath = `/api/games/${gameA}/chat`;
  const requests: { path: string; branch: string | string[] | undefined; after: string | null }[] = [];
  let session: "active" | "closed" | "missing" = "active";
  let status = "EXECUTING";
  let input: ReturnType<typeof event>[] = [];
  let output: ReturnType<typeof complete>[] = [];
  let staleInput = false;
  let holdOutput: Promise<void> | undefined;
  let holdSession: Promise<void> | undefined;
  let abortedOutput = false;
  const trigger = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", origin);
    if (
      !url.pathname.includes(gameA) &&
      !["/api/v3/runs/run_demo", "/api/v1/auth/public-tokens"].includes(url.pathname)
    ) {
      res.statusCode = 404;
      res.end("{}");
      return;
    }
    const after = url.searchParams.get("afterEventId");
    requests.push({ path: url.pathname, branch: req.headers["x-trigger-branch"], after });
    res.setHeader("content-type", "application/json");
    if (url.pathname === `/api/v1/sessions/${gameA}`) {
      if (holdSession) await holdSession;
      res.statusCode = session === "missing" ? 404 : 200;
      res.end(JSON.stringify({ currentRunId: "run_demo", closedAt: session === "closed" ? new Date() : null }));
    } else if (url.pathname === "/api/v3/runs/run_demo") {
      res.end(JSON.stringify({ status, isCompleted: status === "CRASHED" || status === "COMPLETED" }));
    } else if (url.pathname === "/api/v1/auth/public-tokens") {
      res.end(JSON.stringify({ token: "fresh" }));
    } else if (url.pathname.endsWith("/records")) {
      const readingOutput = url.pathname.includes("/out/");
      if (readingOutput && holdOutput) {
        res.once("close", () => {
          if (!res.writableEnded) abortedOutput = true;
        });
        await holdOutput;
      }
      const list = readingOutput ? output : staleInput && after === null ? input.slice(0, 1) : input;
      res.end(JSON.stringify({ records: list.filter((entry) => entry.seqNum > Number(after ?? -1)) }));
    } else {
      res.statusCode = 404;
      res.end("{}");
    }
  });
  const recover = async (pending?: string, org = orgA) => {
    const response = await request.get(apiPath, {
      params: pending === undefined ? undefined : { pendingDelivery: pending },
      headers: { authorization: `Bearer ${sessionToken(origin, anna, org)}` },
    });
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    return response;
  };
  const snapshot = async (pending?: string) => {
    const response = await recover(pending);
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const save = (messages: object[], cursor: string | null = null, access = "fixture-session") =>
    db.query("update games set messages = $2, chat_last_event_id = $3, chat_access_token = $4 where id = $1", [
      gameA,
      JSON.stringify(messages),
      cursor,
      access,
    ]);
  try {
    await new Promise<void>((resolve, reject) => {
      trigger.once("error", reject).listen(Number(new URL(origin).port) + 2, "127.0.0.1", resolve);
    });
    expect((await request.get(apiPath)).status()).toBe(404);
    expect((await recover(undefined, orgB)).status()).toBe(404);
    expect((await recover("")).status()).toBe(400);
    expect((await recover("🎮".repeat(513))).status()).toBe(400);
    expect(requests).toEqual([]);

    await save([prompt]);
    expect(await snapshot("message-prompt")).toEqual({
      messages: [prompt],
      phase: "start",
      received: false,
      hasPreview: false,
    });
    input = [event(0, prompt)];
    status = "PENDING_VERSION";
    const outputReady = Promise.withResolvers<void>();
    holdOutput = outputReady.promise;
    requests.length = 0;
    const first = snapshot("message-prompt");
    try {
      await expect.poll(() => requests.some(({ path }) => path.endsWith("/out/records"))).toBe(true);
      await expect.poll(() => requests.some(({ path }) => path.endsWith("/in/records"))).toBe(true);
    } finally {
      outputReady.resolve();
      holdOutput = undefined;
    }
    expect(await first).toMatchObject({
      messages: [prompt],
      phase: "waitingForWorker",
      received: true,
      session: { activeInputSeq: 0, isStreaming: true },
    });
    expect(requests.every(({ branch }) => branch === "gamebox-vercel")).toBe(true);

    for (const end of ["EXPIRED", "CANCELED", "CRASHED"]) {
      status = end;
      expect(await snapshot("message-prompt")).toMatchObject({
        messages: [prompt],
        phase: "turnFailed",
        received: true,
        failedInputSeq: 0,
        session: { isStreaming: false },
      });
    }

    await save([prompt, question], "4");
    input = [event(0, prompt), event(1, answer)];
    status = "EXECUTING";
    output = [complete(4, 0, 0), complete(5, undefined, 0)];
    expect(await snapshot("answer-controls")).toMatchObject({
      phase: "queued",
      received: true,
      session: { lastEventId: "5", activeInputSeq: 1, isStreaming: true },
      messages: [prompt, answer],
    });
    requests.length = 0;
    output = [complete(4, 0, 1), complete(8, 1, 1)];
    expect(await snapshot("answer-controls")).toMatchObject({
      phase: "queued",
      session: { lastEventId: "4", activeInputSeq: 1, isStreaming: true },
      messages: [prompt, answer],
    });
    expect(requests.some(({ path }) => path.includes("/runs/"))).toBe(false);
    expect(requests.find(({ path }) => path.endsWith("/in/records"))?.after).toBe("0");

    for (const outcome of ["stopped", "turnFailed"]) {
      const stopped = { ...prompt, metadata: { gameboxTurnOutcome: outcome } };
      await save([stopped], "4");
      input = [event(0, prompt)];
      output = [];
      expect(await snapshot()).toMatchObject({ phase: outcome, messages: [stopped], session: { isStreaming: false } });
    }

    await save([prompt, settled], "5", "");
    const next = {
      id: "next",
      role: "user",
      parts: [
        { type: "text", text: "Preserve my preferences" },
        { type: "text", text: REFERENCE_CONTEXT_PREFIX + "fixture private excerpt" },
      ],
      metadata: { gameboxMode: "build", gameboxAsset: "assets/hero.glb", gameboxReferences: [{ gameId: gameA }] },
    };
    input = [event(0, prompt), event(2, next)];
    output = [complete(5, 0, 0), complete(9, 2, 2)];
    staleInput = true;
    requests.length = 0;
    const sessionReady = Promise.withResolvers<void>();
    holdSession = sessionReady.promise;
    const retry = snapshot();
    try {
      await expect.poll(() => requests.filter(({ path }) => path.endsWith("/records")).length).toBe(3);
    } finally {
      sessionReady.resolve();
      holdSession = undefined;
    }
    expect(await retry).toMatchObject({
      messages: [prompt, settled, { ...next, parts: [next.parts[0]] }],
      session: { publicAccessToken: "fresh", lastEventId: "5", activeInputSeq: 2, isStreaming: true },
    });
    expect(requests.every(({ branch }) => branch === "gamebox-vercel")).toBe(true);
    expect(requests.filter(({ path }) => path.endsWith("/in/records")).map(({ after }) => after)).toEqual([null, "0"]);
    staleInput = false;

    session = "closed";
    const closeSession = Promise.withResolvers<void>();
    const stalled = Promise.withResolvers<void>();
    holdSession = closeSession.promise;
    holdOutput = stalled.promise;
    requests.length = 0;
    const closing = snapshot();
    try {
      await expect.poll(() => requests.some(({ path }) => path.endsWith("/out/records"))).toBe(true);
      closeSession.resolve();
      expect(await closing).toMatchObject({ phase: "sessionClosed" });
      await expect.poll(() => abortedOutput).toBe(true);
    } finally {
      closeSession.resolve();
      stalled.resolve();
      holdSession = undefined;
      holdOutput = undefined;
    }
    session = "missing";
    expect(await snapshot()).toMatchObject({ phase: "idle", messages: [prompt, settled] });
    session = "active";
    await save([prompt, settled], "9");
    output = [complete(9, 2, 2)];
    await page.route("https://**/*", (route) => route.abort());
    await page.context().addCookies([
      { name: "__session", value: sessionToken(origin, anna, orgA), url: origin },
      { name: "__client_uat", value: String(Math.floor(Date.now() / 1000) - 30), url: origin },
    ]);
    await page.goto(`/games/${gameA}`);
    await expect(page.getByText("The lanterns are blue.", { exact: true })).toHaveCount(1);
    const recovered = page.waitForResponse((response) => new URL(response.url()).pathname === apiPath);
    await page.reload();
    expect((await recovered).status()).toBe(200);
    await expect(page.getByText("The lanterns are blue.", { exact: true })).toHaveCount(1);
    await expect(page.getByText("Build Lantern Walk", { exact: true })).toHaveCount(1);
  } finally {
    await page.close();
    if (trigger.listening) {
      const closed = promisify(trigger.close.bind(trigger))();
      trigger.closeAllConnections();
      await closed;
    }
    await fixture.clean();
  }
});
