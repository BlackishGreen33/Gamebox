"use client";

import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useI18n } from "@/libs/i18n/context";
import { isLocale, localeNames } from "@/libs/i18n/locales";

export function LanguageSelector({ className }: { className?: string }) {
  const { locale, messages, setLocale } = useI18n();

  return (
    <NativeSelect
      aria-label={messages.language}
      className={className}
      value={locale}
      onChange={(event) => {
        const nextLocale = event.currentTarget.value;
        if (isLocale(nextLocale)) setLocale(nextLocale);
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
