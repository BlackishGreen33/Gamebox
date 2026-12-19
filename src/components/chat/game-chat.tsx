"use client";

import type { UIMessage } from "ai";
import { atom, useAtom } from "jotai";
import { Gamepad2Icon, GitForkIcon, MessageSquareIcon, PanelRightCloseIcon, PanelRightOpenIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import type { AppendPlaytestFeedback } from "@/components/chat/chat-composer";
import { ChatThread } from "@/components/chat/chat-thread";
import { ChatPreview, type PreviewFrameState } from "@/components/preview/chat-preview";
import { Button, buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ActionTooltip } from "@/components/ui/tooltip";
import { HeaderGameMenu, MobileSidebarTrigger } from "@/components/workspace/app-sidebar";
import { useI18n } from "@/i18n/context";
import { gamePreviewActivity } from "@/libs/games/chat-delivery";
import { cn } from "@/utils/cn";

const previewOpenPreference = atom(true);
const chatPanelWidth = atom(40);
const chatPanelId = "game-chat-panel";
const previewPanelId = "game-preview-panel";
const MIN_SPLIT_WIDTH = 800;
const viewToggleClassName =
  "relative rounded-md text-muted-foreground transition-colors hover:bg-transparent aria-pressed:bg-transparent aria-pressed:text-foreground motion-safe:transition-[color,scale] motion-safe:active:scale-[0.97] pointer-coarse:min-h-11";

export function GameChat({
  gameId,
  title,
  forkedFromId,
  credits,
  initialMessages,
  hasPreview,
}: {
  gameId: string;
  title: string;
  forkedFromId: string | null;
  credits: bigint | null;
  initialMessages: UIMessage[];
  hasPreview: boolean;
}) {
  const {
    messages: { conversations, preview },
  } = useI18n();
  const workspace = useRef<HTMLDivElement>(null);
  const [canSplit, setCanSplit] = useState(false);
  const [view, setView] = useState<"chat" | "preview">("chat");
  const [previewOpen, setPreviewOpen] = useAtom(previewOpenPreference);
  const [chatWidth, setChatWidth] = useAtom(chatPanelWidth);
  const [previewActivated, setPreviewActivated] = useState(false);
  const [previewRequested, setPreviewRequested] = useState(false);
  const [previewState, setPreviewState] = useState(() => {
    const { edit, firstFileRead } = gamePreviewActivity(initialMessages);
    return { available: hasPreview, edit, readDiscovered: Boolean(firstFileRead), editedHere: false };
  });
  const [frame, setFrame] = useState<PreviewFrameState>();
  const [restoredFrom, setRestoredFrom] = useState<string>();
  const [feedbackAvailable, setFeedbackAvailable] = useState(false);
  const appendFeedback = useRef<AppendPlaytestFeedback>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const previewRegion = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const metered = credits !== null;
  const { available, edit, readDiscovered, editedHere } = previewState;
  useEffect(() => {
    const element = workspace.current;
    if (!available || !element) return;
    const observer = new ResizeObserver(([entry]) => setCanSplit(entry.contentRect.width >= MIN_SPLIT_WIDTH));
    observer.observe(element);
    return () => observer.disconnect();
  }, [available]);
  const revision = edit?.toolCallId;
  const isWelcome = frame?.revision === revision && frame?.health === "welcome";
  const previewVisible =
    available &&
    (canSplit
      ? previewOpen && (previewRequested || ((Boolean(edit) || readDiscovered) && !isWelcome))
      : view === "preview");
  const showChat = canSplit || !previewVisible;
  const split = canSplit && previewVisible;
  if (previewVisible && !previewActivated) {
    setPreviewActivated(true);
  }

  const handleRestore = useCallback((messages: UIMessage[], hasSandbox: boolean) => {
    const activity = gamePreviewActivity(messages);
    setPreviewState((current) => ({
      available: hasSandbox,
      edit: activity.edit,
      readDiscovered: current.readDiscovered || Boolean(activity.firstFileRead),
      editedHere: current.editedHere && current.edit?.toolCallId === activity.edit?.toolCallId,
    }));
  }, []);

  const handleTurnComplete = useCallback(
    (messages: UIMessage[]) => {
      const activity = gamePreviewActivity(messages);
      setPreviewState((current) => ({
        available: current.available || Boolean(activity.edit || activity.firstFileRead),
        edit: activity.edit,
        readDiscovered: current.readDiscovered || Boolean(activity.firstFileRead),
        editedHere:
          Boolean(activity.edit) && (current.editedHere || activity.edit?.toolCallId !== current.edit?.toolCallId),
      }));
      if (metered) router.refresh();
    },
    [metered, router],
  );

  function openPreview() {
    setPreviewRequested(true);
    if (canSplit) setPreviewOpen(true);
    else setView("preview");
    requestAnimationFrame(() => previewRegion.current?.focus());
  }

  function addFeedback(text: string) {
    if (!appendFeedback.current?.(text)) return;
    setView("chat");
    requestAnimationFrame(() => input.current?.focus());
  }

  const playtest =
    available && edit && restoredFrom !== edit.toolCallId && !isWelcome
      ? {
          messageId: edit.messageId,
          label:
            editedHere &&
            frame?.current &&
            frame.revision === revision &&
            frame.fileRevision &&
            frame.health === "ready"
              ? preview.playThisVersion
              : preview.openCurrent,
          open: openPreview,
        }
      : undefined;

  return (
    <div ref={workspace} className="flex h-dvh min-w-0 flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-card px-4 md:px-6 pointer-coarse:h-14">
        <div className="flex min-w-0 items-center gap-1.5">
          <MobileSidebarTrigger />
          <h1 className="truncate font-heading text-sm font-semibold sm:text-base" title={title}>
            {title}
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {forkedFromId && (
            <ActionTooltip label={conversations.forkSource}>
              <Link
                href={`/games/${forkedFromId}`}
                className={buttonVariants({ variant: "ghost", size: "icon-sm", className: "text-muted-foreground" })}
                aria-label={conversations.forkSource}
              >
                <GitForkIcon aria-hidden />
              </Link>
            </ActionTooltip>
          )}
          {canSplit && available && (
            <ActionTooltip label={previewVisible ? preview.hide : preview.open}>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground aria-expanded:not-hover:bg-transparent pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                aria-label={previewVisible ? preview.hide : preview.open}
                aria-expanded={previewVisible}
                aria-controls={previewPanelId}
                onClick={() => {
                  if (!previewVisible) setPreviewRequested(true);
                  setPreviewOpen(!previewVisible);
                }}
              >
                {previewVisible ? <PanelRightCloseIcon /> : <PanelRightOpenIcon />}
              </Button>
            </ActionTooltip>
          )}
          <HeaderGameMenu gameId={gameId} />
        </div>
      </header>
      {!canSplit && available && (
        <div className="border-b bg-card px-4 py-2">
          <ToggleGroup
            aria-label={preview.viewLabel}
            value={[view]}
            onValueChange={([next]) => {
              if (next === "chat" || next === "preview") setView(next);
              if (next === "preview") setPreviewRequested(true);
            }}
            size="lg"
            className="relative isolate grid w-full grid-cols-2 gap-1 bg-muted p-1"
          >
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.375rem)] rounded-md bg-background shadow-xs motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out",
                view === "preview" && "translate-x-[calc(100%+0.25rem)]",
              )}
            />
            <ToggleGroupItem type="button" value="chat" aria-controls={chatPanelId} className={viewToggleClassName}>
              <MessageSquareIcon aria-hidden data-icon="inline-start" />
              {preview.chatTab}
            </ToggleGroupItem>
            <ToggleGroupItem
              type="button"
              value="preview"
              aria-controls={previewPanelId}
              className={viewToggleClassName}
            >
              <Gamepad2Icon aria-hidden data-icon="inline-start" />
              {preview.tab}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup
          disabled={!split}
          defaultLayout={{ [chatPanelId]: chatWidth, [previewPanelId]: 100 - chatWidth }}
          onLayoutChanged={(layout, { isUserInteraction }) => {
            if (isUserInteraction) setChatWidth(layout[chatPanelId]);
          }}
          className={cn(
            "[&>[data-separator=active]+[data-panel]_iframe]:pointer-events-none",
            !split && "[&>[data-panel]]:grow!",
            !showChat && "[&>[data-panel]:first-child]:hidden!",
            !previewVisible && "[&>[data-panel]:last-child]:hidden!",
          )}
        >
          <ResizablePanel id={chatPanelId} defaultSize={`${chatWidth}%`} minSize="320px" className="min-w-0">
            <ChatThread
              {...{ gameId, title, credits, initialMessages }}
              onRestore={handleRestore}
              onTurnComplete={handleTurnComplete}
              playtest={playtest}
              inputRef={input}
              feedbackRef={appendFeedback}
              onFeedbackAvailable={setFeedbackAvailable}
            />
          </ResizablePanel>
          <ResizableHandle
            withHandle
            aria-label={preview.resize}
            className={cn("transition-colors hover:bg-ring/50 focus-visible:bg-ring", !split && "hidden!")}
          />
          <ResizablePanel
            id={previewPanelId}
            defaultSize={`${100 - chatWidth}%`}
            minSize="320px"
            className="min-w-0 motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-70"
          >
            <div
              ref={previewRegion}
              role="region"
              aria-label={preview.title}
              tabIndex={-1}
              className="h-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
            >
              {previewActivated && available ? (
                <ChatPreview
                  gameId={gameId}
                  revision={revision}
                  visible={previewVisible}
                  onFrameChange={setFrame}
                  onVersionReplaced={() => setRestoredFrom(edit?.toolCallId)}
                  feedbackAvailable={feedbackAvailable}
                  onFeedback={addFeedback}
                />
              ) : (
                <Empty className="h-full rounded-none bg-muted/25">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Gamepad2Icon aria-hidden />
                    </EmptyMedia>
                    <EmptyDescription>{preview.notReady}</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  );
}
