"use client";

import { MessageSquareIcon } from "lucide-react";

import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Game } from "@/libs/db/schema";
import { useI18n } from "@/libs/i18n/context";

export function ConversationSearch({
  games,
  open,
  onOpenChange,
  onSelect,
}: {
  games: Pick<Game, "id" | "title">[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (id: string) => void;
}) {
  const {
    messages: { close, sidebar },
  } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={close}
        className="top-[min(24%,10rem)] translate-y-0 gap-2 p-2 motion-reduce:animate-none sm:max-w-md"
      >
        <DialogTitle className="px-2 pt-3 pr-10 pb-1">{sidebar.search}</DialogTitle>
        <Command>
          <CommandInput aria-label={sidebar.search} placeholder={sidebar.searchPlaceholder} />
          <CommandList label={sidebar.recents}>
            <CommandEmpty>{games.length ? sidebar.searchEmpty : sidebar.empty}</CommandEmpty>
            {games.map(({ id, title }) => (
              <CommandItem
                key={id}
                value={id}
                keywords={[title]}
                onSelect={() => onSelect(id)}
                className="pointer-coarse:min-h-11"
              >
                <MessageSquareIcon aria-hidden />
                <span className="truncate">{title}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
