"use client";

import type { UIMessage } from "ai";
import { atom, useAtom } from "jotai";
import { Gamepad2Icon, GitForkIcon, MessageSquareIcon, PanelRightCloseIcon, PanelRightOpenIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { HeaderGameMenu, MobileSidebarTrigger } from "@/components/app-sidebar";
import { ChatThread } from "@/components/chat-thread";
import { Button, buttonVariants } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ActionTooltip } from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import { gamePreviewRevision } from "@/libs/games/chat-delivery";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

const ChatPreview = dynamic(() => import("@/components/chat-preview").then((module) => module.ChatPreview), {
  ssr: false,
  loading: PreviewLoading,
});

const previewOpenPreference = atom(true);
const chatPanelWidth = atom(40);
const chatPanelId = "game-chat-panel";
const previewPanelId = "game-preview-panel";
const viewToggleClassName =
  "relative rounded-md text-muted-foreground transition-colors hover:bg-transparent aria-pressed:bg-transparent aria-pressed:text-foreground motion-safe:transition-[color,scale] motion-safe:active:scale-[0.97] pointer-coarse:min-h-11";

function PreviewLoading() {
  const { messages } = useI18n();

  return (
    <div
      role="status"
      className="flex h-full items-center justify-center gap-2 bg-muted/25 text-sm text-muted-foreground"
    >
      <Spinner aria-hidden />
      {messages.preview.starting}
    </div>
  );
}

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
  const mobile = useIsMobile(true);
  const [view, setView] = useState<"chat" | "preview">("chat");
  const [previewOpen, setPreviewOpen] = useAtom(previewOpenPreference);
  const [chatWidth, setChatWidth] = useAtom(chatPanelWidth);
  const [previewActivated, setPreviewActivated] = useState(false);
  const [previewState, setPreviewState] = useState(() => ({
    available: hasPreview,
    revision: gamePreviewRevision(initialMessages),
  }));
  const router = useRouter();
  const metered = credits !== null;
  const previewVisible = mobile ? view === "preview" : previewOpen;
  if (previewVisible && previewState.available && !previewActivated) {
    setPreviewActivated(true);
  }

  const handleRestore = useCallback((messages: UIMessage[], available: boolean) => {
    const revision = gamePreviewRevision(messages);
    setPreviewState((current) =>
      current.available === available && current.revision === revision ? current : { available, revision },
    );
  }, []);

  const handleTurnComplete = useCallback(
    (messages: UIMessage[]) => {
      const revision = gamePreviewRevision(messages);
      if (revision) {
        setPreviewState((current) =>
          current.available && current.revision === revision ? current : { available: true, revision },
        );
      }
      if (metered) router.refresh();
    },
    [metered, router],
  );

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 md:px-5">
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
          <ActionTooltip label={previewOpen ? preview.hide : preview.open}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="hidden text-muted-foreground md:inline-flex"
              aria-label={previewOpen ? preview.hide : preview.open}
              aria-expanded={previewOpen}
              aria-controls={previewPanelId}
              onClick={() => setPreviewOpen((open) => !open)}
            >
              {previewOpen ? <PanelRightCloseIcon /> : <PanelRightOpenIcon />}
            </Button>
          </ActionTooltip>
          <HeaderGameMenu gameId={gameId} />
        </div>
      </header>
      <div className="border-b border-border/70 px-4 py-2 md:hidden">
        <ToggleGroup
          aria-label={preview.viewLabel}
          value={[view]}
          onValueChange={([next]) => {
            if (next === "chat" || next === "preview") setView(next);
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
          <ToggleGroupItem value="chat" aria-controls={chatPanelId} className={viewToggleClassName}>
            <MessageSquareIcon aria-hidden />
            {preview.chatTab}
          </ToggleGroupItem>
          <ToggleGroupItem value="preview" aria-controls={previewPanelId} className={viewToggleClassName}>
            <Gamepad2Icon aria-hidden />
            {preview.tab}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup
          disabled={mobile || !previewOpen}
          defaultLayout={{ [chatPanelId]: chatWidth, [previewPanelId]: 100 - chatWidth }}
          onLayoutChanged={(layout, { isUserInteraction }) => {
            if (isUserInteraction) setChatWidth(layout[chatPanelId]);
          }}
          className={cn(
            "max-md:[&>[data-panel]]:grow!",
            view === "chat"
              ? "max-md:[&>[data-panel]:last-child]:hidden!"
              : "max-md:[&>[data-panel]:first-child]:hidden!",
            !previewOpen && "md:[&>[data-panel]:first-child]:grow! md:[&>[data-panel]:last-child]:hidden!",
          )}
        >
          <ResizablePanel id={chatPanelId} defaultSize={`${chatWidth}%`} minSize="25" className="min-w-0">
            <ChatThread
              {...{ gameId, title, credits, initialMessages }}
              onRestore={handleRestore}
              onTurnComplete={handleTurnComplete}
            />
          </ResizablePanel>
          <ResizableHandle
            withHandle
            aria-label={preview.resize}
            className={cn(
              "transition-colors hover:bg-ring/50 focus-visible:bg-ring max-md:hidden",
              !previewOpen && "hidden",
            )}
          />
          <ResizablePanel
            id={previewPanelId}
            defaultSize={`${100 - chatWidth}%`}
            minSize="30"
            className="min-w-0 motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-70"
          >
            {previewActivated && previewState.available ? (
              <ChatPreview gameId={gameId} revision={previewState.revision} visible={previewVisible} />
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
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  );
}
