"use client";

import * as Sentry from "@sentry/nextjs";
import { CircleAlertIcon, Gamepad2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyMedia } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { PreviewRequestError, useGamePreview } from "@/hooks/use-game-preview";
import { MAX_GAME_TRIANGLES } from "@/libs/games/chat-options";
import { useI18n } from "@/libs/i18n/context";

const HEALTH_POLL_MS = 1000;
const STARTUP_TIMEOUT_MS = 12_000;

const frameStatus = z.object({
  type: z.literal("game-status"),
  startup: z.enum(["waiting", "welcome", "rendered"]).optional(),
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

type FrameHealth = "ready" | "welcome" | "connectionTimeout" | "renderTimeout" | "crashed";

/**
 * The running game, embedded from its sandbox.
 *
 * The url can't be resolved on the server with the rest of the page: fetching
 * it starts the sandbox's server, which takes seconds on a cold sandbox and
 * would hold the whole chat behind it. So the panel mounts first and asks for
 * the url itself.
 *
 * `revision` identifies the latest game file edit in the conversation.
 *
 * Mounted under a `key` of the game id, so switching games remounts this with
 * fresh state instead of showing the previous game while the new url loads.
 */
export function ChatPreview({
  gameId,
  revision,
  visible,
}: {
  gameId: string;
  revision: string | undefined;
  visible: boolean;
}) {
  const { locale, messages } = useI18n();
  const { preview } = messages;
  const { data, error, isFetching, refetch } = useGamePreview(gameId, revision, visible);
  const [lastPreview, setLastPreview] = useState<typeof data>();
  if (data && data !== lastPreview) {
    setLastPreview(data);
  }
  const ready = data === undefined ? lastPreview : data;
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [reload, setReload] = useState(0);
  const frameKey = ready ? `${ready.key}:${reload}` : undefined;
  const [health, setHealth] = useState<{ key: string; status: FrameHealth }>();
  const [budget, setBudget] = useState<{ key: string; triangles: number }>();
  const measuredFrame = useRef<string>(undefined);

  useEffect(() => {
    if (!error) return;

    Sentry.logger.error(Sentry.logger.fmt`Preview unavailable for game ${gameId}`, {
      "game.id": gameId,
      "game.revision": revision ?? "initial",
      "exception.message": error.message,
      "preview.first_load": !lastPreview,
    });
  }, [error, gameId, lastPreview, revision]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!visible || !ready || !frame || !frameKey) return;

    const { origin, hostname } = new URL(ready.url);
    const key = frameKey;
    const startedAt = performance.now();
    let responded = false;
    let startupResolved = false;
    let peakTriangles = MAX_GAME_TRIANGLES;

    const recordStartup = (outcome: "rendered" | "connection_timeout" | "render_timeout" | "crashed") => {
      if (measuredFrame.current === key) return;

      measuredFrame.current = key;
      Sentry.logger.info("Game preview startup", {
        "game.id": gameId,
        "game.revision": ready.revision ?? "initial",
        "preview.outcome": outcome,
        duration_ms: Math.round(performance.now() - startedAt),
      });
    };

    const timeout = window.setTimeout(() => {
      setHealth({ key, status: responded ? "renderTimeout" : "connectionTimeout" });
      recordStartup(responded ? "render_timeout" : "connection_timeout");
    }, STARTUP_TIMEOUT_MS);
    const ping = () => frame.contentWindow?.postMessage({ type: "game-ping" }, origin);

    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== origin) return;
      const result = frameStatus.safeParse(event.data);
      if (!result.success) return;

      responded = true;
      const { startup, peakTriangles: triangles, error: frameError } = result.data;
      if (!frameError) {
        if (!startupResolved && startup !== "waiting") {
          startupResolved = true;
          clearTimeout(timeout);
          // Older sandboxes report connectivity and errors without the render signal.
          setHealth({ key, status: startup === "welcome" ? "welcome" : "ready" });
          if (startup === "rendered") recordStartup("rendered");
        }
        if (triangles !== undefined && triangles > peakTriangles) {
          peakTriangles = triangles;
          setBudget({ key, triangles });
        }
        return;
      }

      stopMonitoring();
      setHealth({ key, status: "crashed" });
      if (!startupResolved) recordStartup("crashed");

      // A signed preview can carry credentials in the hostname and query.
      const redactPreview = (value: string) => value.replaceAll(hostname, "[preview]").replace(/[?#][^\s)'"]*/g, "");
      const attributes: Record<string, string | number | boolean> = {
        "game.id": gameId,
        "game.revision": ready.revision ?? "initial",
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

    const stopMonitoring = () => {
      frame.removeEventListener("load", ping);
      window.removeEventListener("message", onMessage);
      clearInterval(timer);
      clearTimeout(timeout);
    };

    window.addEventListener("message", onMessage);
    frame.addEventListener("load", ping);
    const timer = setInterval(ping, HEALTH_POLL_MS);
    ping();

    return stopMonitoring;
  }, [ready, gameId, frameKey, visible]);

  const frameHealth = health?.key === frameKey ? health?.status : undefined;
  const httpStatus = error instanceof PreviewRequestError ? error.status : undefined;
  const requestError = httpStatus === 404 ? preview.notFound : preview.unavailable;
  const loading = isFetching || Boolean(ready && !error && !frameHealth);
  const waitingForFrame =
    !loading && !error && (frameHealth === "connectionTimeout" || frameHealth === "renderTimeout");
  const confirmAccess = waitingForFrame && frameHealth === "connectionTimeout";
  const showWelcome = !loading && !error && frameHealth === "welcome";
  const overBudget = !loading && !error && budget?.key === frameKey && budget !== undefined && frameHealth === "ready";
  const healthMessage = {
    welcome: preview.notReady,
    connectionTimeout: preview.loadTimeout,
    renderTimeout: preview.loadTimeout,
    crashed: preview.runtimeError,
    ready: overBudget
      ? preview.triangleBudget
          .replace("{count}", budget.triangles.toLocaleString(locale))
          .replace("{limit}", MAX_GAME_TRIANGLES.toLocaleString(locale))
      : undefined,
  } satisfies Record<FrameHealth, string | undefined>;
  const loadingMessage = health ? preview.updating : preview.starting;
  const status = loading ? loadingMessage : error ? requestError : frameHealth && healthMessage[frameHealth];
  const canRetry = !loading && (error ? httpStatus !== 404 : waitingForFrame || frameHealth === "crashed");

  return (
    <div className="relative h-full min-h-0 bg-muted/25">
      {!ready && !status && (
        <Empty className="h-full gap-2">
          <EmptyMedia variant="icon">
            <Gamepad2Icon aria-hidden />
          </EmptyMedia>
          <EmptyDescription>{preview.notReady}</EmptyDescription>
        </Empty>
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
        <div className="pointer-events-none absolute inset-x-3 top-3 flex justify-center">
          <Alert
            role={loading || showWelcome || overBudget ? "status" : "alert"}
            className="pointer-events-auto w-fit max-w-sm"
          >
            {loading ? (
              <Spinner aria-hidden role={undefined} />
            ) : showWelcome ? (
              <Gamepad2Icon aria-hidden />
            ) : (
              <CircleAlertIcon aria-hidden />
            )}
            <AlertTitle>{status}</AlertTitle>
            {confirmAccess && <AlertDescription>{preview.confirmAccess}</AlertDescription>}
            {canRetry && (
              <div className="col-start-2 mt-2 flex flex-wrap gap-2">
                {confirmAccess && ready && (
                  <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<a href={ready.url} target="_blank" rel="noreferrer" />}
                  >
                    {preview.openInTab}
                  </Button>
                )}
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
              </div>
            )}
          </Alert>
        </div>
      )}
    </div>
  );
}
