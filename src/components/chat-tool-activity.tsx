"use client";

import { type DynamicToolUIPart, getToolName, isToolUIPart, type ToolUIPart, type UIMessage } from "ai";
import { CheckIcon, ChevronRightIcon, CircleAlertIcon, CircleHelpIcon, WorkflowIcon } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { Spinner } from "@/components/ui/spinner";
import { ASK_PLAYER, fileMutationOutcome, toolCallPath, toolResultStatus } from "@/libs/games/chat-delivery";
import { isReferenceContext } from "@/libs/games/conversation-reference";
import { useI18n } from "@/libs/i18n/context";
import { cn } from "@/utils/cn";

type ToolPart = ToolUIPart | DynamicToolUIPart;

export function chatMessageBlocks(parts: UIMessage["parts"]) {
  const blocks: (Extract<UIMessage["parts"][number], { type: "text" }> | ToolPart | [ToolPart, ...ToolPart[]])[] = [];
  for (const [index, part] of parts.entries()) {
    if (part.type === "text" && !isReferenceContext(part.text, index)) {
      blocks.push(part);
    } else if (isToolUIPart(part)) {
      const previous = blocks.at(-1);
      if (getToolName(part) === ASK_PLAYER) blocks.push(part);
      else if (Array.isArray(previous)) previous.push(part);
      else blocks.push([part]);
    }
  }
  return blocks;
}

function toolFailed(part: ToolPart) {
  const result = toolResultStatus(part);
  return (
    toolCallStatus(part.state) === "failed" ||
    result === "failed" ||
    result === "needs_changes" ||
    result === "unavailable" ||
    fileMutationOutcome(part)?.status === "not_modified"
  );
}

export function ToolActivity({ parts, active }: { parts: [ToolPart, ...ToolPart[]]; active: boolean }) {
  const {
    messages: { chat },
  } = useI18n();
  const running = active && parts.some((part) => toolCallStatus(part.state) === "active");
  const failed = parts.some(toolFailed);
  const interrupted = !active && parts.some((part) => toolCallStatus(part.state) === "active");
  return (
    <Collapsible data-slot="trace" className="w-full min-w-0">
      <CollapsibleTrigger className="group/trace flex w-fit max-w-full items-center gap-2 rounded-md px-1 py-1 text-left text-xs text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
        {running ? (
          <Spinner aria-hidden className="size-3.5 shrink-0 text-primary" />
        ) : (
          <WorkflowIcon aria-hidden className="size-3.5 shrink-0" />
        )}
        <span>{chat.activity}</span>
        <span className="tabular-nums">{chat.activityCount.replace("{count}", String(parts.length))}</span>
        {(failed || interrupted) && (
          <span className="text-destructive">{failed ? chat.toolFailed : chat.toolInterrupted}</span>
        )}
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 shrink-0 group-aria-expanded/trace:rotate-90 motion-safe:transition-transform"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="ml-2 flex flex-col gap-2 border-l py-1 pl-3">
          {parts.map((part) => (
            <ToolCallMarker key={part.toolCallId} part={part} active={active} />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** One line per tool call: what the agent is doing to the game, and how it went. */
export function ToolCallMarker({ part, active }: { part: ToolPart; active: boolean }) {
  const { messages } = useI18n();
  const { chat } = messages;
  const status = toolCallStatus(part.state);
  const toolName = getToolName(part);
  const verbs = Object.entries(chat.tools).find(([name]) => name === toolName)?.[1] ?? chat.working;
  const target = toolCallPath(part.input);
  const change = fileMutationOutcome(part);
  const failed = toolFailed(part);
  const running = status === "active" && active;
  const label =
    change?.status === "not_modified"
      ? chat.toolNotModified
      : change?.status === "unchanged"
        ? chat.toolUnchanged
        : change?.status === "unknown"
          ? chat.toolResultUnknown
          : status === "done" && !failed
            ? verbs.done
            : verbs.active;

  return (
    <div>
      <Marker className={cn("w-fit max-w-full text-xs", failed && "text-destructive")}>
        <MarkerIcon>
          {running ? (
            <Spinner aria-hidden="true" />
          ) : change?.status === "unknown" ? (
            <CircleHelpIcon />
          ) : status === "done" && !failed ? (
            <CheckIcon />
          ) : (
            <CircleAlertIcon />
          )}
        </MarkerIcon>
        <MarkerContent>
          {label}
          {target && <span className="ml-1 text-foreground">{target}</span>}
          {change?.status === "not_modified" && change.reason && ` (${chat.toolRefusal[change.reason]})`}
          {failed && change?.status !== "not_modified" && ` (${chat.toolFailed})`}
          {status === "active" && !running && ` (${chat.toolInterrupted})`}
        </MarkerContent>
      </Marker>
      {part.state === "output-error" && part.errorText && (
        <p className="mt-1 ml-6 text-xs wrap-break-word text-destructive">{part.errorText}</p>
      )}
    </div>
  );
}

/**
 * The three states worth showing, out of the seven a tool part moves through.
 *
 * Everything before an output exists — streaming input, a complete call still
 * waiting, an approval round-trip — reads the same way to someone watching:
 * the agent is working on it. A denied call is a call that produced nothing,
 * so it lands with the errors.
 */
function toolCallStatus(state: ToolUIPart["state"] | DynamicToolUIPart["state"]): "active" | "done" | "failed" {
  switch (state) {
    case "output-available":
      return "done";
    case "output-error":
    case "output-denied":
      return "failed";
    default:
      return "active";
  }
}
