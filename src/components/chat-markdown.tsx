"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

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

const components: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
  img: ({ alt }) => alt,
  pre: ({ node, children }) => {
    const code = node?.children[0];
    const text = code?.type === "element" ? code.children[0] : undefined;
    return (
      <div className="overflow-hidden rounded-lg border bg-card">
        {text?.type === "text" && (
          <div className="flex items-center justify-end gap-1 border-b px-2 py-0.5">
            <CopyChatText text={text.value} code />
          </div>
        )}
        <pre className="overflow-x-auto p-3 text-left text-xs">{children}</pre>
      </div>
    );
  },
  table: ({ children }) => (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
};

export function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="chat-markdown w-full min-w-0 space-y-3">
      <Markdown components={components} remarkPlugins={[remarkGfm]} skipHtml>
        {text}
      </Markdown>
    </div>
  );
}
