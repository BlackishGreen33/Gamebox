import { createServer } from "node:http";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

import { isolatedDatabase, isolatedWorkspace, sessionToken } from "./fixtures/isolated-workspace";

test.skip(!isolatedDatabase, "Requires an isolated PostgreSQL with the Gamebox schema");

test("Go authorizes chat before billing and reconciles a paid month once", async ({ request, baseURL }) => {
  const fixture = await isolatedWorkspace();
  const { db, orgA, orgB, gameA, anna, ben } = fixture;
  const origin = baseURL!;
  const headers = (org: string | null = orgA, user = anna) => ({
    authorization: `Bearer ${sessionToken(origin, user, org ?? undefined)}`,
  });
  const gate = (start: boolean, org: string | null = orgA, user = anna) =>
    request.post(`/api/games/${gameA}/session-access`, { data: { start }, headers: headers(org, user) });
  const ledger = () => request.get("/api/credits", { headers: headers() });
  const reconcile = () => request.post("/api/credits", { data: {}, headers: headers() });
  const calls: string[] = [];
  let paid = false;
  const now = new Date();
  const created = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
  const clerk = createServer((req, res) => {
    calls.push(req.url ?? "");
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        subscription_items: [
          { id: "fixture", status: "active", plan: { has_base_fee: paid }, created_at: created },
          { id: "trial", status: "active", plan: { has_base_fee: true }, created_at: created, is_free_trial: true },
        ],
      }),
    );
  });
  try {
    await new Promise<void>((resolve, reject) => {
      clerk.once("error", reject).listen(Number(new URL(origin).port) + 1, "127.0.0.1", resolve);
    });
    expect((await gate(true, orgB)).status()).toBe(404);
    expect((await gate(false, orgB)).status()).toBe(404);
    expect((await gate(true, null)).status()).toBe(401);
    expect(calls).toEqual([]);
    expect(await (await ledger()).json()).toEqual({ credits: "1000000000" });
    expect((await gate(true)).status()).toBe(204);
    expect(calls).toEqual([]);

    await db.query("insert into credit_ledger (org_id, entry_key, amount) values ($1, 'step:fixture', -1000000001)", [
      orgA,
    ]);
    expect((await gate(false)).status()).toBe(204);
    expect(calls).toEqual([]);
    expect((await gate(true)).status()).toBe(402);
    expect(await (await ledger()).json()).toEqual({ credits: "-1" });

    paid = true;
    const responses = await Promise.all([gate(true), gate(true, orgA, ben), reconcile(), reconcile()]);
    expect(responses.map((response) => response.status())).toEqual([204, 204, 200, 200]);
    expect(calls.every((path) => path === `/v1/organizations/${orgA}/billing/subscription`)).toBe(true);
    expect(await (await ledger()).json()).toEqual({ credits: "19999999999" });
    expect(
      (await db.query("select entry_key, amount from credit_ledger where org_id = $1 order by entry_key", [orgA])).rows,
    ).toEqual([
      { entry_key: "step:fixture", amount: "-1000000001" },
      { entry_key: "subscription:fixture:month:0", amount: "10000000000" },
      { entry_key: "subscription:fixture:month:1", amount: "10000000000" },
    ]);
    await db.query(
      "insert into credit_ledger (org_id, entry_key, amount) values ($1, 'large:1', 9223372036854775807), ($1, 'large:2', 9223372036854775807)",
      [orgA],
    );
    expect(await (await ledger()).json()).toEqual({ credits: "18446744093709551613" });
  } finally {
    if (clerk.listening) {
      const closed = promisify(clerk.close.bind(clerk))();
      clerk.closeAllConnections();
      await closed;
    }
    await db.query("delete from credit_ledger where org_id in ($1, $2)", [orgA, orgB]);
    await fixture.clean();
  }
});
