"use client";

import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useI18n } from "@/libs/i18n/context";
import { isLocale, localeNames } from "@/libs/i18n/locales";

export function LanguageSelector({ className }: { className?: string }) {
  const { locale, messages, setLocale } = useI18n();

  return (
    <Select<string>
      value={locale}
      items={localeNames}
      onValueChange={(nextLocale) => {
        if (isLocale(nextLocale)) setLocale(nextLocale);
      }}
    >
      <SelectTrigger aria-label={messages.language} className={className}>
        <SelectValue lang={locale} />
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        <SelectGroup>
          {Object.entries(localeNames).map(([value, name]) => (
            <SelectItem key={value} value={value} lang={value}>
              {name}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
