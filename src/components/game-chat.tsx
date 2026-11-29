"use client";

import type { UIMessage } from "ai";
import { Gamepad2Icon, MessageSquareIcon, PanelRightCloseIcon, PanelRightOpenIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { MobileSidebarTrigger } from "@/components/app-sidebar";
import { ChatPreview } from "@/components/chat-preview";
import { ChatThread } from "@/components/chat-thread";
import { GameMenu } from "@/components/game-menu";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { useIsMobile } from "@/hooks/use-mobile";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

export function GameChat({
  gameId,
  title,
  credits,
  initialMessages,
  sandboxId,
}: {
  gameId: string;
  title: string;
  credits: bigint | null;
  initialMessages: UIMessage[];
  sandboxId: string | null;
}) {
  const {
    messages: { preview },
  } = useI18n();
  const mobile = useIsMobile();
  const [view, setView] = useState<"chat" | "preview">("chat");
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewRevision, setPreviewRevision] = useState(0);
  const router = useRouter();
  const metered = credits !== null;

  const handleTurnComplete = useCallback(
    (previewChanged: boolean) => {
      if (previewChanged) setPreviewRevision((revision) => revision + 1);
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
          <GameMenu gameId={gameId} title={title} />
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
            <ChatThread {...{ gameId, title, credits, initialMessages }} onTurnComplete={handleTurnComplete} />
          </ResizablePanel>
          <ResizableHandle
            withHandle
            aria-label={preview.resize}
            className={cn("max-md:hidden", !previewOpen && "hidden")}
          />
          <ResizablePanel id="game-preview-panel" defaultSize="60" minSize="30" className="min-w-0">
            <ChatPreview
              gameId={gameId}
              revision={previewRevision}
              enabled={(mobile ? view === "preview" : previewOpen) && (sandboxId !== null || previewRevision > 0)}
            />
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  );
}
