"use client";

import type { UIMessage } from "ai";
import { Gamepad2Icon, MessageSquareIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { ChatPreview } from "@/components/chat-preview";
import { ChatThread } from "@/components/chat-thread";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { useIsMobile } from "@/hooks/use-mobile";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

export function GameChat({
  gameId,
  credits,
  initialMessages,
  modelId,
  sandboxId,
}: {
  gameId: string;
  credits: bigint | null;
  initialMessages: UIMessage[];
  modelId?: string;
  sandboxId: string | null;
}) {
  const {
    messages: { preview },
  } = useI18n();
  const mobile = useIsMobile();
  const [view, setView] = useState<"chat" | "preview">("chat");
  const [previewRevision, setPreviewRevision] = useState(0);
  const router = useRouter();
  const metered = credits !== null;

  const handleTurnComplete = useCallback(() => {
    setPreviewRevision((revision) => revision + 1);
    if (metered) router.refresh();
  }, [metered, router]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-border/70 px-4 py-2 md:hidden">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <Button
            variant="ghost"
            aria-pressed={view === "chat"}
            onClick={() => setView("chat")}
            className="h-9 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs motion-reduce:transition-none"
          >
            <MessageSquareIcon aria-hidden />
            {preview.chatTab}
          </Button>
          <Button
            variant="ghost"
            aria-pressed={view === "preview"}
            onClick={() => setView("preview")}
            className="h-9 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs motion-reduce:transition-none"
          >
            <Gamepad2Icon aria-hidden />
            {preview.tab}
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup
          disabled={mobile}
          className={cn(
            "max-md:[&>[data-panel]]:grow!",
            view === "chat"
              ? "max-md:[&>[data-panel]:last-child]:hidden!"
              : "max-md:[&>[data-panel]:first-child]:hidden!",
          )}
        >
          <ResizablePanel defaultSize="40" minSize="25" className="min-w-0">
            <ChatThread {...{ gameId, credits, initialMessages, modelId }} onTurnComplete={handleTurnComplete} />
          </ResizablePanel>
          <ResizableHandle withHandle aria-label={preview.resize} className="max-md:hidden" />
          <ResizablePanel defaultSize="60" minSize="30" className="min-w-0">
            {sandboxId !== null || previewRevision > 0 ? (
              <ChatPreview gameId={gameId} revision={previewRevision} />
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
