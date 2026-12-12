"use client";

import { CopyIcon, ExternalLinkIcon, RotateCcwIcon, Share2Icon } from "lucide-react";
import { useState } from "react";

import { copyConversationLink } from "@/components/conversation-dialogs";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import type { GameVersionAction, GameVersions } from "@/libs/games/version-contract";
import { useI18n } from "@/libs/i18n/context";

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
  const { revision, canRestore, canPublish, shareId } = versions;
  const showShare = canPublish || Boolean(shareId);
  const shareBusy = pending === "publish" || pending === "revoke";
  const path = shareId ? `/play/${gameId}/${shareId}` : undefined;

  if (!canRestore && !showShare && !shareOpen) return null;

  async function updateShare() {
    setShareError(undefined);
    const error = await onAction(shareId ? { action: "revoke", shareId } : { action: "publish", revision });
    setShareError(error);
    if (shareId && !error) setShareOpen(false);
  }

  return (
    <div className="flex shrink-0 flex-wrap justify-end gap-1 border-b border-border/70 bg-background px-2 py-1">
      {canRestore && (
        <Button
          size="sm"
          variant="ghost"
          className="pointer-coarse:min-h-11"
          disabled={disabled || Boolean(pending)}
          onClick={async () => {
            const error = await onAction({ action: "restore", revision });
            if (error) toast.add({ title: error, type: "error" });
          }}
        >
          {pending === "restore" ? <Spinner aria-hidden /> : <RotateCcwIcon aria-hidden />}
          {preview.versionRestore}
        </Button>
      )}
      <Dialog
        open={shareOpen}
        onOpenChange={(open) => {
          if (shareBusy) return;
          setShareError(undefined);
          setShareOpen(open);
        }}
      >
        {showShare && (
          <DialogTrigger
            render={
              <Button
                size="sm"
                variant="ghost"
                className="pointer-coarse:min-h-11"
                disabled={disabled || Boolean(pending)}
              />
            }
          >
            <Share2Icon aria-hidden />
            {preview.gameShare}
          </DialogTrigger>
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
    </div>
  );
}
