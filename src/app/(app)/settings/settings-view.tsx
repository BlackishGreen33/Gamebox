"use client";

import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { useTheme } from "next-themes";

import { MobileSidebarTrigger } from "@/components/app-sidebar";
import { LanguageSelector } from "@/components/language-selector";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useDefaultChatMode } from "@/hooks/use-chat-mode";
import { gameModes } from "@/libs/games/chat-options";
import { useI18n } from "@/libs/i18n/context";

export function SettingsView({ modelId, blenderConfigured }: { modelId?: string; blenderConfigured: boolean }) {
  const { messages } = useI18n();
  const { settings } = messages;
  const { theme, setTheme } = useTheme();
  const [mode, setMode] = useDefaultChatMode();

  return (
    <div className="min-h-dvh">
      <header className="flex h-14 items-center gap-1.5 border-b border-border/70 px-3 md:px-6">
        <MobileSidebarTrigger />
        <h1 className="font-heading text-base font-semibold">{settings.title}</h1>
      </header>
      <div className="mx-auto flex max-w-2xl flex-col gap-8 px-4 pt-8 pb-12 sm:px-8 sm:pt-12">
        <section aria-labelledby="appearance-settings">
          <h2 id="appearance-settings" className="mb-2 text-sm font-semibold">
            {settings.appearance}
          </h2>
          <dl className="divide-y divide-border/70 rounded-xl border bg-card/60">
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{messages.language}</dt>
              <dd>
                <LanguageSelector className="[&_select]:min-h-9 pointer-coarse:[&_select]:min-h-11" />
              </dd>
            </div>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{settings.theme}</dt>
              <dd>
                <NativeSelect
                  aria-label={settings.theme}
                  value={theme ?? "system"}
                  className="[&_select]:min-h-9 pointer-coarse:[&_select]:min-h-11"
                  onChange={({ currentTarget }) => setTheme(currentTarget.value)}
                >
                  {Object.entries(settings.themes).map(([value, label]) => (
                    <NativeSelectOption key={value} value={value}>
                      {label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </dd>
            </div>
          </dl>
        </section>
        <section aria-labelledby="agent-settings">
          <h2 id="agent-settings" className="mb-2 text-sm font-semibold">
            {settings.agent}
          </h2>
          <dl className="divide-y divide-border/70 rounded-xl border bg-card/60">
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{settings.defaultMode}</dt>
              <dd>
                <NativeSelect
                  aria-label={settings.defaultMode}
                  value={mode}
                  className="[&_select]:min-h-9 pointer-coarse:[&_select]:min-h-11"
                  onChange={({ currentTarget }) => {
                    const selected = gameModes.find((item) => item === currentTarget.value);
                    if (selected) setMode(selected);
                  }}
                >
                  {gameModes.map((item) => (
                    <NativeSelectOption key={item} value={item}>
                      {messages.composer.modes[item]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </dd>
            </div>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{settings.model}</dt>
              <dd className="min-w-0 text-sm wrap-anywhere text-muted-foreground">
                {modelId ?? settings.unconfiguredModel}
              </dd>
            </div>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{settings.blender}</dt>
              <dd className="text-sm text-muted-foreground">
                {blenderConfigured ? settings.blenderConfigured : settings.blenderByRequest}
              </dd>
            </div>
          </dl>
        </section>
        <section aria-labelledby="workspace-settings">
          <h2 id="workspace-settings" className="mb-2 text-sm font-semibold">
            {settings.workspace}
          </h2>
          <dl className="divide-y divide-border/70 rounded-xl border bg-card/60">
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{settings.organization}</dt>
              <dd className="max-w-full min-w-0">
                <OrganizationSwitcher />
              </dd>
            </div>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{settings.account}</dt>
              <dd>
                <UserButton showName />
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
