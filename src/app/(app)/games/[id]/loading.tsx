"use client";

import { MobileSidebarTrigger } from "@/components/app-sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/libs/i18n/context";

export default function LoadingGame() {
  const { messages } = useI18n();

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 md:px-5">
        <div className="flex min-w-0 items-center gap-1.5">
          <MobileSidebarTrigger />
          <p role="status" className="truncate text-sm text-muted-foreground">
            {messages.sidebar.openingGame}
          </p>
        </div>
      </header>
      <div className="grid min-h-0 flex-1 md:grid-cols-[2fr_3fr]">
        <div className="flex min-h-0 flex-col justify-between gap-6 px-4 py-6" aria-hidden>
          <Skeleton className="h-10 w-2/5 self-end motion-reduce:animate-none" />
          <Skeleton className="h-24 w-full motion-reduce:animate-none" />
        </div>
        <div className="hidden border-l border-border/70 bg-muted/25 md:block" />
      </div>
    </div>
  );
}
