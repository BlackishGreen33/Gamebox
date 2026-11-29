"use client";

import { ArchiveIcon, EllipsisIcon, PencilLineIcon, PinIcon, PinOffIcon, XIcon } from "lucide-react";
import { useRef, useState, useTransition } from "react";

import { NameDialog } from "@/components/name-dialog";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuAction } from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ActionTooltip } from "@/components/ui/tooltip";
import { organizeProject } from "@/libs/games/organization-actions";
import type { SidebarProject } from "@/libs/games/queries";
import type { ProjectSidebarChange } from "@/libs/games/sidebar-change";
import { useI18n } from "@/libs/i18n/context";

export function ProjectMenu({
  project,
  hasChats,
  onOrganize,
}: {
  project: SidebarProject;
  hasChats: boolean;
  onOrganize: (change: ProjectSidebarChange) => Promise<void>;
}) {
  const {
    messages: { cancel, gameMenu, conversations },
  } = useI18n();
  const [dialog, setDialog] = useState<"rename" | "remove" | null>(null);
  const [pending, startRemove] = useTransition();
  const cancelRemove = useRef<HTMLButtonElement>(null);
  const { id, title, pinned } = project;
  const optionsLabel = conversations.projectOptions.replace("{title}", () => title);
  const close = () => setDialog(null);

  function organize(change: ProjectSidebarChange) {
    void onOrganize(change).catch(() => toast.add({ title: conversations.changeFailed, type: "error" }));
  }

  function remove() {
    startRemove(async () => {
      try {
        await organizeProject({ kind: "remove", id });
        close();
      } catch {
        toast.add({ title: conversations.changeFailed, type: "error" });
      }
    });
  }

  return (
    <>
      <DropdownMenu>
        <ActionTooltip label={optionsLabel}>
          <DropdownMenuTrigger render={<SidebarMenuAction showOnHover />} aria-label={optionsLabel}>
            <EllipsisIcon />
          </DropdownMenuTrigger>
        </ActionTooltip>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setDialog("rename")}>
              <PencilLineIcon />
              {gameMenu.rename}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => organize({ kind: "pin", id, value: !pinned })}>
              {pinned ? <PinOffIcon /> : <PinIcon />}
              {pinned ? conversations.unpinProject : conversations.pinProject}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => organize({ kind: "archive", id })} disabled={!hasChats}>
              <ArchiveIcon />
              {conversations.archiveProjectChats}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setDialog("remove")}>
            <XIcon />
            {conversations.removeProject}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === "rename" && (
        <NameDialog
          title={conversations.renameProject}
          label={gameMenu.save}
          error={gameMenu.renameError}
          initialValue={title}
          onSave={(name) => organizeProject({ kind: "rename", id, title: name })}
          onClose={close}
        />
      )}
      <AlertDialog
        open={dialog === "remove"}
        onOpenChange={(open) => {
          if (!open && !pending) close();
        }}
      >
        <AlertDialogContent initialFocus={cancelRemove}>
          <AlertDialogHeader>
            <AlertDialogTitle>{conversations.removeProjectTitle.replace("{title}", () => title)}</AlertDialogTitle>
            <AlertDialogDescription>{conversations.removeProjectDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel ref={cancelRemove} disabled={pending}>
              {cancel}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove} disabled={pending} focusableWhenDisabled>
              {pending && <Spinner aria-hidden />}
              {conversations.removeProject}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
