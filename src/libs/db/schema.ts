import type { UIMessage } from "ai";
import { sql } from "drizzle-orm";
import { bigint, boolean, index, jsonb, pgTable, primaryKey, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

import type { ConversationLine } from "@/libs/games/conversation";

export const gameProjects = pgTable(
  "game_projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    title: text("title").notNull(),
  },
  (table) => [index("game_projects_org_id_idx").on(table.orgId)],
);

export const games = pgTable(
  "games",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Clerk organization id (`auth().orgId`), not a foreign key.
    orgId: text("org_id").notNull(),
    title: text("title").notNull(),
    projectId: uuid("project_id").references(() => gameProjects.id, { onDelete: "set null" }),
    // A historical link, resolved against the active organization when opened.
    forkedFromId: uuid("forked_from_id"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    // The game's chat thread, in the `useChat` UI message format. One game has
    // exactly one thread, so it is stored inline rather than in its own table.
    messages: jsonb("messages")
      .$type<UIMessage[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    // Trigger.dev chat session state for the thread above, written by the
    // agent's `onTurnComplete` in the same statement as the messages. The
    // cursor is what a reloading browser resumes an interrupted turn from, so
    // it must never be written ahead of the messages it points past.
    chatAccessToken: text("chat_access_token"),
    chatLastEventId: text("chat_last_event_id"),
    // The Daytona sandbox the game is built in, created on the thread's first
    // turn. Null until then, and for games created before sandboxes existed.
    sandboxId: text("sandbox_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`)
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // Games are always read scoped to an org, usually newest first. The
    // leading org_id also serves plain `where org_id = ?` lookups.
    index("games_org_id_created_at_idx").on(table.orgId, table.createdAt.desc()),
    index("games_project_id_idx").on(table.projectId),
  ],
);

export type Game = typeof games.$inferSelect;
export type NewGame = typeof games.$inferInsert;

export const gamePreferences = pgTable(
  "game_preferences",
  {
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    unread: boolean("unread").notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.gameId, table.userId] })],
);

export const gameProjectPins = pgTable(
  "game_project_pins",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => gameProjects.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.userId] })],
);

export const gameShares = pgTable("game_shares", {
  id: uuid("id").primaryKey().defaultRandom(),
  gameId: uuid("game_id")
    .notNull()
    .unique()
    .references(() => games.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  transcript: jsonb("transcript").$type<ConversationLine[]>().notNull(),
});

export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Clerk organization id (`auth().orgId`), not a foreign key.
    orgId: text("org_id").notNull(),
    // What the row is for, e.g. `step:<responseId>`. Unique per org, so a
    // retried write of the same entry collides rather than double-counting.
    entryKey: text("entry_key").notNull(),
    // Billionths of a dollar. Negative for spend, positive for top-ups.
    amount: bigint("amount", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (table) => [unique("credit_ledger_org_id_entry_key_key").on(table.orgId, table.entryKey)],
);

export type CreditLedgerEntry = typeof creditLedger.$inferSelect;
export type NewCreditLedgerEntry = typeof creditLedger.$inferInsert;
