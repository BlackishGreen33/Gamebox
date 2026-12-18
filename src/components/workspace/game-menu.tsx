"use client";

import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CheckIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  FolderInputIcon,
  GitForkIcon,
  LinkIcon,
  PencilLineIcon,
  PinIcon,
  PinOffIcon,
  ShareIcon,
  Trash2Icon,
} from "lucide-react";
import { unstable_rethrow, usePathname } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { copyConversationLink, ForkDialog, ShareDialog } from "@/components/chat/conversation-dialogs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ActionTooltip } from "@/components/ui/tooltip";
import { NameDialog } from "@/components/workspace/name-dialog";
import { useI18n } from "@/i18n/context";
import { deleteGame } from "@/libs/games/actions";
import { conversationHref } from "@/libs/games/conversation-reference";
import type { GameChange } from "@/libs/games/sidebar-change";
import { renameGame } from "@/libs/games/workspace-actions";
import type { SidebarGame, SidebarProject } from "@/types/sidebar";

export function GameMenu({
  game,
  projects,
  side = "bottom",
  trigger,
  onOrganize,
}: {
  game: SidebarGame;
  projects: SidebarProject[];
  side?: "bottom" | "right";
  trigger?: React.ReactElement;
  onOrganize: (id: string, change: GameChange) => Promise<void>;
}) {
  const { messages } = useI18n();
  const { chat, conversations, gameMenu } = messages;
  const pathname = usePathname();
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<"rename" | "delete" | "fork" | "share" | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [pending, startDelete] = useTransition();

  const { id, title, archived, pinned, unread, projectId } = game;
  const optionsLabel = gameMenu.options.replace("{title}", () => title);
  const href = conversationHref({ gameId: id });
  const close = () => setDialog(null);

  function organize(change: GameChange) {
    void onOrganize(id, change).catch(() => toast.add({ title: conversations.changeFailed, type: "error" }));
  }

  return (
    <>
      <DropdownMenu>
        <ActionTooltip label={optionsLabel}>
          <DropdownMenuTrigger aria-label={optionsLabel} render={trigger ?? <Button variant="ghost" size="icon-sm" />}>
            <EllipsisIcon />
          </DropdownMenuTrigger>
        </ActionTooltip>
        <DropdownMenuContent
          side={side}
          align={side === "right" ? "start" : "end"}
          sideOffset={side === "right" ? 16 : 4}
          className="w-56"
        >
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setDialog("rename")}>
              <PencilLineIcon />
              {gameMenu.rename}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => organize({ kind: "pin", value: !pinned })}>
              {pinned ? <PinOffIcon /> : <PinIcon />}
              {pinned ? conversations.unpin : conversations.pin}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => organize({ kind: "unread", value: !unread })}>
              {unread ? <EyeIcon /> : <EyeOffIcon />}
              {unread ? conversations.markRead : conversations.markUnread}
            </DropdownMenuItem>
            {projects.length > 0 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <FolderInputIcon />
                  {conversations.moveToProject}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-w-60">
                  <DropdownMenuGroup>
                    <DropdownMenuItem onClick={() => organize({ kind: "project", value: null })} disabled={!projectId}>
                      {conversations.noProject}
                    </DropdownMenuItem>
                    {projects.map((project) => (
                      <DropdownMenuItem
                        key={project.id}
                        onClick={() => organize({ kind: "project", value: project.id })}
                        disabled={project.id === projectId}
                      >
                        <span className="truncate">{project.title}</span>
                        {project.id === projectId && <CheckIcon className="ml-auto" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setDialog("fork")}>
              <GitForkIcon />
              {conversations.fork}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setDialog("share")}>
              <ShareIcon />
              {conversations.share}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void copyConversationLink(href, chat.copied, chat.copyFailed)}>
              <LinkIcon />
              {conversations.copyReference}
            </DropdownMenuItem>
            <DropdownMenuItem render={<a href={href} target="_blank" rel="noreferrer" />}>
              <ExternalLinkIcon />
              {conversations.openInTab}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => organize({ kind: "archive", value: !archived })}>
              {archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              {archived ? conversations.restore : conversations.archive}
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                setDeleteFailed(false);
                setDialog("delete");
              }}
            >
              <Trash2Icon />
              {gameMenu.delete}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      {dialog === "rename" && (
        <NameDialog
          title={gameMenu.renameTitle}
          description={gameMenu.renameDescription}
          label={gameMenu.save}
          error={gameMenu.renameError}
          initialValue={title}
          onSave={async (name) => {
            await renameGame(id, name);
          }}
          onClose={close}
        />
      )}
      {dialog === "fork" && <ForkDialog reference={{ gameId: id }} title={title} onClose={close} />}
      {dialog === "share" && <ShareDialog gameId={id} onClose={close} />}
      <AlertDialog
        open={dialog === "delete"}
        onOpenChange={(open) => {
          if (!open && !pending) close();
        }}
      >
        <AlertDialogContent initialFocus={cancelDelete}>
          <AlertDialogHeader>
            <AlertDialogTitle>{gameMenu.deleteTitle.replace("{title}", () => title)}</AlertDialogTitle>
            <AlertDialogDescription>{gameMenu.deleteDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          {deleteFailed && (
            <p role="alert" className="text-sm text-destructive">
              {gameMenu.deleteError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel ref={cancelDelete} disabled={pending}>
              {messages.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              focusableWhenDisabled
              onClick={() => {
                setDeleteFailed(false);
                startDelete(async () => {
                  try {
                    await deleteGame(id, pathname === href);
                    close();
                  } catch (error) {
                    unstable_rethrow(error);
                    setDeleteFailed(true);
                  }
                });
              }}
            >
              {pending && <Spinner aria-hidden />}
              {gameMenu.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
