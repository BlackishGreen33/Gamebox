"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "jotai";
import { type ReactNode, useState } from "react";

import { type I18n, I18nContext } from "@/libs/i18n/context";

export function AppProviders({ children, i18n }: { children: ReactNode; i18n: I18n }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <I18nContext.Provider value={i18n}>
      <Provider>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </Provider>
    </I18nContext.Provider>
  );
}
