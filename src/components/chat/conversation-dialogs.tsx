"use client";

import { CopyIcon, ExternalLinkIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ActionTooltip } from "@/components/ui/tooltip";
import { NameDialog } from "@/components/workspace/name-dialog";
import { useI18n } from "@/i18n/context";
import {
  forkGame,
  getConversationShare,
  revokeConversationShare,
  shareConversation,
} from "@/libs/games/conversation-actions";
import { conversationHref, type ConversationReference } from "@/libs/games/conversation-reference";
import { truncateTitle } from "@/libs/games/title";

export async function copyConversationLink(path: string, copied: string, failed: string) {
  try {
    await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
    toast.add({ title: copied, type: "success" });
  } catch {
    toast.add({ title: failed, type: "error" });
  }
}

export function ForkDialog({
  reference,
  title,
  onClose,
}: {
  reference: ConversationReference;
  title: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const {
    messages: { conversations },
  } = useI18n();
  return (
    <NameDialog
      title={conversations.fork}
      description={reference.messageId ? conversations.forkFromMessage : conversations.forkDescription}
      label={conversations.createFork}
      error={conversations.forkFailed}
      initialValue={truncateTitle(conversations.forkName.replace("{title}", () => title))}
      onSave={async (name) => {
        const id = await forkGame(reference, name);
        router.push(conversationHref({ gameId: id }));
      }}
      onClose={onClose}
    />
  );
}

export function ShareDialog({ gameId, onClose }: { gameId: string; onClose: () => void }) {
  const {
    messages: { close, chat, conversations },
  } = useI18n();
  const [shareId, setShareId] = useState<string | null | undefined>();
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    void getConversationShare(gameId).then(
      (id) => {
        if (active) setShareId(id);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [gameId]);

  function updateShare() {
    setFailed(false);
    startTransition(async () => {
      try {
        if (shareId) {
          await revokeConversationShare(gameId);
          setShareId(null);
        } else {
          setShareId(await shareConversation(gameId));
        }
      } catch {
        setFailed(true);
      }
    });
  }

  const path = shareId && `/share/${shareId}`;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent closeLabel={close} showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{conversations.share}</DialogTitle>
          <DialogDescription>{conversations.shareDescription}</DialogDescription>
        </DialogHeader>
        {path && (
          <div className="flex gap-2">
            <Input aria-label={conversations.shareLink} readOnly value={new URL(path, window.location.origin).href} />
            <ActionTooltip label={conversations.copyLink}>
              <Button
                variant="outline"
                size="icon"
                aria-label={conversations.copyLink}
                onClick={() => void copyConversationLink(path, chat.copied, chat.copyFailed)}
              >
                <CopyIcon />
              </Button>
            </ActionTooltip>
            <ActionTooltip label={conversations.openShare}>
              <a
                href={path}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ variant: "outline", size: "icon" })}
                aria-label={conversations.openShare}
              >
                <ExternalLinkIcon aria-hidden />
              </a>
            </ActionTooltip>
          </div>
        )}
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            {conversations.shareFailed}
          </p>
        )}
        <DialogFooter>
          {shareId === undefined ? (
            !failed && <Spinner aria-label={conversations.loadingShare} />
          ) : (
            <Button variant={shareId ? "outline" : "default"} disabled={pending} onClick={updateShare}>
              {pending && <Spinner aria-hidden />}
              {shareId ? conversations.revokeShare : conversations.createShare}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
