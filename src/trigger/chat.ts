import { chat, upsertIncomingMessage } from "@trigger.dev/sdk/ai";
import { stepCountIs } from "ai";

import { chargeStep, hasCreditsToBuild, OUT_OF_CREDITS } from "@/libs/billing/ledger";
import { getModelRates, priceStep } from "@/libs/billing/pricing";
import type { gameWriteLease } from "@/libs/daytona/game-versions";
import { recordChatOutcome } from "@/libs/games/chat-delivery";
import { GAME_CHAT_QUEUE_TTL, readGameChatOptions } from "@/libs/games/chat-options";
import { loadGameMessages, loadGameOrgId, saveGameMessages, saveGameTurn } from "@/libs/games/chat-store";
import { gameInstructions } from "@/libs/games/instructions";
import { getGameModel, getGameModelId } from "@/libs/games/models";
import { compactFileReads, createGameTools } from "@/libs/games/tools";
import { describeError, elapsed, logger } from "@/libs/observability";

// A turn is a read-edit-read loop over the game's files, so it needs room for
// many steps; the default of one would stop the turn dead after the first tool
// call, before the model has said anything.
const MAX_STEPS = 48;
const gameLeases = new Map<string, ReturnType<typeof gameWriteLease>>();

const modeInstructions = {
  auto: "Follow the player's latest request. Decide whether to answer directly, plan, or build.",
  chat: "You are Gamebox's 3D browser game assistant. Answer the player directly in their language. Use the conversation for context. Do not claim to have inspected or edited the game.",
  plan: "Plan a playable Three.js browser game. Outline the gameplay, controls, implementation, asset workflow and playtest. Use ask_player for one meaningful design choice at a time. Answer in the player's language and wait for a new request in Auto or Build mode before editing files.",
  build:
    "Implement a playable version in this turn. Use sensible defaults unless an unresolved choice would fundamentally change the game.",
};

/**
 * A game's chat thread, run as one long-lived task per conversation.
 *
 * A game owns exactly one thread and the chat id is the game id, so the
 * `games` row stays the source of truth for history: `hydrateMessages` reads it
 * back at the top of every turn instead of trusting the copy the browser holds.
 *
 * Authorization happens before a session can exist, in the server actions in
 * `@/libs/games/chat-actions` — there is no Clerk session in here to scope by.
 */
