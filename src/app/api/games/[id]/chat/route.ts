import * as Sentry from "@sentry/nextjs";
import { Hono } from "hono";
import { validator } from "hono/validator";
import { handle } from "hono/vercel";
import { z } from "zod";

import { restoreGameChat } from "@/libs/games/chat-recovery";

const recoveryQuery = z.object({ pendingDelivery: z.string().min(1).max(1024).optional() });

const chat = new Hono()
  .use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  })
  .get(
    "/api/games/:id/chat",
    validator("query", (value, c) => {
      const result = recoveryQuery.safeParse(value);
      return result.success ? result.data : c.json({ error: "Invalid delivery ID" }, 400);
    }),
    async (c) => {
      const chatId = c.req.param("id");
      Sentry.getIsolationScope().setTags({ "app.route": "GET /api/games/[id]/chat", "game.id": chatId });

      const snapshot = await restoreGameChat({
        chatId,
        pendingDelivery: c.req.valid("query").pendingDelivery,
        signal: c.req.raw.signal,
      });

      return snapshot ? c.json(snapshot, 200) : c.json({ error: "Game not found" }, 404);
    },
  );

chat.onError((error, c) => {
  if (!c.req.raw.signal.aborted) Sentry.captureException(error);
  return c.json({ error: "Chat is unavailable" }, 500);
});

export type ChatRecoveryRoute = typeof chat;

export const GET = handle(chat);
