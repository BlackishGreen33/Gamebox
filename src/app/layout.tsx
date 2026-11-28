import "./globals.css";

import { enUS, zhCN, zhTW } from "@clerk/localizations";
import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import type { Metadata } from "next";
import { Fraunces, Geist, Geist_Mono } from "next/font/google";

import { AppProviders } from "@/components/app-providers";
import { ThemeProvider } from "@/components/theme-provider";
import { getI18n } from "@/libs/i18n/server";
import { cn } from "@/utils/cn";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

const fontLogo = Fraunces({
  subsets: ["latin"],
  variable: "--font-logo",
});

const clerkLocalization = {
  "en-US": enUS,
  "zh-CN": zhCN,
  "zh-TW": zhTW,
};

export async function generateMetadata(): Promise<Metadata> {
  const { messages } = await getI18n();

  return {
    title: { default: messages.metadata.title, template: "%s · Gamebox" },
    description: messages.metadata.description,
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const i18n = await getI18n();

  return (
    <html
      lang={i18n.locale}
      suppressHydrationWarning
      className={cn("antialiased", fontMono.variable, "font-sans", geist.variable, fontLogo.variable)}
    >
      <body>
        <ClerkProvider appearance={{ theme: shadcn }} localization={clerkLocalization[i18n.locale]}>
          <ThemeProvider>
            <AppProviders i18n={i18n}>{children}</AppProviders>
          </ThemeProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}
