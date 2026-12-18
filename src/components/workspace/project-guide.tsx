"use client";

import { ArrowDownIcon, BookOpenIcon } from "lucide-react";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { useI18n } from "@/i18n/context";

export function ProjectGuide() {
  const { messages } = useI18n();
  const { projectGuide: guide } = messages;

  return (
    <SidebarMenuItem>
      <Sheet>
        <SheetTrigger render={<SidebarMenuButton tooltip={guide.title} className="pointer-coarse:min-h-11" />}>
          <BookOpenIcon aria-hidden />
          <span>{guide.title}</span>
        </SheetTrigger>
        <SheetContent
          closeLabel={messages.close}
          className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[27rem]"
        >
          <SheetHeader className="border-b px-4 py-5 pr-16 sm:px-6 sm:pr-16">
            <SheetTitle>{guide.title}</SheetTitle>
            <SheetDescription>{guide.description}</SheetDescription>
          </SheetHeader>
          <div
            role="region"
            aria-label={guide.title}
            tabIndex={0}
            className="min-h-0 space-y-5 overflow-y-auto p-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset sm:p-6"
          >
            <section className="space-y-2">
              <h3 className="font-semibold">{guide.architecture}</h3>
              <ol className="space-y-1">
                {[
                  ["Vercel Web", guide.web],
                  ["Trigger.dev Development", guide.dispatcher],
                  [guide.workerTitle, guide.worker],
                ].map(([name, detail], index) => (
                  <li key={name}>
                    {index > 0 && <ArrowDownIcon aria-hidden className="mx-3 mb-1 size-3.5 text-primary" />}
                    <div className="rounded-lg border bg-muted px-3 py-2">
                      <h4 className="font-medium">{name}</h4>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <a
                href="https://github.com/BlackishGreen33/Gamebox/blob/main/README.md#部署"
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-8 items-center rounded-sm text-xs text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
              >
                {guide.deployment}
              </a>
            </section>
            <section className="space-y-2 border-t pt-4">
              <h3 className="font-semibold">{guide.memory}</h3>
              <p>{guide.draft}</p>
              <p>{guide.history}</p>
              <p>{guide.references}</p>
            </section>
            <section className="space-y-2 border-t pt-4">
              <h3 className="font-semibold">{guide.versions}</h3>
              <p>{guide.play}</p>
              <p>{guide.shares}</p>
            </section>
          </div>
        </SheetContent>
      </Sheet>
    </SidebarMenuItem>
  );
}
