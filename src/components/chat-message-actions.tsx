"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/libs/i18n/context";

export function MessageAction({
  label,
  tooltip = label,
  disabled,
  ...props
}: Omit<React.ComponentProps<typeof TooltipTrigger>, "render"> & { label: string; tooltip?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button type="button" variant="ghost" size="icon-sm" disabled={disabled} />}
        className="text-muted-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label={label}
        disabled={disabled}
        {...props}
      />
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

export function CopyChatText({ text, code = false }: { text: string; code?: boolean }) {
  const {
    messages: { chat },
  } = useI18n();
  const label = code ? chat.copyCode : chat.copy;
  const [status, setStatus] = useState<"copied" | "copyFailed">();

  useEffect(() => {
    if (!status) return;
    const timeout = window.setTimeout(() => setStatus(undefined), 2000);
    return () => window.clearTimeout(timeout);
  }, [status]);

  return (
    <>
      <MessageAction
        label={label}
        tooltip={status ? chat[status] : label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setStatus("copied");
          } catch {
            setStatus("copyFailed");
          }
        }}
      >
        {status === "copied" ? (
          <CheckIcon className="text-primary motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-60 motion-safe:zoom-in-75" />
        ) : (
          <CopyIcon />
        )}
      </MessageAction>
      <span role="status" className={status === "copyFailed" ? "text-xs text-destructive" : "sr-only"}>
        {status && chat[status]}
      </span>
    </>
  );
}
