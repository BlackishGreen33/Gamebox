"use client";

import { useId, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { TITLE_MAX_LENGTH } from "@/libs/games/title";
import { useI18n } from "@/libs/i18n/context";

export function NameDialog({
  title,
  description,
  label,
  error,
  initialValue = "",
  onSave,
  onClose,
}: {
  title: string;
  description?: string;
  label: string;
  error: string;
  initialValue?: string;
  onSave: (value: string) => Promise<void>;
  onClose: () => void;
}) {
  const { messages } = useI18n();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(initialValue);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent initialFocus={inputRef} closeLabel={messages.close} showCloseButton={!pending}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || pending) return;
            setFailed(false);
            startTransition(async () => {
              try {
                await onSave(name.trim());
                onClose();
              } catch {
                setFailed(true);
              }
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={inputId}>{messages.gameMenu.name}</FieldLabel>
              <Input
                id={inputId}
                ref={inputRef}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={TITLE_MAX_LENGTH}
                disabled={pending}
              />
            </Field>
          </FieldGroup>
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />} disabled={pending}>
              {messages.cancel}
            </DialogClose>
            <Button type="submit" disabled={!name.trim() || pending} focusableWhenDisabled>
              {pending && <Spinner aria-hidden />}
              {label}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
