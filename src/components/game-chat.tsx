"use client";

import type { UIMessage } from "ai";
import { Gamepad2Icon, GitForkIcon, MessageSquareIcon, PanelRightCloseIcon, PanelRightOpenIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { HeaderGameMenu, MobileSidebarTrigger } from "@/components/app-sidebar";
import { ChatThread } from "@/components/chat-thread";
import { Button, buttonVariants } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Spinner } from "@/components/ui/spinner";
import { useIsMobile } from "@/hooks/use-mobile";
import { gamePreviewRevision } from "@/libs/games/chat-delivery";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

const ChatPreview = dynamic(() => import("@/components/chat-preview").then((module) => module.ChatPreview), {
  ssr: false,
  loading: PreviewLoading,
});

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
  const [previewOpen, setPreviewOpen] = useState(true);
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
            <Link
              href={`/games/${forkedFromId}`}
              className={buttonVariants({ variant: "ghost", size: "icon-sm", className: "text-muted-foreground" })}
              aria-label={conversations.forkSource}
              title={conversations.forkSource}
            >
              <GitForkIcon aria-hidden />
            </Link>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="hidden text-muted-foreground md:inline-flex"
            aria-label={previewOpen ? preview.hide : preview.open}
            title={previewOpen ? preview.hide : preview.open}
            aria-expanded={previewOpen}
            aria-controls="game-preview-panel"
            onClick={() => setPreviewOpen(!previewOpen)}
          >
            {previewOpen ? <PanelRightCloseIcon /> : <PanelRightOpenIcon />}
          </Button>
          <HeaderGameMenu gameId={gameId} />
        </div>
      </header>
      <div className="border-b border-border/70 px-4 py-2 md:hidden">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <Button
            variant="ghost"
            aria-pressed={view === "chat"}
            onClick={() => setView("chat")}
            className="h-9 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs motion-reduce:transition-none pointer-coarse:min-h-11 pointer-coarse:[&:not([aria-pressed=true]):hover]:bg-transparent"
          >
            <MessageSquareIcon aria-hidden />
            {preview.chatTab}
          </Button>
          <Button
            variant="ghost"
            aria-pressed={view === "preview"}
            onClick={() => setView("preview")}
            className="h-9 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs motion-reduce:transition-none pointer-coarse:min-h-11 pointer-coarse:[&:not([aria-pressed=true]):hover]:bg-transparent"
          >
            <Gamepad2Icon aria-hidden />
            {preview.tab}
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup
          disabled={mobile || !previewOpen}
          className={cn(
            "max-md:[&>[data-panel]]:grow!",
            view === "chat"
              ? "max-md:[&>[data-panel]:last-child]:hidden!"
              : "max-md:[&>[data-panel]:first-child]:hidden!",
            !previewOpen && "md:[&>[data-panel]:first-child]:grow! md:[&>[data-panel]:last-child]:hidden!",
          )}
        >
          <ResizablePanel defaultSize="40" minSize="25" className="min-w-0">
            <ChatThread
              {...{ gameId, title, credits, initialMessages }}
              onRestore={handleRestore}
              onTurnComplete={handleTurnComplete}
            />
          </ResizablePanel>
          <ResizableHandle
            withHandle
            aria-label={preview.resize}
            className={cn("max-md:hidden", !previewOpen && "hidden")}
          />
          <ResizablePanel id="game-preview-panel" defaultSize="60" minSize="30" className="min-w-0">
            {previewActivated && previewState.available ? (
              <ChatPreview gameId={gameId} revision={previewState.revision} visible={previewVisible} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 bg-muted/25 p-6 text-center text-sm">
                <Gamepad2Icon className="size-5 text-muted-foreground" aria-hidden />
                <p className="text-muted-foreground">{preview.notReady}</p>
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  );
}
