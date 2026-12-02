import "./globals.css";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Metadata } from "next";
import { Fraunces, Geist, Geist_Mono } from "next/font/google";
import type { CSSProperties } from "react";

import { AppProviders } from "@/components/app-providers";
import { loadClerkLocalization } from "@/libs/i18n/clerk-localization";
import { messages } from "@/libs/i18n/messages";
import { getLocale } from "@/libs/i18n/server";
import { cn } from "@/utils/cn";

const logo = readFileSync(join(process.cwd(), "public", "logo.svg"), "utf8");
const logoStyle: CSSProperties & { "--gamebox-logo": string } = {
  "--gamebox-logo": `url("data:image/svg+xml,${encodeURIComponent(logo)}")`,
};

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  preload: false,
});

const fontLogo = Fraunces({
  subsets: ["latin"],
  variable: "--font-logo",
  preload: false,
});

export async function generateMetadata(): Promise<Metadata> {
  return { description: messages[await getLocale()].metadata.description };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const clerkLocalization = await loadClerkLocalization(locale);

  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={cn("antialiased", fontMono.variable, "font-sans", geist.variable, fontLogo.variable)}
    >
      <body style={logoStyle}>
        <AppProviders initialLocale={locale} initialClerkLocalization={clerkLocalization}>
          {children}
        </AppProviders>
      </body>
    </html>
  );
}
