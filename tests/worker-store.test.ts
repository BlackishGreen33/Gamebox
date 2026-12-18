import type { UIMessage } from "ai";
import { expect, it, vi } from "vitest";

import { isolatedDatabase, isolatedWorkspace } from "../e2e/fixtures/isolated-workspace";

it.skipIf(!isolatedDatabase)(
  "persists the completed checkpoint atomically and deducts a retried model step once",
  async () => {
    const connection = new URL(isolatedDatabase!);
    if (connection.hostname !== "127.0.0.1" || connection.protocol !== "postgresql:") {
      throw new Error("Worker verification requires loopback PostgreSQL");
    }
    const fixture = await isolatedWorkspace();
    const { db, gameA, orgA } = fixture;
    vi.stubEnv("DATABASE_URL", connection.href);
    const { db: worker } = await import("@/libs/db/client");
    const { saveGameTurn } = await import("@/libs/games/chat-store");
    const { chargeStep } = await import("@/libs/billing/ledger");
    const messages: UIMessage[] = [
      { id: "answer", role: "assistant", parts: [{ type: "text", text: "A saved answer" }] },
    ];
    try {
      const writes = vi.spyOn(worker.$client, "query");
      await saveGameTurn({ gameId: gameA, messages, chatAccessToken: "demo", chatLastEventId: "7" });
      expect(writes).toHaveBeenCalledTimes(1);
      expect(
        (await db.query("select messages, chat_access_token, chat_last_event_id from games where id = $1", [gameA]))
          .rows,
      ).toEqual([{ messages, chat_access_token: "demo", chat_last_event_id: "7" }]);
      const step = { orgId: orgA, responseId: "same-response", amount: 123n };
      await Promise.all([chargeStep(step), chargeStep(step)]);
      expect((await db.query("select entry_key, amount from credit_ledger where org_id = $1", [orgA])).rows).toEqual([
        { entry_key: "step:same-response", amount: "-123" },
      ]);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      await worker.$client.end();
      await db.query("delete from credit_ledger where org_id = $1", [orgA]);
      await fixture.clean();
    }
  },
);
