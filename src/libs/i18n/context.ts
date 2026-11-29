"use client";

import { createContext, useContext } from "react";

import type { Locale } from "@/libs/i18n/locales";
import type { Messages } from "@/libs/i18n/messages";

type I18n = { locale: Locale; messages: Messages; setLocale: (locale: Locale) => void };

export const I18nContext = createContext<I18n | null>(null);

export function useI18n() {
  const i18n = useContext(I18nContext);
  if (!i18n) throw new Error("A Gamebox language provider is required");
  return i18n;
}
