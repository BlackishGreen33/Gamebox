"use client";

import { enUS, zhCN, zhTW } from "@clerk/localizations";
import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "jotai";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";

import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nContext, useI18n } from "@/libs/i18n/context";
import { type Locale, localeCookie } from "@/libs/i18n/locales";
import { messages as translations } from "@/libs/i18n/messages";

const clerkLocalization = { "en-US": enUS, "zh-CN": zhCN, "zh-TW": zhTW };
const clerkAppearance = { theme: shadcn };

function PageTitle() {
  const pathname = usePathname();
  const { messages } = useI18n();
  const title =
    pathname === "/settings" ? messages.settings.title : pathname === "/billing" ? messages.billing.title : undefined;
  return <title>{title ? `${title} | Gamebox` : messages.metadata.title}</title>;
}

export function AppProviders({ children, initialLocale }: { children: ReactNode; initialLocale: Locale }) {
  const [queryClient] = useState(() => new QueryClient());
  const [locale, updateLocale] = useState(initialLocale);
  const messages = translations[locale];

  function setLocale(nextLocale: Locale) {
    updateLocale(nextLocale);
    document.documentElement.lang = nextLocale;
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${localeCookie}=${nextLocale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }

  return (
    <I18nContext.Provider value={{ locale, messages, setLocale }}>
      <PageTitle />
      <ClerkProvider appearance={clerkAppearance} localization={clerkLocalization[locale]} prefetchUI={false}>
        <ThemeProvider>
          <Provider>
            <QueryClientProvider client={queryClient}>
              <TooltipProvider delay={400}>
                <Toaster>{children}</Toaster>
              </TooltipProvider>
            </QueryClientProvider>
          </Provider>
        </ThemeProvider>
      </ClerkProvider>
    </I18nContext.Provider>
  );
}
