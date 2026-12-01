import type { Locale } from "@/libs/i18n/locales";

export async function loadClerkLocalization(locale: Locale) {
  switch (locale) {
    case "zh-CN":
      return (await import("@clerk/localizations/zh-CN")).zhCN;
    case "zh-TW":
      return (await import("@clerk/localizations/zh-TW")).zhTW;
  }
}