export const gameChat = chat.agent({
  id: "game-chat",
  ttl: GAME_CHAT_QUEUE_TTL,
  uiMessageStreamOptions: {
    onError: () => "The turn could not finish. Please try again.",
  },
  hydrateMessages: async ({ chatId, trigger, incomingMessages }) => {
    const startedAt = performance.now();
    const stored = await loadGameMessages(chatId);

    // Appends a genuinely new user message and no-ops otherwise. A new game is
    // created with its opening prompt already stored, and the client replays
    // that same message to ask for the first reply — this dedupes it by id.
    //
    // Nothing is written here, deliberately. The turn that answers an
    // `ask_player` question arrives as a state advance on a message this row
    // already holds, which is exactly the case this no-ops on, and the runtime
    // only overlays that advance onto the chain *after* this hook returns — so
    // a write from here could never carry the answer. `onTurnStart` persists
    // the merged chain instead, which covers both cases in one statement.
    const appended = upsertIncomingMessage(stored, {
      trigger,
      incomingMessages,
    });

    // The top of every turn, and the one place the thread's size is visible.
    // Message *counts*, never message content: the thread is the player's
    // prompts and the agent's game source, both of which stay out of Sentry.
    //
    // `appended: false` on what should be a new turn is the signature of the
    // dedupe swallowing a real message, which would look to the player like the
    // agent replying to the message before theirs.
    logger.info(logger.fmt`Chat turn starting for game ${chatId}`, {
      "game.id": chatId,
      "chat.stored_messages": stored.length,
      "chat.incoming_messages": incomingMessages.length,
      "chat.appended_incoming": appended,
      duration_ms: elapsed(startedAt),
    });

    return stored;
  },
  // Persist the thread before the turn streams, then check credits if enabled.
  onTurnStart: async ({ chatId, uiMessages }) => {
    // The thread as the runtime has it, which on the turn that answers an
    // `ask_player` question is the only place the player's answer exists yet:
    // the browser ships it as a state advance on a message this row already
    // holds, and the runtime overlays it between `hydrateMessages` and here.
    //
    // Written before the turn rather than after it, because the turn it opens
    // is a build that runs for minutes — and until this lands, a reload reads
    // the row back and puts the same question to the player a second time. A
    // turn that is refused below, or that dies part way, never reaches
    // `onTurnComplete` and would otherwise leave the answer nowhere.
    await saveGameMessages({ gameId: chatId, messages: recordChatOutcome(uiMessages) });

    if (!getModelRates()) {
      return;
    }

    // The session-start check in `@/libs/games/chat-actions` lets the thread
    // open. Check again each turn because its balance can change.
    //
    // Deliberately *not* per step. A turn that has started is paid for to the
    // end, overdraft and all, because a game abandoned mid-write has cost the
    // same and left nothing to show for it.
    const orgId = await loadGameOrgId(chatId);

    // No row, no owner to bill and nothing to check against. The turn will
    // fail on its own further down for the same reason.
    if (!orgId) {
      return;
    }

    if (await hasCreditsToBuild(orgId)) {
      return;
    }

    logger.info(logger.fmt`Refused a turn for game ${chatId} — no credits`, {
      "game.id": chatId,
      "organization.id": orgId,
    });

    // Thrown, not written: the turn loop turns this into an error chunk, closes
    // the turn, and leaves the session alive for the next message — so the
    // player reads the reason in the thread and can carry on the moment they
    // top up. The message is shown to them verbatim, so it says something a
    // player can act on rather than something only a log would want.
    throw new Error(OUT_OF_CREDITS);
  },
  onBeforeTurnComplete: async ({ chatId }) => {
    const lease = gameLeases.get(chatId);
    gameLeases.delete(chatId);
    await lease?.release();
  },
  onTurnComplete: async ({ chatId, uiMessages, chatAccessToken, lastEventId, finishReason, stopped }) => {
    const startedAt = performance.now();
    const outcome = stopped
      ? "stopped"
      : finishReason === "error"
        ? "turnFailed"
        : finishReason === "length"
          ? "turnLimited"
          : "idle";

    try {
      await saveGameTurn({
        gameId: chatId,
        messages: recordChatOutcome(uiMessages, outcome),
        chatAccessToken,
        chatLastEventId: lastEventId,
      });
    } catch (error) {
      // The turn's work is already in the sandbox by now; this is the write
      // that makes it survive a reload. Losing it strands the thread on the
      // previous turn's cursor, which is the one failure here that the player
      // sees and the agent doesn't.
      logger.error(logger.fmt`Could not persist the finished turn for game ${chatId}`, {
        "game.id": chatId,
        "chat.messages": uiMessages.length,
        "chat.has_cursor": lastEventId !== undefined,
        ...describeError(error),
      });

      throw error;
    }

    // Pairs with the `Chat turn starting` log above: one of each per turn, so a
    // turn that began and never ended is a gap rather than something to infer.
    logger.info(logger.fmt`Chat turn complete for game ${chatId}`, {
      "game.id": chatId,
      "gen_ai.request.model": getGameModelId(),
      "chat.messages": uiMessages.length,
      "chat.finish_reason": finishReason,
      // A turn that ends with no cursor cannot be resumed, so a reload
      // replays it — worth being able to count.
      "chat.has_cursor": lastEventId !== undefined,
      duration_ms: elapsed(startedAt),
    });
  },
  // Resolved per turn rather than declared once, because the tools have to
  // write into this game's sandbox: the chat id is the game id, so each turn's
  // set is closed over the right one and the model never names a game itself.
  // Declared on the config and handed back to `streamText` below, rather than
  // only passed there: history re-converted at the top of a later turn needs
  // the same set to make sense of the tool calls already in it.
  tools: ({ chatId }) => createGameTools(chatId, (lease) => gameLeases.set(chatId, lease)),
  run: async ({ messages, tools, signal, chatId, streamText }) => {
    // A turn with nothing to answer. The history ends on the agent's own reply,
    // which means whatever opened this turn added no message to it — a thread
    // submitted twice, or a tab asking for a reply it has already been given.
    // A trailing assistant message is read as a prefill for the model to carry
    // on from, and these models refuse one outright, so the turn would die at
    // the provider rather than quietly do nothing. Returning no stream ends it
    // here instead: nothing generated, nothing charged, nothing added to the
    // thread.
    if (messages.at(-1)?.role === "assistant") {
      logger.warn(logger.fmt`Skipped a turn with nothing to answer for game ${chatId}`, {
        "game.id": chatId,
        "chat.messages": messages.length,
      });

      return;
    }

    const history = chat.history.all();
    const submissions = history.filter(({ role }) => role === "user");
    const { gameboxMode = "auto" } = readGameChatOptions(submissions.at(-1)?.metadata) ?? {};
    const buildGame = gameboxMode === "auto" || gameboxMode === "build";
    const rates = getModelRates();
    const model = getGameModel({ buildGame, includeUsage: Boolean(rates) });
    const orgId = rates ? await loadGameOrgId(chatId) : undefined;
    const attachments = new Set<string>();
    for (const { metadata } of submissions.toReversed()) {
      const asset = readGameChatOptions(metadata)?.gameboxAsset;
      if (asset) attachments.add(asset);
      if (attachments.size === 8) break;
    }

    return streamText({
      tools,
      activeTools: gameboxMode === "chat" ? [] : gameboxMode === "plan" ? ["ask_player"] : undefined,
      // File tools can edit the same path and must see the preceding write.
      toolCallConcurrency: 1,
      model,
      // `instructions`, not the deprecated `system`. Passed here rather than
      // through `chat.prompt.set()` because the prompt is static — there is no
      // per-chat or dashboard-versioned part of it to resolve in a hook.
      instructions: [
        ...(buildGame ? gameInstructions : []),
        { role: "system", content: modeInstructions[gameboxMode] },
        ...(attachments.size
          ? [
              {
                role: "system" as const,
                content: `Recent 3D attachments, newest first, relative to the game directory: ${[...attachments].join(", ")}. Use the matching file if the player asks to use an attachment.`,
              },
            ]
          : []),
      ],
      messages: compactFileReads(messages, history),
      // Fires on stop and on cancel. Without it, Stop only updates the UI.
      abortSignal: signal,
      stopWhen: stepCountIs(MAX_STEPS),
      // Per step rather than per turn, so a build that runs for minutes bills
      // as it goes: the sidebar drops while the game is still being written,
      // and a turn that crashes or is stopped halfway has still paid for the
      // steps that ran. `onStepEnd`, not the deprecated `onStepFinish`.
      onStepEnd: async ({ usage, response }) => {
        if (!orgId || !rates) {
          return;
        }

        try {
          await chargeStep({
            orgId,
            responseId: response.id,
            amount: priceStep(usage, rates),
          });
        } catch (error) {
          // Deliberately swallowed. This runs between steps of a turn the
          // player is watching, and a ledger that is briefly short a row is a
          // better outcome than a build that dies halfway through writing a
          // game. The row is not recoverable afterwards, though, so an org
          // billed less than it used shows up here and nowhere else.
          logger.error(logger.fmt`Could not charge a step for game ${chatId}`, {
            "game.id": chatId,
            "organization.id": orgId,
            "gen_ai.request.model": model.modelId,
            "gen_ai.response.id": response.id,
            ...describeError(error),
          });
        }
      },
    });
  },
});
