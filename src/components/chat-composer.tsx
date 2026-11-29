"use client";

import { ArrowUpIcon, BoxIcon, PaperclipIcon, SquareIcon, XIcon } from "lucide-react";
import { type Ref, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { useDefaultChatMode } from "@/hooks/use-chat-mode";
import { type GameMode, gameModes, MAX_GAME_ASSET_BYTES } from "@/libs/games/chat-options";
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
  onSubmit: (value: string, mode: GameMode, attachment?: FormData) => Promise<boolean>;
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
  const { composer, chat } = messages;
  const [defaultMode] = useDefaultChatMode();
  const [selectedMode, setSelectedMode] = useState(initialMode);
  const mode = selectedMode ?? defaultMode;
  const [asset, setAsset] = useState<File>();
  const [fileError, setFileError] = useState<"invalidAsset" | "assetTooLarge">();
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const locked = disabled || submitting;
  const prompt = value.trim();
  const canSubmit = prompt.length > 0 && !locked && !sendDisabled && !streaming && !fileError;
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
      if (await onSubmit(prompt, mode, attachment)) setAsset(undefined);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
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
      <InputGroup className="rounded-2xl bg-card shadow-xs motion-reduce:transition-none dark:bg-card">
        {asset && (
          <div className="mt-2.5 ml-3 flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 self-start rounded-md border px-2 text-xs text-foreground">
            <BoxIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{asset.name}</span>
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
          </div>
        )}
        <InputGroupTextarea
          ref={inputRef}
          name="prompt"
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={handleKeyDown}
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
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={locked}
            aria-label={composer.attach}
            title={composer.attach}
            onClick={() => fileInput.current?.click()}
            className="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <PaperclipIcon />
          </Button>
          <NativeSelect
            aria-label={composer.mode}
            size="sm"
            value={mode}
            disabled={locked}
            className="[&_select]:border-transparent [&_select]:text-xs pointer-coarse:[&_select]:min-h-11"
            onChange={({ currentTarget }) => {
              setSelectedMode(gameModes.find((item) => item === currentTarget.value));
            }}
          >
            {gameModes.map((item) => (
              <NativeSelectOption key={item} value={item}>
                {composer.modes[item]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {canStop ? (
            <Button
              type="button"
              size="icon-lg"
              onClick={onStop}
              aria-label={chat.stop}
              className="ml-auto rounded-full"
            >
              <SquareIcon className="fill-current" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-lg"
              disabled={!canSubmit}
              aria-label={chat.send}
              className="ml-auto rounded-full"
            >
              <ArrowUpIcon />
            </Button>
          )}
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
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={messages.close}
            onClick={() => setFileError(undefined)}
          >
            <XIcon />
          </Button>
        </p>
      )}
    </form>
  );
}
