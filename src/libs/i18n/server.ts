import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";

import { defaultLocale, isLocale, localeCookie } from "@/libs/i18n/locales";

export const getLocale = cache(async () => {
  const store = await cookies();
  const value = store.get(localeCookie)?.value;
  if (isLocale(value)) return value;

  // Read the old HttpOnly cookie until the browser saves a new preference.
  const legacy = store.get("gamebox-locale")?.value;
  return isLocale(legacy) ? legacy : defaultLocale;
});
