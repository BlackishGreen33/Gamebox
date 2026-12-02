"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "jotai";
import { type ReactNode, useState } from "react";

import { Toaster } from "@/components/ui/toast";

export function WorkspaceProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <Provider>
        <Toaster>{children}</Toaster>
      </Provider>
    </QueryClientProvider>
  );
}
