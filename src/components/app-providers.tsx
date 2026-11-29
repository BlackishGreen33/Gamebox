"use client";

import { enUS, zhCN, zhTW } from "@clerk/localizations";
import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "jotai";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";

import { ThemeProvider } from "@/components/theme-provider";
import { I18nContext } from "@/libs/i18n/context";
import { type Locale, localeCookie } from "@/libs/i18n/locales";
import { messages as translations } from "@/libs/i18n/messages";

const clerkLocalization = { "en-US": enUS, "zh-CN": zhCN, "zh-TW": zhTW };
const clerkAppearance = { theme: shadcn };

export function AppProviders({ children, initialLocale }: { children: ReactNode; initialLocale: Locale }) {
  const [queryClient] = useState(() => new QueryClient());
  const [locale, updateLocale] = useState(initialLocale);
  const pathname = usePathname();
  const messages = translations[locale];
  const pageTitle =
    pathname === "/settings" ? messages.settings.title : pathname === "/billing" ? messages.billing.title : undefined;

  function setLocale(nextLocale: Locale) {
    updateLocale(nextLocale);
    document.documentElement.lang = nextLocale;
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${localeCookie}=${nextLocale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }

  return (
    <I18nContext.Provider value={{ locale, messages, setLocale }}>
      <title>{pageTitle ? `${pageTitle} | Gamebox` : messages.metadata.title}</title>
      <ClerkProvider appearance={clerkAppearance} localization={clerkLocalization[locale]}>
        <ThemeProvider>
          <Provider>
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
          </Provider>
        </ThemeProvider>
      </ClerkProvider>
    </I18nContext.Provider>
  );
}
