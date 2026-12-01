"use client";

import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import { captureException } from "@sentry/nextjs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { loadClerkLocalization } from "@/libs/i18n/clerk-localization";
import { I18nContext, useI18n } from "@/libs/i18n/context";
import { type Locale, localeCookie } from "@/libs/i18n/locales";
import { messages as translations } from "@/libs/i18n/messages";

const clerkAppearance = { theme: shadcn };

function PageTitle() {
  const pathname = usePathname();
  const { messages } = useI18n();
  const title =
    pathname === "/settings" ? messages.settings.title : pathname === "/billing" ? messages.billing.title : undefined;
  return <title>{title ? `${title} | Gamebox` : messages.metadata.title}</title>;
}

export function AppProviders({
  children,
  initialLocale,
  initialClerkLocalization,
}: {
  children: ReactNode;
  initialLocale: Locale;
  initialClerkLocalization: Awaited<ReturnType<typeof loadClerkLocalization>>;
}) {
  const [queryClient] = useState(() => new QueryClient());
  const [locale, updateLocale] = useState(initialLocale);
  const [loadedClerkLocalization, setLoadedClerkLocalization] = useState(initialClerkLocalization);
  const messages = translations[locale];
  const clerkLocalization =
    locale === initialLocale ? initialClerkLocalization : locale === "en-US" ? undefined : loadedClerkLocalization;

  useEffect(() => {
    if (locale === initialLocale || locale === "en-US" || loadedClerkLocalization?.locale === locale) return;

    let active = true;
    void loadClerkLocalization(locale).then(
      (localization) => {
        if (active) setLoadedClerkLocalization(localization);
      },
      (error: unknown) => {
        if (active) captureException(error);
      },
    );
    return () => {
      active = false;
    };
  }, [initialLocale, locale, loadedClerkLocalization?.locale]);

  function setLocale(nextLocale: Locale) {
    updateLocale(nextLocale);
    document.documentElement.lang = nextLocale;
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${localeCookie}=${nextLocale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }

  return (
    <I18nContext.Provider value={{ locale, messages, setLocale }}>
      <PageTitle />
      <ClerkProvider appearance={clerkAppearance} localization={clerkLocalization}>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <TooltipProvider delay={400}>
              <Toaster>{children}</Toaster>
            </TooltipProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </ClerkProvider>
    </I18nContext.Provider>
  );
}
