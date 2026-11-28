"use server";

import { cookies } from "next/headers";

import { isLocale, localeCookie } from "@/libs/i18n/locales";

export async function setLocale(value: string) {
  if (!isLocale(value)) return;

  (await cookies()).set(localeCookie, value, {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
    sameSite: "lax",
  });
}
