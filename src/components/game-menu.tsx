"use client";

import { EllipsisIcon, PencilLineIcon, Trash2Icon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { deleteGame, renameGame } from "@/libs/games/actions";
import { TITLE_MAX_LENGTH } from "@/libs/games/title";
import { useI18n } from "@/libs/i18n/context";

/**
 * What can be done to a game: rename it, or throw it away.
 *
 * Both go through a dialog rather than straight to the action. Renaming needs
 * one because it has something to collect; deleting needs one because it takes
 * the thread and the sandbox with it and there is no undo — hence an
 * `AlertDialog` for that one and a plain `Dialog` for the other.
 *
 * The title is a prop rather than state: every caller renders it from the row
 * and re-renders after a rename, so what is on screen is the server's answer
 * and this only holds what is being typed into the box.
 *
 * `trigger` is what opens the menu. The default suits a toolbar; the sidebar
 * passes a `SidebarMenuAction` instead, so the same menu can sit on a row that
 * reveals it on hover.
 */
export function GameMenu({ gameId, title, trigger }: { gameId: string; title: string; trigger?: React.ReactElement }) {
  const { messages } = useI18n();
  const { gameMenu } = messages;
  const pathname = usePathname();
  const titleId = useId();
  const titleInput = useRef<HTMLInputElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const [name, setName] = useState(title);
  const [failed, setFailed] = useState(false);
  const [isPending, startTransition] = useTransition();

  // The box starts from what the game is called now, every time — a name
  // abandoned in a previous open should not come back on the next one.
  function openDialog(next: "rename" | "delete") {
    setName(title);
    setFailed(false);
    setDialog(next);
  }

  // A running action owns the dialog: dismissing it mid-flight would leave the
  // player with no sign of what happened, and in the delete's case with a page
  // that is about to navigate out from under them anyway.
  function handleOpenChange(open: boolean) {
    if (!open && !isPending) {
      setDialog(null);
    }
  }

  function handleRename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFailed(false);

    startTransition(async () => {
      try {
        await renameGame(gameId, name);
        setDialog(null);
      } catch {
        // Server Action errors reach the browser stripped of their message in
        // production, so there is nothing here worth showing verbatim — only
        // that the name was not saved, and that trying again is reasonable.
        setFailed(true);
      }
    });
  }

  function handleDelete() {
    setFailed(false);

    startTransition(async () => {
      try {
        // Whether the delete has to navigate is a question only the browser can
        // answer, and this is where the answer is: the menu is on the game's own
        // header and on every row of the sidebar, so the same click means "leave
        // this page" in one place and "the list is one shorter" in the other.
        //
        // Nothing closes the dialog on success. Either the page is being left,
        // or the row this menu belongs to is about to stop being rendered.
        await deleteGame(gameId, pathname === `/games/${gameId}`);
      } catch {
        setFailed(true);
      }
    });
  }

  const trimmed = name.trim();

  return (
    <>
      <DropdownMenu>
        {/* Named after the game rather than labelled "Game options", because
            the sidebar puts one of these on every row and a screen reader
            would otherwise read out a column of identical buttons. */}
        <DropdownMenuTrigger
          aria-label={gameMenu.options.replace("{title}", () => title)}
          render={trigger ?? <Button variant="ghost" size="icon-sm" />}
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        {/* Anchored to the trigger's right edge, which is the window's — a menu
            aligned the other way would hang off the screen. */}
        <DropdownMenuContent align="end" className="w-40 motion-safe:duration-150 motion-reduce:animate-none">
          <DropdownMenuItem onClick={() => openDialog("rename")} className="motion-safe:transition-colors">
            <PencilLineIcon />
            {gameMenu.rename}
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => openDialog("delete")}
            className="motion-safe:transition-colors"
          >
            <Trash2Icon />
            {gameMenu.delete}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Controlled and rendered outside the menu, which is how a dialog is
          opened from one: the menu closes on click, taking anything inside it
          with it. */}
      <Dialog open={dialog === "rename"} onOpenChange={handleOpenChange}>
        <DialogContent
          initialFocus={titleInput}
          closeLabel={messages.close}
          className="motion-safe:duration-150 motion-reduce:animate-none"
        >
          <form onSubmit={handleRename} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{gameMenu.renameTitle}</DialogTitle>
              <DialogDescription>{gameMenu.renameDescription}</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor={titleId}>{gameMenu.name}</FieldLabel>
              <Input
                id={titleId}
                ref={titleInput}
                name="title"
                value={name}
                onChange={(event) => setName(event.target.value)}
                // The same cap the server applies, so a long name is stopped
                // while it is being typed rather than silently shortened after.
                maxLength={TITLE_MAX_LENGTH}
                disabled={isPending}
              />
            </Field>
            {failed && <p className="text-sm text-destructive">{gameMenu.renameError}</p>}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>{messages.cancel}</DialogClose>
              {/* `type` because Base UI buttons default to `button`, and
                  `focusableWhenDisabled` so the press that disables this one
                  does not drop focus out of the dialog. */}
              <Button type="submit" disabled={!trimmed || isPending} focusableWhenDisabled>
                {isPending && <Spinner aria-hidden="true" />}
                {gameMenu.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={dialog === "delete"} onOpenChange={handleOpenChange}>
        <AlertDialogContent initialFocus={cancelDelete} className="motion-safe:duration-150 motion-reduce:animate-none">
          <AlertDialogHeader>
            <AlertDialogMedia>
              <Trash2Icon className="text-destructive" />
            </AlertDialogMedia>
            <AlertDialogTitle>{gameMenu.deleteTitle.replace("{title}", () => title)}</AlertDialogTitle>
            <AlertDialogDescription>{gameMenu.deleteDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          {failed && <p className="text-sm text-destructive">{gameMenu.deleteError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel ref={cancelDelete} disabled={isPending}>
              {messages.cancel}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDelete} disabled={isPending} focusableWhenDisabled>
              {isPending && <Spinner aria-hidden="true" />}
              {gameMenu.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
