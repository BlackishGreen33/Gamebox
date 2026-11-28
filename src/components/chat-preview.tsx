"use client";

import * as Sentry from "@sentry/nextjs";
import { isAxiosError } from "axios";
import { useEffect, useRef, useState } from "react";

import { Spinner } from "@/components/ui/spinner";
import { useGamePreview } from "@/hooks/use-game-preview";
import { useI18n } from "@/libs/i18n/context";

/** The first failure the frame saw, as `runtime/report.js` reports it. */
type GameError = {
  message: string;
  source: string;
  line: number | null;
  column: number | null;
  stack: string;
};

// How often the panel asks the frame how it is doing. The exchange is a
// postMessage round trip inside the browser, so the cost of asking is close to
// nothing, and a game can throw at any point in its loop rather than only on
// load — which is why this keeps asking for as long as the frame is mounted.
const HEALTH_POLL_MS = 1000;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const count = (value: unknown) => (typeof value === "number" ? value : null);

/**
 * A `game-status` reply, or null for anything else — including a healthy one.
 *
 * Everything here crossed an origin boundary from code the agent wrote and the
 * player's extensions can also post into this window, so the shape is checked
 * rather than trusted, and each field is taken only if it is the type it claims.
 */
function readError(data: unknown): GameError | null {
  if (typeof data !== "object" || data === null) return null;

  const status = data as { type?: unknown; error?: unknown };
  if (status.type !== "game-status") return null;
  if (typeof status.error !== "object" || status.error === null) return null;

  const error = status.error as Record<string, unknown>;

  return {
    message: text(error.message) || "Unknown error",
    source: text(error.source),
    line: count(error.line),
    column: count(error.column),
    stack: text(error.stack),
  };
}

/**
 * A url with its query and fragment dropped.
 *
 * Daytona signs the preview url and the signature rides in the query, so the
 * urls coming back out of the frame are credentials as much as locations. Only
 * the path half of one belongs in a log that outlives the sandbox.
 */
function withoutQuery(value: string) {
  return value.replace(/[?#][^\s)'"]*/g, "");
}

/**
 * The running game, embedded from its sandbox.
 *
 * The url can't be resolved on the server with the rest of the page: fetching
 * it starts the sandbox's server, which takes seconds on a cold sandbox and
 * would hold the whole chat behind it. So the panel mounts first and asks for
 * the url itself.
 *
 * `revision` is bumped by whoever owns the thread every time a turn finishes,
 * and every value of it — including the first — is one load of the game. That
 * is the whole reload: the agent's edits land in the sandbox during the turn,
 * so the build to show is whatever is on disk when the turn ends.
 *
 * Mounted under a `key` of the game id, so switching games remounts this with
 * fresh state instead of showing the previous game while the new url loads.
 */
export function ChatPreview({ gameId, revision }: { gameId: string; revision: number }) {
  const { messages } = useI18n();
  const { preview } = messages;
  const { data, error } = useGamePreview(gameId, revision);
  const [lastPreview, setLastPreview] = useState<typeof data>();
  if (data && data !== lastPreview) {
    setLastPreview(data);
  }
  const ready = data ?? lastPreview;
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!error) return;

    Sentry.logger.error(Sentry.logger.fmt`Preview unavailable for game ${gameId}`, {
      "game.id": gameId,
      "game.revision": revision,
      "exception.message": error.message,
      "preview.first_load": revision === 0,
    });
  }, [error, gameId, revision]);

  // The game runs cross-origin, so an exception it throws lands in the frame's
  // console and nowhere this app can reach — which is how a broken build turns
  // into a black rectangle with no explanation. `runtime/report.js` catches the
  // first one on the other side and holds it; this asks for it and logs it.
  //
  // Asking rather than being told, because the failure that matters most is the
  // one thrown while the game loads, before this panel has mounted a listener.
  // A held error answers a poll that arrives late; a pushed one would be gone.
  useEffect(() => {
    const frame = frameRef.current;
    if (!ready || !frame) return;

    // The frame reports its first error and only that one, so there is exactly
    // one report per load to make. Past it, the poll has nothing left to learn.
    let reported = false;

    const ping = () => {
      frame.contentWindow?.postMessage({ type: "game-ping" }, "*");
    };

    const onMessage = (event: MessageEvent) => {
      // The frame is the only window this panel has anything to hear from, and
      // its origin is a signed url that isn't known until it loads — so the
      // check is identity, which is the stronger of the two anyway.
      if (reported || !ready || event.source !== frame.contentWindow) return;

      const frameError = readError(event.data);
      if (!frameError) return;

      reported = true;
      clearInterval(timer);

      // Attributes take strings, numbers and booleans, so the halves of a
      // report the frame couldn't fill in are left out rather than sent empty:
      // a syntax error carries a position and no stack, a rejected load a stack
      // and no position, and a failed script tag neither.
      const attributes: Record<string, string | number | boolean> = {
        "game.id": gameId,
        "game.revision": ready.revision,
        "exception.message": frameError.message,
      };

      if (frameError.stack) {
        attributes["exception.stacktrace"] = withoutQuery(frameError.stack);
      }
      if (frameError.source) {
        attributes["code.file.path"] = withoutQuery(frameError.source);
      }
      if (frameError.line !== null) attributes["code.line.number"] = frameError.line;
      if (frameError.column !== null) attributes["code.column.number"] = frameError.column;

      Sentry.logger.error(Sentry.logger.fmt`Game preview crashed: ${frameError.message}`, attributes);
    };

    window.addEventListener("message", onMessage);
    const timer = setInterval(ping, HEALTH_POLL_MS);
    ping();

    return () => {
      window.removeEventListener("message", onMessage);
      clearInterval(timer);
    };
  }, [ready, gameId]);

  if (!ready && !error) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden="true" />
        {preview.starting}
      </div>
    );
  }

  if (!ready) {
    const status = isAxiosError(error?.cause) ? error.cause.response?.status : undefined;
    const message = status === 404 ? preview.notFound : status === 409 ? preview.notReady : preview.unavailable;

    return (
      <p className="flex h-full items-center justify-center p-4 text-center text-sm text-muted-foreground">{message}</p>
    );
  }

  return (
    <iframe
      ref={frameRef}
      // Daytona signs a preview url per sandbox, not per build, so a reload
      // normally hands the iframe the src it is already showing — and setting
      // `src` to its current value is not a navigation. The revision keys the
      // element instead, so React tears the old frame down and mounts a new
      // one, which loads whatever the sandbox now serves.
      key={ready.revision}
      src={ready.url}
      title={preview.title}
      className="h-full w-full border-0 bg-white"
    />
  );
}
