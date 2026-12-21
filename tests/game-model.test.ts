import { readFileSync } from "node:fs";

import { generateText, streamText, tool } from "ai";
import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";

import { gameInstructions } from "@/libs/games/instructions";
import { getGameModel } from "@/libs/games/models";

vi.mock("@/libs/daytona/utils", () => ({ GAME_DIR: "/sandbox/game", PREVIEW_PORT: 3000 }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("uses the configured endpoint and credential for titles and streamed tool calls", async () => {
  vi.stubEnv("OPENAI_BASE_URL", "https://provider.example/gateway/v1/");
  vi.stubEnv("OPENAI_API_KEY", "test-provider-key");
  vi.stubEnv("OPENAI_MODEL", "custom/game-builder");

  const envelope = { id: "chatcmpl-test", created: 1, model: "custom/game-builder" };
  const usage = { prompt_tokens: 15, completion_tokens: 3, total_tokens: 18 };
  const buildSkill = readFileSync(
    new URL("../src/libs/games/skills/build-browser-game/SKILL.md", import.meta.url),
    "utf8",
  );
  let expectUsage = false;
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    expect(input).toBe("https://provider.example/gateway/v1/chat/completions");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-provider-key");
    expect(typeof init?.body).toBe("string");
    if (typeof init?.body !== "string") throw new Error("Missing JSON request body");
    const body = JSON.parse(init.body);
    expect(body.model).toBe("custom/game-builder");

    if (!body.stream) {
      return Response.json({
        ...envelope,
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "Moth City" } }],
        usage,
      });
    }

    expect(body.messages).toContainEqual({ role: "system", content: buildSkill });
    expect(body.stream_options).toEqual(expectUsage ? { include_usage: true } : undefined);
    expect(body.tools[0].function.name).toBe("read_game_file");
    const chunks = [
      {
        ...envelope,
        choices: [
          {
            index: 0,
            delta: {
              role: "assistant",
              tool_calls: [
                {
                  index: 0,
                  id: "call-test",
                  type: "function",
                  function: { name: "read_game_file", arguments: JSON.stringify({ path: "game.js" }) },
                },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
      },
      ...(expectUsage ? [{ ...envelope, choices: [], usage }] : []),
    ];
    return new Response(
      chunks.map((chunk) => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n",
      {
        headers: { "content-type": "text/event-stream" },
      },
    );
  });
  vi.stubGlobal("fetch", fetch);

  const title = await generateText({ model: getGameModel(), prompt: "Name a game about a moth.", maxRetries: 0 });
  expect(title.text).toBe("Moth City");

  const readFile = vi.fn(({ path }: { path: string }) => path);
  for (const includeUsage of [false, true]) {
    expectUsage = includeUsage;
    const turn = streamText({
      model: getGameModel({ includeUsage }),
      instructions: gameInstructions,
      prompt: "Read the game file.",
      tools: {
        read_game_file: tool({ inputSchema: z.object({ path: z.string() }), execute: readFile }),
      },
      maxRetries: 0,
    });
    expect(await turn.usage).toMatchObject({
      inputTokens: includeUsage ? 15 : undefined,
      outputTokens: includeUsage ? 3 : undefined,
    });
  }
  expect(readFile).toHaveBeenCalledWith({ path: "game.js" }, expect.anything());
  expect(readFile).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it.each([
  { baseURL: "https://api.deepseek.com/v1", model: "deepseek-flash", buildGame: true, effort: "low" },
  { baseURL: "https://api.deepseek.com/v1", model: "deepseek-flash", buildGame: false, effort: undefined },
  { baseURL: "https://api.deepseek.com/v1", model: "deepseek-pro", buildGame: true, effort: undefined },
  { baseURL: "https://provider.example/v1", model: "deepseek-flash", buildGame: true, effort: undefined },
])(
  "limits reasoning only for builds on official DeepSeek Flash ($baseURL, $model, $buildGame)",
  async ({ baseURL, model, buildGame, effort }) => {
    vi.stubEnv("OPENAI_BASE_URL", baseURL);
    vi.stubEnv("OPENAI_API_KEY", "fixture");
    vi.stubEnv("OPENAI_MODEL", model);

    const fetch = vi.fn(async (_input: string, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body)).reasoning_effort).toBe(effort);
      return Response.json({
        id: "chatcmpl-test",
        model,
        created: 1,
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "Ready" } }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      });
    });
    vi.stubGlobal("fetch", fetch);

    await generateText({ model: getGameModel({ buildGame }), prompt: "Build a scene.", maxRetries: 0 });
    expect(fetch).toHaveBeenCalledOnce();
  },
);

it("reports the name of a missing model setting", () => {
  vi.stubEnv("OPENAI_BASE_URL", "https://provider.example/v1");
  vi.stubEnv("OPENAI_API_KEY", "test-provider-key");
  vi.stubEnv("OPENAI_MODEL", "");
  expect(getGameModel).toThrow("Set valid model environment variables: OPENAI_MODEL.");
});
