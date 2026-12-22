"use client";

import * as Sentry from "@sentry/nextjs";
import { CircleAlertIcon, Gamepad2Icon, MessageSquarePlusIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { z } from "zod";

import { useGamePreview } from "@/client/hooks/use-game-preview";
import { PreviewRequestError } from "@/client/http";
import { PreviewVersionControls } from "@/components/preview/preview-version-controls";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyMedia } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ActionTooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/i18n/context";
import { MAX_GAME_TRIANGLES } from "@/libs/games/chat-options";
import type { GameVersionAction } from "@/libs/games/version-contract";

const HEALTH_POLL_MS = 1000;
const STARTUP_TIMEOUT_MS = 12_000;

const frameStatus = z.object({
  type: z.literal("game-status"),
  startup: z.enum(["waiting", "welcome", "rendered"]).optional(),
  peakTriangles: z.int().nonnegative().optional(),
  error: z.object({}).nullable(),
});

type FrameHealth = "ready" | "welcome" | "connectionTimeout" | "renderTimeout" | "crashed";

export type PreviewFrameState = {
  health?: FrameHealth;
  revision?: string;
  fileRevision?: string;
  current: boolean;
};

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
  onFrameChange,
  onVersionReplaced,
  feedbackAvailable,
  onFeedback,
}: {
  gameId: string;
  revision: string | undefined;
  visible: boolean;
  onFrameChange: (frame: PreviewFrameState) => void;
  onVersionReplaced: () => void;
  feedbackAvailable: boolean;
  onFeedback: (text: string) => void;
}) {
  const { locale, messages } = useI18n();
  const { preview } = messages;
  const { data, error, isFetching, refetch, updateVersions } = useGamePreview(gameId, revision, visible);
  const [lastPreview, setLastPreview] = useState<typeof data>();
  if (data && data !== lastPreview) {
    setLastPreview(data);
  }
  const ready = data === undefined ? lastPreview : data;
  const url = ready?.url;
  const previewRevision = ready?.revision;
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [reload, setReload] = useState(0);
  const frameKey = ready ? `${ready.key}:${reload}` : undefined;
  const [health, setHealth] = useState<{ key: string; status: FrameHealth }>();
  const [budget, setBudget] = useState<{ key: string; triangles: number }>();
  const measuredFrame = useRef<string>(undefined);
  const confirmedFrame = useRef<string>(undefined);
  const confirmRetry = useRef<{ key: string; after: number }>(undefined);
  const updatingVersions = useRef(false);
  const [versionAction, setVersionAction] = useState<GameVersionAction["action"]>();

  async function runVersionAction(key: string, action: GameVersionAction) {
    if (updatingVersions.current) return action.action === "confirm" ? undefined : preview.versionBusy;
    updatingVersions.current = true;
    setVersionAction(action.action);
    try {
      await updateVersions(key, action);
      if (action.action === "restore") {
        onVersionReplaced();
        await refetch();
        toast.add({ title: preview.versionRestored, type: "success" });
      }
    } catch (cause) {
      if (action.action === "confirm") {
        if (cause instanceof PreviewRequestError && cause.status === 409) {
          if (cause.message === "busy") {
            confirmRetry.current = { key, after: Date.now() + 5_000 };
          }
        } else {
          Sentry.captureException(cause, { tags: { "game.id": gameId } });
        }
        return;
      }
      if (cause instanceof PreviewRequestError && cause.status === 409) {
        if (cause.message === "busy") return preview.versionBusy;
        onVersionReplaced();
        await refetch();
        return preview.versionChanged;
      }
      return preview.versionFailed;
    } finally {
      updatingVersions.current = false;
      setVersionAction(undefined);
    }
  }

  const confirmRendered = useEffectEvent((key: string) => {
    const versions = data?.versions;
    const retry = confirmRetry.current;
    if (
      !data ||
      !versions?.checkpointable ||
      versions.canPublish ||
      key !== frameKey ||
      (confirmedFrame.current === key && (retry?.key !== data.key || Date.now() < retry.after)) ||
      isFetching ||
      updatingVersions.current
    ) {
      return;
    }
    confirmRetry.current = undefined;
    confirmedFrame.current = key;
    void runVersionAction(data.key, { action: "confirm", revision: versions.revision });
  });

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
    if (!visible || !url || !frame || !frameKey) return;

    const { origin } = new URL(url);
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
        "game.revision": previewRevision ?? "initial",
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
        if (startup === "rendered" || (startup === undefined && triangles !== undefined)) {
          confirmRendered(key);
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

      Sentry.logger.error("Game preview crashed", {
        "game.id": gameId,
        "game.revision": previewRevision ?? "initial",
      });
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
  }, [url, previewRevision, gameId, frameKey, visible]);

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

  const fileRevision = ready?.versions?.revision;
  const frameMatchesRequest = Boolean(data && previewRevision === revision && !loading && !error);
  useEffect(() => {
    onFrameChange({ health: frameHealth, revision: previewRevision, fileRevision, current: frameMatchesRequest });
  }, [frameMatchesRequest, fileRevision, frameHealth, onFrameChange, previewRevision]);

  const canDescribeFrame = frameHealth === "ready" || frameHealth === "crashed";
  const feedbackHint = !canDescribeFrame
    ? preview.feedbackLoading
    : !feedbackAvailable
      ? preview.feedbackLocked
      : undefined;

  function reportPlaytest() {
    if (!canDescribeFrame || !feedbackAvailable) return;
    const version = fileRevision ?? preview.feedbackUnknownVersion;
    onFeedback(
      [
        preview.feedbackHeader.replace("{version}", version),
        frameHealth === "crashed" && preview.feedbackRuntimeError,
        preview.feedbackSteps,
        preview.feedbackExpected,
        preview.feedbackActual,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-muted/25">
      <div className="@container flex min-h-9 shrink-0 items-center justify-between gap-2 border-b bg-card px-2 py-0.5 pointer-coarse:min-h-12">
        <span className="min-w-0 truncate pl-1 text-xs font-medium text-muted-foreground">{preview.title}</span>
        <div className="flex shrink-0 items-center gap-0.5">
          {ready?.versions && (
            <PreviewVersionControls
              gameId={gameId}
              versions={ready.versions}
              pending={versionAction}
              disabled={isFetching || !data}
              onAction={(action) => runVersionAction(ready.key, action)}
            />
          )}
          {ready && frameHealth !== "welcome" && (
            <ActionTooltip label={feedbackHint ?? preview.feedback}>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="@min-[26rem]:w-auto @min-[26rem]:gap-1.5 @min-[26rem]:px-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                disabled={Boolean(feedbackHint)}
                focusableWhenDisabled
                aria-label={preview.feedback}
                aria-describedby={feedbackHint ? "playtest-feedback-hint" : undefined}
                onClick={reportPlaytest}
              >
                <MessageSquarePlusIcon aria-hidden />
                <span className="hidden @min-[26rem]:inline">{preview.feedback}</span>
              </Button>
            </ActionTooltip>
          )}
        </div>
        {feedbackHint && (
          <span id="playtest-feedback-hint" className="sr-only">
            {feedbackHint}
          </span>
        )}
      </div>
      <div className="relative min-h-0 flex-1">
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
                      // Reuse the link if the game responded. Otherwise request a preview to wake an idle sandbox.
                      if (frameHealth === "renderTimeout" && data && Date.now() < data.refreshAt) {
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
    </div>
  );
}
