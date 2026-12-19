"use client";

import { MessageSquareIcon, XIcon } from "lucide-react";
import {
  type ComponentProps,
  type ReactElement,
  type RefObject,
  Suspense,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n/context";
import type { SidebarGame, SidebarProject } from "@/types/sidebar";

export const conversationSearchId = "conversation-search";
const titleId = "conversation-search-title";
type SearchProps = {
  data: Promise<{ games: SidebarGame[]; projects: SidebarProject[] }>;
  onSelect: (id: string) => void;
};

function useSearchShortcut(toggle: () => void, enabled = true) {
  const toggleSearch = useEffectEvent(toggle);

  useEffect(() => {
    if (!enabled) return;

    function handleSearch(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.key.toLowerCase() !== "k") return;
      if (!event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      toggleSearch();
    }

    document.addEventListener("keydown", handleSearch);
    return () => document.removeEventListener("keydown", handleSearch);
  }, [enabled]);
}

export function ConversationSearch({
  data,
  dialogRef,
  onSelect,
}: SearchProps & { dialogRef: RefObject<HTMLDialogElement | null> }) {
  const {
    messages: { close, sidebar },
  } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useSearchShortcut(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    else dialog?.showModal();
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    setOpen(dialog.open);
    const observer = new MutationObserver(() => setOpen(dialog.open));
    observer.observe(dialog, { attributeFilter: ["open"] });
    return () => observer.disconnect();
  }, [dialogRef]);

  return (
    <dialog
      id={conversationSearchId}
      ref={dialogRef}
      aria-labelledby={titleId}
      closedby="any"
      className="fixed inset-x-0 top-[min(12dvh,6rem)] mx-auto h-fit max-h-[calc(100dvh-min(12dvh,6rem)-1rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl bg-popover text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 backdrop:bg-black/30"
      onClose={(event) => {
        if (!event.currentTarget.open) setQuery("");
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !("closedBy" in HTMLDialogElement.prototype)) {
          event.currentTarget.close();
        }
      }}
    >
      <div className="grid gap-2 p-3">
        <h2 id={titleId} className="px-2 pt-3 pr-10 pb-1 font-heading text-base leading-none font-medium">
          {sidebar.search}
        </h2>
        <form method="dialog" className="absolute top-2 right-2">
          <Button
            type="submit"
            variant="ghost"
            size="icon-sm"
            aria-label={close}
            className="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <XIcon aria-hidden />
          </Button>
        </form>
        <SearchCommand
          data={data}
          open={open}
          inputProps={{
            autoFocus: true,
            ref: (input) => {
              input?.setAttribute("autofocus", "");
            },
            value: query,
            onValueChange: setQuery,
          }}
          onSelect={(id) => {
            dialogRef.current?.close();
            onSelect(id);
          }}
        />
      </div>
    </dialog>
  );
}

export function DrawerConversationSearch({
  active,
  data,
  onSelect,
  trigger,
}: SearchProps & { active: boolean; trigger: ReactElement }) {
  const {
    messages: { close, sidebar },
  } = useI18n();
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useSearchShortcut(() => setOpen((current) => !current), active);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent
        closeLabel={close}
        initialFocus={input}
        className="top-[min(12dvh,6rem)] max-h-[calc(100dvh-min(12dvh,6rem)-1rem)] translate-y-0 gap-2 overflow-y-auto rounded-xl p-3 sm:max-w-lg"
      >
        <DialogTitle className="px-2 pt-3 pr-10 pb-1">{sidebar.search}</DialogTitle>
        {open && (
          <SearchCommand
            data={data}
            open
            inputProps={{ ref: input }}
            onSelect={(id) => {
              setOpen(false);
              onSelect(id);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SearchCommand({
  data,
  inputProps,
  onSelect,
  open,
}: SearchProps & { inputProps: ComponentProps<typeof CommandInput>; open: boolean }) {
  const {
    messages: { sidebar },
  } = useI18n();

  return (
    <Command vimBindings={false} className="gap-2 p-0">
      <CommandInput aria-label={sidebar.search} placeholder={sidebar.searchPlaceholder} {...inputProps} />
      <CommandList label={sidebar.recents} className="mx-1 max-h-[min(55dvh,24rem)] scrollbar-thin">
        {open && (
          <Suspense fallback={<Skeleton aria-busy="true" className="m-2 h-10 motion-reduce:animate-none" />}>
            <SearchResults data={data} onSelect={onSelect} />
          </Suspense>
        )}
      </CommandList>
    </Command>
  );
}

function SearchResults({ data, onSelect }: SearchProps) {
  const {
    messages: { conversations, sidebar },
  } = useI18n();
  const { games, projects } = use(data);
  const titles = new Map(projects.map(({ id, title }) => [id, title]));
  return (
    <>
      <CommandEmpty>{games.length ? sidebar.searchEmpty : sidebar.empty}</CommandEmpty>
      {games.map(({ id, title, projectId, archived }) => {
        const project = projectId ? titles.get(projectId) : undefined;
        return (
          <CommandItem
            key={id}
            value={id}
            keywords={[title, project ?? conversations.noProject, ...(archived ? [conversations.archived] : [])]}
            onSelect={() => onSelect(id)}
            className="min-h-8 items-start rounded-md px-2.5 [&>svg:last-child]:hidden"
          >
            <MessageSquareIcon aria-hidden className="mt-0.5 shrink-0" />
            <span className="min-w-0 flex-1 wrap-anywhere">
              <span className="line-clamp-2" title={title}>
                {title}
              </span>
              {(project || archived) && (
                <span className="flex gap-x-2 text-xs text-muted-foreground">
                  {project && (
                    <span className="truncate" title={project}>
                      {project}
                    </span>
                  )}
                  {archived && <span className="shrink-0">{conversations.archived}</span>}
                </span>
              )}
              {!project && <span className="sr-only">{conversations.noProject}</span>}
            </span>
          </CommandItem>
        );
      })}
    </>
  );
}
