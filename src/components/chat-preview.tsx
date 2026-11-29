"use client";

import * as Sentry from "@sentry/nextjs";
import { isAxiosError } from "axios";
import { CircleAlertIcon, Gamepad2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useGamePreview } from "@/hooks/use-game-preview";
import { MAX_GAME_TRIANGLES } from "@/libs/games/chat-options";
import { useI18n } from "@/libs/i18n/context";

const HEALTH_POLL_MS = 1000;
const FIRST_REPLY_TIMEOUT_MS = 12_000;

const frameStatus = z.object({
  type: z.literal("game-status"),
  peakTriangles: z.int().nonnegative().optional(),
  error: z
    .object({
      message: z.string(),
      source: z.string(),
      line: z.number().nullable(),
      column: z.number().nullable(),
      stack: z.string(),
    })
    .nullable(),
});

/**
 * The running game, embedded from its sandbox.
 *
 * The url can't be resolved on the server with the rest of the page: fetching
 * it starts the sandbox's server, which takes seconds on a cold sandbox and
 * would hold the whole chat behind it. So the panel mounts first and asks for
 * the url itself.
 *
 * When a turn finishes, `revision` advances so the preview can show any files
 * the agent edited. A conversation can also finish a turn without game files.
 *
 * Mounted under a `key` of the game id, so switching games remounts this with
 * fresh state instead of showing the previous game while the new url loads.
 */
export function ChatPreview({ gameId, revision, enabled }: { gameId: string; revision: number; enabled: boolean }) {
  const { locale, messages } = useI18n();
  const { preview } = messages;
  const { data, error, isFetching, refetch } = useGamePreview(gameId, revision, enabled);
  const [lastPreview, setLastPreview] = useState<typeof data>();
  if (data && data !== lastPreview) {
    setLastPreview(data);
  }
  const ready = data === undefined ? lastPreview : data;
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [reload, setReload] = useState(0);
  const frameKey = ready ? `${ready.key}:${reload}` : undefined;
  const [health, setHealth] = useState<{ key: string; status: "ready" | "timedOut" | "crashed" }>();
  const [budget, setBudget] = useState<{ key: string; triangles: number }>();

  useEffect(() => {
    if (!error) return;

    Sentry.logger.error(Sentry.logger.fmt`Preview unavailable for game ${gameId}`, {
      "game.id": gameId,
      "game.revision": revision,
      "exception.message": error.message,
      "preview.first_load": revision === 0,
    });
  }, [error, gameId, revision]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!ready || !frame || !frameKey) return;

    const { origin, hostname } = new URL(ready.url);
    const key = frameKey;
    let responded = false;
    let peakTriangles = MAX_GAME_TRIANGLES;
    const timeout = window.setTimeout(() => setHealth({ key, status: "timedOut" }), FIRST_REPLY_TIMEOUT_MS);
    const ping = () => frame.contentWindow?.postMessage({ type: "game-ping" }, origin);

    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== origin) return;
      const result = frameStatus.safeParse(event.data);
      if (!result.success) return;

      if (!responded) {
        responded = true;
        clearTimeout(timeout);
        setHealth({ key, status: "ready" });
      }
      if (result.data.peakTriangles !== undefined && result.data.peakTriangles > peakTriangles) {
        peakTriangles = result.data.peakTriangles;
        setBudget({ key, triangles: peakTriangles });
      }
      const frameError = result.data.error;
      if (!frameError) return;

      clearInterval(timer);
      window.removeEventListener("message", onMessage);
      setHealth({ key, status: "crashed" });

      // A signed preview can carry credentials in the hostname and query.
      const redactPreview = (value: string) => value.replaceAll(hostname, "[preview]").replace(/[?#][^\s)'"]*/g, "");
      const attributes: Record<string, string | number | boolean> = {
        "game.id": gameId,
        "game.revision": ready.revision,
        "exception.message": redactPreview(frameError.message),
      };

      if (frameError.stack) {
        attributes["exception.stacktrace"] = redactPreview(frameError.stack);
      }
      if (frameError.source) {
        attributes["code.file.path"] = redactPreview(frameError.source);
      }
      if (frameError.line !== null) attributes["code.line.number"] = frameError.line;
      if (frameError.column !== null) attributes["code.column.number"] = frameError.column;

      Sentry.logger.error("Game preview crashed", attributes);
    };

    window.addEventListener("message", onMessage);
    const timer = setInterval(ping, HEALTH_POLL_MS);
    ping();

    return () => {
      window.removeEventListener("message", onMessage);
      clearInterval(timer);
      clearTimeout(timeout);
    };
  }, [ready, gameId, frameKey]);

  const frameHealth = health?.key === frameKey ? health?.status : undefined;
  const httpStatus = isAxiosError(error?.cause) ? error.cause.response?.status : undefined;
  const requestError = httpStatus === 404 ? preview.notFound : preview.unavailable;
  const loading = isFetching || Boolean(ready && !error && !frameHealth);
  const overBudget = budget?.key === frameKey && budget !== undefined && frameHealth === "ready";
  const status = loading
    ? health
      ? preview.updating
      : preview.starting
    : error
      ? requestError
      : frameHealth === "timedOut"
        ? preview.loadTimeout
        : frameHealth === "crashed"
          ? preview.runtimeError
          : overBudget
            ? preview.triangleBudget
                .replace("{count}", budget.triangles.toLocaleString(locale))
                .replace("{limit}", MAX_GAME_TRIANGLES.toLocaleString(locale))
            : undefined;
  const canRetry = Boolean(status) && !loading && !overBudget && httpStatus !== 404;
  const waitingForFrame = !loading && !error && frameHealth === "timedOut";

  return (
    <div className="relative h-full min-h-0 bg-muted/25">
      <p role="status" className="sr-only">
        {loading ? undefined : status}
      </p>
      {!ready && !status && (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm">
          <Gamepad2Icon className="size-5 text-muted-foreground" aria-hidden />
          <p className="text-muted-foreground">{preview.notReady}</p>
        </div>
      )}
      {ready && (
        <iframe
          key={frameKey}
          ref={frameRef}
          src={ready.url}
          title={preview.title}
          referrerPolicy="no-referrer"
          className="block h-full w-full border-0 bg-background"
        />
      )}
      {status && (
        <div
          className={
            ready
              ? "pointer-events-none absolute inset-x-3 top-3 flex justify-center"
              : "grid h-full place-items-center p-4"
          }
        >
          <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-xl border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-sm">
            <div className="flex max-w-sm items-start gap-2">
              {loading ? (
                <Spinner aria-hidden />
              ) : (
                <CircleAlertIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              )}
              <div>
                <p>{status}</p>
                {waitingForFrame && <p className="text-xs text-muted-foreground">{preview.confirmAccess}</p>}
              </div>
            </div>
            {waitingForFrame && ready && (
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<a href={ready.url} target="_blank" rel="noreferrer" />}
              >
                {preview.openInTab}
              </Button>
            )}
            {canRetry && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  // Keep the existing confirmation when reloading a live link.
                  if (waitingForFrame && data && Date.now() < data.refreshAt) {
                    setReload((current) => current + 1);
                  } else {
                    void refetch();
                  }
                }}
              >
                {messages.retry}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
