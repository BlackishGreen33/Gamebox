"use client";

import { ArrowUpIcon, BoxIcon, LinkIcon, PaperclipIcon, SquareIcon, XIcon } from "lucide-react";
import { type ClipboardEvent, type Ref, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ActionTooltip } from "@/components/ui/tooltip";
import { useDefaultChatMode } from "@/hooks/use-chat-mode";
import { type GameMode, gameModes, MAX_GAME_ASSET_BYTES } from "@/libs/games/chat-options";
import { resolveConversationReference } from "@/libs/games/conversation-actions";
import {
  conversationHref,
  type ConversationReference,
  MAX_CONVERSATION_REFERENCES,
  parseConversationLink,
} from "@/libs/games/conversation-reference";
import { useI18n } from "@/libs/i18n/context";

export function ChatComposer({
  initialMode,
  value,
  onValueChange,
  onSubmit,
  onStop,
  streaming = false,
  disabled = false,
  sendDisabled = false,
  placeholder,
  pendingLabel,
  inputRef,
}: {
  initialMode?: GameMode;
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: (
    value: string,
    mode: GameMode,
    attachment: FormData | undefined,
    references: ConversationReference[],
  ) => Promise<boolean>;
  /** Cancels the turn in flight. Required for the button to offer a stop. */
  onStop?: () => void;
  /** A turn is in flight, so the submit button becomes a stop button. */
  streaming?: boolean;
  disabled?: boolean;
  sendDisabled?: boolean;
  placeholder?: string;
  pendingLabel?: string;
  inputRef?: Ref<HTMLTextAreaElement>;
}) {
  const { messages } = useI18n();
  const { composer, chat, conversations } = messages;
  const [defaultMode] = useDefaultChatMode();
  const [selectedMode, setSelectedMode] = useState(initialMode);
  const mode = selectedMode ?? defaultMode;
  const [asset, setAsset] = useState<File>();
  const [fileError, setFileError] = useState<"invalidAsset" | "assetTooLarge">();
  const [references, setReferences] = useState<{ reference: ConversationReference; title: string }[]>([]);
  const [referenceError, setReferenceError] = useState<"referenceUnavailable" | "referenceLimit">();
  const [checkingReference, setCheckingReference] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const locked = disabled || submitting;
  const prompt = value.trim();
  const canSubmit = prompt.length > 0 && !locked && !sendDisabled && !streaming && !fileError && !checkingReference;
  // Stop replaces send rather than sitting beside it, so the one button in the
  // corner always drives the turn: start it, then end it.
  const canStop = streaming && Boolean(onStop);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const attachment = asset ? new FormData() : undefined;
      if (asset) attachment?.set("asset", asset);
      if (
        await onSubmit(
          prompt,
          mode,
          attachment,
          references.map(({ reference }) => reference),
        )
      ) {
        setAsset(undefined);
        setReferences([]);
        setReferenceError(undefined);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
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
      setReferences((current) => [...current, { reference, title }]);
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

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="w-full">
      <InputGroup className="rounded-2xl bg-card shadow-xs has-disabled:bg-card has-disabled:opacity-100 motion-reduce:transition-none dark:bg-card dark:has-disabled:bg-card">
        {(references.length > 0 || checkingReference) && (
          <div className="flex w-full flex-wrap items-center gap-1.5 px-3 pt-2.5">
            {references.map(({ reference, title }) => {
              const path = conversationHref(reference);
              const removeLabel = conversations.removeReference.replace("{title}", () => title);
              return (
                <Badge key={path} variant="outline" className="h-auto max-w-full gap-1.5 pr-1">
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
                        setReferences((current) => current.filter((item) => conversationHref(item.reference) !== path));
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
          <div className="mt-2.5 ml-3 flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 self-start rounded-md border px-2 text-xs text-foreground">
            <BoxIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{asset.name}</span>
            <ActionTooltip label={composer.removeAsset}>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={locked}
                aria-label={composer.removeAsset}
                onClick={() => {
                  setAsset(undefined);
                  setFileError(undefined);
                }}
              >
                <XIcon />
              </Button>
            </ActionTooltip>
          </div>
        )}
        <InputGroupTextarea
          ref={inputRef}
          name="prompt"
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={(event) => void attachReference(event)}
          readOnly={locked}
          aria-label={messages.chat.input}
          placeholder={placeholder ?? messages.home.prompt}
          rows={1}
          className="field-sizing-content max-h-44 min-h-14 px-4 pt-3.5 text-sm"
        />
        <InputGroupAddon align="block-end">
          <input
            ref={fileInput}
            type="file"
            hidden
            accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
            aria-label={composer.attach}
            onChange={({ currentTarget }) => {
              const file = currentTarget.files?.[0];
              currentTarget.value = "";
              if (!file) return;
              setAsset(undefined);
              if (!/\.(glb|gltf)$/i.test(file.name)) {
                setFileError("invalidAsset");
              } else if (file.size > MAX_GAME_ASSET_BYTES) {
                setFileError("assetTooLarge");
              } else {
                setFileError(undefined);
                setAsset(file);
              }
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
              if (next !== null) setSelectedMode(next);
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
            <SelectContent side="top" align="start" alignItemWithTrigger={false} className="motion-reduce:animate-none">
              <SelectGroup>
                {gameModes.map((item) => (
                  <SelectItem key={item} value={item} className="pointer-coarse:min-h-11">
                    {composer.modes[item]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <ActionTooltip label={canStop ? chat.stop : chat.send}>
            <Button
              type={canStop ? "button" : "submit"}
              size="icon-lg"
              onClick={canStop ? onStop : undefined}
              disabled={!canStop && !canSubmit}
              aria-label={canStop ? chat.stop : chat.send}
              className="ml-auto rounded-full pointer-coarse:size-11"
            >
              {canStop ? <SquareIcon className="fill-current" /> : <ArrowUpIcon />}
            </Button>
          </ActionTooltip>
        </InputGroupAddon>
      </InputGroup>
      {submitting && (asset || pendingLabel) && (
        <p role="status" className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden />
          {asset ? composer.uploading : pendingLabel}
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
