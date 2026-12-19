"use client";

import { useAtom } from "jotai";
import {
  ArrowUpIcon,
  BoxIcon,
  DownloadIcon,
  LinkIcon,
  ListPlusIcon,
  PaperclipIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import {
  type ClipboardEvent,
  type DragEvent,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import { appendDraftPrompt, emptyChatDraft, useChatDraft } from "@/client/hooks/use-chat-draft";
import { useDefaultChatMode } from "@/client/hooks/use-chat-mode";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ActionTooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/i18n/context";
import { type GameMode, gameModes, MAX_GAME_ASSET_BYTES } from "@/libs/games/chat-options";
import { resolveConversationReference } from "@/libs/games/conversation-actions";
import {
  conversationHref,
  type ConversationReference,
  MAX_CONVERSATION_REFERENCES,
  parseConversationLink,
} from "@/libs/games/conversation-reference";
import { cn } from "@/utils/cn";

const feedbackMotion = "motion-safe:animate-in motion-safe:duration-150 motion-safe:fade-in-60";

export type AppendPlaytestFeedback = (text: string) => boolean;

export function ChatComposer({
  draftId,
  initialMode,
  onFocus,
  onSubmit,
  onStop,
  onExport,
  streaming = false,
  followUp,
  disabled = false,
  sendDisabled = false,
  placeholder,
  pendingLabel,
  inputRef,
  feedbackRef,
  feedbackDisabled,
  onFeedbackAvailable,
}: {
  draftId: string;
  initialMode?: GameMode;
  onFocus?: () => void;
  onSubmit: (
    value: string,
    mode: GameMode,
    attachment: FormData | undefined,
    references: ConversationReference[],
    onDelivered: () => void,
  ) => Promise<void>;
  /** Cancels the turn in flight. Required for the button to offer a stop. */
  onStop?: () => void;
  onExport?: () => void;
  streaming?: boolean;
  followUp?: "working" | "ready";
  disabled?: boolean;
  sendDisabled?: boolean;
  placeholder?: string;
  pendingLabel?: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  feedbackRef?: Ref<AppendPlaytestFeedback>;
  feedbackDisabled?: boolean;
  onFeedbackAvailable?: (available: boolean) => void;
}) {
  const { messages } = useI18n();
  const { composer, chat, conversations } = messages;
  const [defaultMode] = useDefaultChatMode();
  const [draft, setDraft] = useAtom(useChatDraft(draftId));
  const { asset, references } = draft;
  const mode = draft.mode ?? initialMode ?? defaultMode;
  const [fileError, setFileError] = useState<"invalidAsset" | "assetTooLarge" | "oneAsset">();
  const [referenceError, setReferenceError] = useState<"referenceUnavailable" | "referenceLimit">();
  const [checkingReference, setCheckingReference] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [scheduled, setScheduled] = useState<{ draft: typeof draft; mode: GameMode }>();
  const submittingRef = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  if (scheduled && (!followUp || scheduled.draft !== draft)) setScheduled(undefined);

  const queued = Boolean(followUp && scheduled?.draft === draft);
  const locked = disabled || submitting || queued;
  const prompt = draft.prompt.trim();
  const validDraft = prompt.length > 0 && !disabled && !submitting && !fileError && !checkingReference;
  const canSubmit = validDraft && !sendDisabled && !streaming;
  const canQueue = validDraft && followUp === "working" && !queued;
  const canStop = streaming && Boolean(onStop);
  const submitLabel = followUp === "working" ? chat.queueFollowUp : chat.send;

  const canAppendFeedback = !locked && !checkingReference && !feedbackDisabled;
  useEffect(() => onFeedbackAvailable?.(canAppendFeedback), [canAppendFeedback, onFeedbackAvailable]);
  useImperativeHandle(
    feedbackRef,
    () => (text) => {
      if (!canAppendFeedback || submittingRef.current) return false;
      const heading = text.split("\n", 1)[0];
      setDraft((current) => {
        if (current.prompt.split("\n").includes(heading)) return current;
        return { ...current, prompt: appendDraftPrompt(current.prompt, text) };
      });
      return true;
    },
    [canAppendFeedback, setDraft],
  );

  async function submitDraft(submittedMode: GameMode) {
    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    setScheduled(undefined);
    setSubmitting(true);
    try {
      const attachment = asset ? new FormData() : undefined;
      if (asset) attachment?.set("asset", asset);
      setReferenceError(undefined);
      await onSubmit(
        prompt,
        submittedMode,
        attachment,
        references.map(({ reference }) => reference),
        () => setDraft((current) => (current === draft ? { ...emptyChatDraft, mode: draft.mode } : current)),
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const submitFollowUp = useEffectEvent(() => {
    if (scheduled?.draft === draft) void submitDraft(scheduled.mode);
  });

  useEffect(() => {
    if (queued && followUp === "ready" && canSubmit) submitFollowUp();
  }, [canSubmit, followUp, queued]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (queued) return;
    if (canQueue) setScheduled({ draft, mode });
    else void submitDraft(mode);
  }

  async function attachReference(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (locked) return;
    const reference = parseConversationLink(event.clipboardData.getData("text/plain"), window.location.origin);
    if (!reference) return;
    event.preventDefault();
    if (checkingReference) return;
    setReferenceError(undefined);
    const path = conversationHref(reference);
    if (references.some((entry) => conversationHref(entry.reference) === path)) return;
    if (references.length >= MAX_CONVERSATION_REFERENCES) {
      setReferenceError("referenceLimit");
      return;
    }

    setCheckingReference(true);
    try {
      const title = await resolveConversationReference(reference);
      setDraft((current) => ({ ...current, references: [...current.references, { reference, title }] }));
    } catch {
      setReferenceError("referenceUnavailable");
    } finally {
      setCheckingReference(false);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends, Shift+Enter keeps the newline.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  function attachAsset(files: FileList | null) {
    if (locked || !files?.length) return;
    const file = files[0];
    if (files.length > 1) setFileError("oneAsset");
    else if (!/\.(glb|gltf)$/i.test(file.name)) setFileError("invalidAsset");
    else if (file.size > MAX_GAME_ASSET_BYTES) setFileError("assetTooLarge");
    else {
      setFileError(undefined);
      setDraft((current) => ({ ...current, asset: file }));
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = locked ? "none" : "copy";
    if (!locked) setDragging(true);
  }

  return (
    <form onSubmit={handleSubmit} className="w-full">
      <InputGroup
        className="relative rounded-xl border-border bg-card has-disabled:bg-card has-disabled:opacity-100 motion-reduce:transition-none dark:bg-card dark:has-disabled:bg-card"
        onDragOver={handleDragOver}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
            setDragging(false);
          }
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(false);
          attachAsset(event.dataTransfer.files);
        }}
      >
        {dragging && !locked && (
          <div
            className={cn(
              "pointer-events-none absolute inset-0 z-30 grid place-items-center rounded-xl border border-dashed border-primary bg-card/95 p-3 text-center text-sm font-medium text-primary",
              feedbackMotion,
            )}
          >
            {composer.dropAsset}
          </div>
        )}
        {(references.length > 0 || checkingReference) && (
          <div className="flex w-full flex-wrap items-center gap-1.5 px-3 pt-2.5">
            {references.map(({ reference, title }) => {
              const path = conversationHref(reference);
              const removeLabel = conversations.removeReference.replace("{title}", () => title);
              return (
                <Badge key={path} variant="outline" className={cn("h-auto max-w-full gap-1.5 pr-1", feedbackMotion)}>
                  <LinkIcon aria-hidden />
                  <span className="min-w-0 truncate" title={title}>
                    {title}
                  </span>
                  <ActionTooltip label={removeLabel}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={locked}
                      aria-label={removeLabel}
                      onClick={() => {
                        setDraft((current) => ({
                          ...current,
                          references: current.references.filter((item) => conversationHref(item.reference) !== path),
                        }));
                        setReferenceError(undefined);
                      }}
                    >
                      <XIcon />
                    </Button>
                  </ActionTooltip>
                </Badge>
              );
            })}
            {checkingReference && <Spinner role="status" aria-label={conversations.checkingReference} />}
          </div>
        )}
        {asset && (
          <Attachment
            size="xs"
            state={submitting ? "uploading" : "idle"}
            className={cn(
              "mt-2.5 ml-3 max-w-[calc(100%-1.5rem)] min-w-0 flex-nowrap self-start border-solid pr-1",
              feedbackMotion,
            )}
          >
            <AttachmentMedia>
              <BoxIcon aria-hidden />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle title={asset.name}>{asset.name}</AttachmentTitle>
            </AttachmentContent>
            <AttachmentActions>
              <ActionTooltip label={composer.removeAsset}>
                <AttachmentAction
                  type="button"
                  disabled={locked}
                  aria-label={composer.removeAsset}
                  className="pointer-coarse:size-11"
                  onClick={() => {
                    setDraft((current) => ({ ...current, asset: undefined }));
                    setFileError(undefined);
                  }}
                >
                  <XIcon />
                </AttachmentAction>
              </ActionTooltip>
            </AttachmentActions>
          </Attachment>
        )}
        <InputGroupTextarea
          ref={inputRef}
          name="prompt"
          value={draft.prompt}
          onFocus={onFocus}
          onChange={(event) => {
            const value = event.target.value;
            setDraft((current) => ({ ...current, prompt: value }));
          }}
          onKeyDown={handleKeyDown}
          onPaste={(event) => void attachReference(event)}
          readOnly={locked}
          aria-label={messages.chat.input}
          placeholder={placeholder ?? messages.home.prompt}
          rows={1}
          className="field-sizing-content max-h-44 min-h-10 px-3 pt-2.5 text-sm"
        />
        <InputGroupAddon align="block-end" className="flex-wrap gap-1 px-2 pt-0 pb-1.5">
          <input
            ref={fileInput}
            type="file"
            hidden
            accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
            aria-label={composer.attach}
            onChange={({ currentTarget }) => {
              attachAsset(currentTarget.files);
              currentTarget.value = "";
            }}
          />
          <ActionTooltip label={composer.attach}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={locked}
              aria-label={composer.attach}
              onClick={() => fileInput.current?.click()}
              className="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            >
              <PaperclipIcon />
            </Button>
          </ActionTooltip>
          <Select<GameMode>
            value={mode}
            items={composer.modes}
            disabled={locked}
            onValueChange={(next) => {
              if (next !== null) setDraft((current) => ({ ...current, mode: next }));
            }}
          >
            <ActionTooltip label={composer.mode}>
              <SelectTrigger
                aria-label={composer.mode}
                size="sm"
                className="border-transparent text-xs hover:bg-muted data-popup-open:bg-muted dark:bg-transparent dark:hover:bg-muted pointer-coarse:min-h-11"
              >
                <SelectValue />
              </SelectTrigger>
            </ActionTooltip>
            <SelectContent side="top" align="start" alignItemWithTrigger={false}>
              <SelectGroup>
                {gameModes.map((item) => (
                  <SelectItem key={item} value={item} className="pointer-coarse:min-h-11">
                    {composer.modes[item]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <div className="ml-auto flex items-center gap-1">
            {onExport && (
              <ActionTooltip label={chat.export}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={chat.export}
                  onClick={onExport}
                  className="pointer-coarse:size-11"
                >
                  <DownloadIcon aria-hidden />
                </Button>
              </ActionTooltip>
            )}
            {canStop && (
              <ActionTooltip label={chat.stop}>
                <Button
                  type="button"
                  variant={followUp === "working" ? "outline" : "default"}
                  size="icon-lg"
                  onClick={() => {
                    setScheduled(undefined);
                    onStop?.();
                  }}
                  aria-label={chat.stop}
                  className="size-8 rounded-full pointer-coarse:size-11"
                >
                  <SquareIcon className="fill-current" />
                </Button>
              </ActionTooltip>
            )}
            {(!canStop || followUp === "working") && (
              <ActionTooltip label={submitLabel}>
                <Button
                  type="submit"
                  size={followUp === "working" ? "sm" : "icon-lg"}
                  disabled={queued || (!canSubmit && !canQueue)}
                  aria-label={submitLabel}
                  className="h-8 min-w-8 rounded-full disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 pointer-coarse:min-h-11 pointer-coarse:min-w-11 motion-safe:[&>svg]:animate-in motion-safe:[&>svg]:duration-150 motion-safe:[&>svg]:fade-in-60 motion-safe:[&>svg]:zoom-in-90"
                >
                  {followUp === "working" ? (
                    <>
                      <ListPlusIcon aria-hidden />
                      {submitLabel}
                    </>
                  ) : (
                    <ArrowUpIcon aria-hidden />
                  )}
                </Button>
              </ActionTooltip>
            )}
          </div>
        </InputGroupAddon>
      </InputGroup>
      {queued && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1 text-sm">
          <p role="status" className="text-muted-foreground">
            {chat.followUpQueued}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="pointer-coarse:min-h-11"
            onClick={(event) => {
              setScheduled(undefined);
              event.currentTarget.form?.querySelector("textarea")?.focus();
            }}
          >
            {chat.editFollowUp}
          </Button>
        </div>
      )}
      {submitting && (asset || pendingLabel || references.length > 0) && (
        <p role="status" className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden />
          {asset ? composer.uploading : (pendingLabel ?? conversations.checkingReference)}
        </p>
      )}
      {fileError && (
        <p role="alert" className="mt-2 flex items-center justify-between gap-2 text-sm text-destructive">
          {composer[fileError]}
          <ActionTooltip label={messages.close}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={messages.close}
              onClick={() => setFileError(undefined)}
            >
              <XIcon />
            </Button>
          </ActionTooltip>
        </p>
      )}
      {referenceError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {conversations[referenceError]}
        </p>
      )}
    </form>
  );
}
