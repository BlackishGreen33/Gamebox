"use client";

import { CopyIcon, ExternalLinkIcon, RotateCcwIcon, Share2Icon } from "lucide-react";
import { useRef, useState } from "react";

import { copyConversationLink } from "@/components/chat/conversation-dialogs";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ActionTooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/i18n/context";
import type { GameVersionAction, GameVersions } from "@/libs/games/version-contract";

export function PreviewVersionControls({
  gameId,
  versions,
  pending,
  disabled,
  onAction,
}: {
  gameId: string;
  versions: GameVersions;
  pending: GameVersionAction["action"] | undefined;
  disabled: boolean;
  onAction: (action: GameVersionAction) => Promise<string | undefined>;
}) {
  const { messages } = useI18n();
  const { preview, conversations, chat } = messages;
  const [shareOpen, setShareOpen] = useState(false);
  const [shareError, setShareError] = useState<string>();
  const [restoreRevision, setRestoreRevision] = useState<string>();
  const [restoreError, setRestoreError] = useState<string>();
  const [restoreBusy, setRestoreBusy] = useState(false);
  const restoring = useRef(false);
  const cancelRestore = useRef<HTMLButtonElement>(null);
  const { revision, canRestore, canPublish, shareId } = versions;
  const showShare = canPublish || Boolean(shareId);
  const shareBusy = pending === "publish" || pending === "revoke";
  const path = shareId ? `/play/${gameId}/${shareId}` : undefined;

  if (!canRestore && !showShare && !shareOpen && !restoreRevision) return null;

  async function restoreVersion() {
    if (!restoreRevision || disabled || pending || restoring.current) return;
    restoring.current = true;
    setRestoreBusy(true);
    setRestoreError(undefined);
    try {
      const error = await onAction({ action: "restore", revision: restoreRevision });
      if (error) setRestoreError(error);
      else setRestoreRevision(undefined);
    } finally {
      restoring.current = false;
      setRestoreBusy(false);
    }
  }

  async function updateShare() {
    setShareError(undefined);
    const error = await onAction(shareId ? { action: "revoke", shareId } : { action: "publish", revision });
    setShareError(error);
    if (shareId && !error) setShareOpen(false);
  }

  return (
    <>
      <Dialog
        open={restoreRevision !== undefined}
        onOpenChange={(open) => {
          if (restoring.current) return;
          setRestoreError(undefined);
          setRestoreRevision(open ? revision : undefined);
        }}
      >
        {(canRestore || restoreRevision) && (
          <ActionTooltip label={preview.versionRestore}>
            <DialogTrigger
              render={<Button size="icon-sm" variant="ghost" className="pointer-coarse:size-11" />}
              disabled={disabled || Boolean(pending)}
              aria-label={preview.versionRestore}
            >
              <RotateCcwIcon aria-hidden />
            </DialogTrigger>
          </ActionTooltip>
        )}
        <DialogContent
          initialFocus={cancelRestore}
          closeLabel={messages.close}
          showCloseButton={!restoreBusy}
          className="[&>[data-slot=dialog-close]]:pointer-coarse:size-11"
        >
          <DialogHeader className="pr-7">
            <DialogTitle>{preview.versionRestore}</DialogTitle>
            <DialogDescription>{preview.versionRestoreDescription}</DialogDescription>
          </DialogHeader>
          {restoreError && (
            <p role="alert" className="text-sm text-destructive">
              {restoreError}
            </p>
          )}
          <DialogFooter>
            <DialogClose
              render={
                <Button
                  ref={cancelRestore}
                  variant="outline"
                  disabled={restoreBusy}
                  className="pointer-coarse:min-h-11"
                />
              }
            >
              {messages.cancel}
            </DialogClose>
            <Button
              variant="destructive"
              className="pointer-coarse:min-h-11"
              disabled={disabled || Boolean(pending) || restoreBusy}
              onClick={() => void restoreVersion()}
            >
              {restoreBusy && <Spinner aria-hidden />}
              {preview.versionRestoreConfirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={shareOpen}
        onOpenChange={(open) => {
          if (shareBusy) return;
          setShareError(undefined);
          setShareOpen(open);
        }}
      >
        {showShare && (
          <ActionTooltip label={preview.gameShare}>
            <DialogTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="@min-[26rem]:w-auto @min-[26rem]:gap-1.5 @min-[26rem]:px-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                />
              }
              disabled={disabled || Boolean(pending)}
              aria-label={preview.gameShare}
            >
              <Share2Icon aria-hidden />
              <span className="hidden @min-[26rem]:inline">{preview.gameShare}</span>
            </DialogTrigger>
          </ActionTooltip>
        )}
        <DialogContent closeLabel={messages.close} showCloseButton={!shareBusy}>
          <DialogHeader>
            <DialogTitle>{preview.gameShare}</DialogTitle>
            <DialogDescription>{preview.gameShareDescription}</DialogDescription>
          </DialogHeader>
          {path && (
            <div className="flex gap-2">
              <Input
                aria-label={conversations.shareLink}
                className="min-w-0"
                readOnly
                value={new URL(path, window.location.origin).href}
              />
              <Button
                size="icon"
                variant="outline"
                aria-label={conversations.copyLink}
                onClick={() => void copyConversationLink(path, chat.copied, chat.copyFailed)}
              >
                <CopyIcon aria-hidden />
              </Button>
              <a
                className={buttonVariants({ size: "icon", variant: "outline" })}
                href={path}
                target="_blank"
                rel="noreferrer"
                aria-label={preview.gameShareOpen}
              >
                <ExternalLinkIcon aria-hidden />
              </a>
            </div>
          )}
          {shareError && (
            <p role="alert" className="text-sm text-destructive">
              {shareError}
            </p>
          )}
          <DialogFooter>
            <Button
              variant={shareId ? "destructive" : "default"}
              disabled={disabled || Boolean(pending) || !showShare}
              onClick={() => void updateShare()}
            >
              {shareBusy && <Spinner aria-hidden />}
              {shareId ? conversations.revokeShare : preview.gamePublish}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
