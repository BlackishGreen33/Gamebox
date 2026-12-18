import { type UIMessage, validateUIMessages } from "ai";
import { expect, it } from "vitest";

import { displayChatMessages, gamePreviewRevision, restoreAssistantParts } from "@/libs/games/chat-delivery";

const prompt: UIMessage = { id: "prompt", role: "user", parts: [{ type: "text", text: "Build Lantern Walk" }] };
const question = {
  id: "question",
  role: "assistant",
  parts: [
    {
      type: "dynamic-tool",
      toolName: "ask_player",
      toolCallId: "controls",
      state: "input-available",
      input: {
        question: "How should the player move?",
        options: [
          { id: "walk", label: "Walk" },
          { id: "jump", label: "Jump" },
        ],
      },
    },
  ],
} satisfies UIMessage;
it("keeps valid tool activity and questions in browser history without file contents", async () => {
  const toolMessage: UIMessage = {
    id: "files",
    role: "assistant",
    parts: [
      { type: "reasoning", text: "Private scratch work" },
      {
        type: "tool-read_file",
        toolCallId: "read",
        state: "output-available",
        input: { path: "index.html" },
        output: "Old file contents",
      },
      {
        type: "tool-write_file",
        toolCallId: "edit",
        state: "output-available",
        input: { path: "index.html", content: "New file contents" },
        output: "Wrote index.html (1 lines).",
      },
      {
        type: "tool-create_blender_asset",
        toolCallId: "model",
        state: "output-available",
        input: { parts: [] },
        output: { status: "ready", path: "assets/model.glb" },
      },
      {
        type: "tool-optimize_blender_asset",
        toolCallId: "failed-model",
        state: "output-available",
        input: { path: "assets/model.glb" },
        output: { status: "failed", message: "Blender could not export the model" },
      },
    ],
  };
  const compact = displayChatMessages([prompt, toolMessage, question]);

  expect(compact[1].parts).toMatchObject([
    { toolCallId: "read", input: { path: "index.html" }, output: { status: "read" } },
    { toolCallId: "edit", input: { path: "index.html" }, output: { status: "changed" } },
    { toolCallId: "model", input: null, output: { status: "ready" } },
    { toolCallId: "failed-model", input: { path: "assets/model.glb" }, output: { status: "failed" } },
  ]);
  expect(compact[1].parts[1]).not.toHaveProperty("input.content");
  expect(compact[2]).toEqual(question);
  expect(gamePreviewRevision(compact)).toBe("model");
  expect(gamePreviewRevision([...compact, prompt])).toBe("model");
  expect(gamePreviewRevision([prompt, question])).toBeUndefined();
  await expect(validateUIMessages({ messages: JSON.parse(JSON.stringify(compact)) })).resolves.toHaveLength(3);
});

it("uses only confirmed legacy file edits to advance the preview", () => {
  const legacy: UIMessage = {
    role: "assistant",
    id: "legacy",
    parts: [
      {
        type: "tool-list_files",
        toolCallId: "list",
        state: "output-available",
        input: null,
        output: "index.html (24 bytes)",
      },
      {
        type: "tool-replace_text",
        toolCallId: "edited",
        state: "output-available",
        input: { path: "index.html" },
        output: "Replaced 1 occurrence in index.html.",
      },
      {
        type: "tool-replace_text",
        toolCallId: "refused",
        state: "output-available",
        input: { path: "index.html" },
        output: "That text isn't in index.html. Read the file.",
      },
      {
        type: "tool-delete_file",
        toolCallId: "unknown",
        state: "output-available",
        input: { path: "old.html" },
        output: null,
      },
    ],
  };
  const summary = displayChatMessages([legacy]);
  expect(gamePreviewRevision([legacy])).toBe("edited");
  expect(gamePreviewRevision(summary)).toBe("edited");
  expect(summary[0].parts.slice(1)).toMatchObject([
    { output: { status: "changed" } },
    { output: { status: "not_modified", reason: "missingText" } },
    { output: { status: "unknown" } },
  ]);
});

it("keeps the saved question once when the assistant continuation replays", () => {
  const answered = {
    ...question,
    parts: [{ ...question.parts[0], state: "output-available" as const, output: { optionId: "walk", label: "Walk" } }],
  };
  const reply: UIMessage = {
    id: question.id,
    role: "assistant",
    parts: [{ type: "text", text: "The game is ready." }],
  };
  const replay = restoreAssistantParts([prompt, reply], answered);
  expect(replay[1].parts).toEqual([...answered.parts, ...reply.parts]);
  expect(restoreAssistantParts(replay, answered)).toBe(replay);
});
