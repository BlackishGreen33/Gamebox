export const localeNames = {
  "en-US": "English",
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
};

export type Locale = keyof typeof localeNames;

export const defaultLocale: Locale = "en-US";
export const localeCookie = "gamebox-language";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && Object.hasOwn(localeNames, value);
}
