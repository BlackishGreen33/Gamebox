"use client";

import { useTransition } from "react";

import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { setLocale } from "@/libs/i18n/actions";
import { useI18n } from "@/libs/i18n/context";
import { localeNames } from "@/libs/i18n/locales";

export function LanguageSelector({ className }: { className?: string }) {
  const { locale, messages } = useI18n();
  const [pending, startTransition] = useTransition();

  return (
    <NativeSelect
      aria-label={messages.language}
      className={className}
      value={locale}
      disabled={pending}
      onChange={(event) => {
        const nextLocale = event.currentTarget.value;
        startTransition(() => setLocale(nextLocale));
      }}
    >
      {Object.entries(localeNames).map(([value, name]) => (
        <NativeSelectOption key={value} value={value} lang={value}>
          {name}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
