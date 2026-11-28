import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";

import { defaultLocale, isLocale, localeCookie } from "@/libs/i18n/locales";
import { messages } from "@/libs/i18n/messages";

export const getI18n = cache(async () => {
  const value = (await cookies()).get(localeCookie)?.value;
  const locale = isLocale(value) ? value : defaultLocale;

  return { locale, messages: messages[locale] };
});
