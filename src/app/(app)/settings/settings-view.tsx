"use client";

import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { useTheme } from "next-themes";

import { useDefaultChatMode } from "@/client/hooks/use-chat-mode";
import { LanguageSelector } from "@/components/language-selector";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MobileSidebarTrigger } from "@/components/workspace/app-sidebar";
import { useI18n } from "@/i18n/context";
import { type GameMode, gameModes } from "@/libs/games/chat-options";

export function SettingsView({ modelId, blenderConfigured }: { modelId?: string; blenderConfigured: boolean }) {
  const { messages } = useI18n();
  const { settings } = messages;
  const { theme, setTheme } = useTheme();
  const [mode, setMode] = useDefaultChatMode();

  return (
    <div className="min-h-dvh">
      <header className="flex h-12 items-center gap-1.5 border-b bg-card px-4 md:px-6 pointer-coarse:h-14">
        <MobileSidebarTrigger />
        <h1 className="font-heading text-base font-semibold">{settings.title}</h1>
      </header>
      <div className="mx-auto flex max-w-2xl flex-col gap-8 px-4 pt-8 pb-12 sm:px-8 sm:pt-12">
        <section aria-labelledby="appearance-settings">
          <h2 id="appearance-settings" className="mb-2 text-sm font-semibold">
            {settings.appearance}
          </h2>
          <dl className="divide-y divide-border/70 rounded-xl border bg-card">
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{messages.language}</dt>
              <dd>
                <LanguageSelector className="min-h-10 pointer-coarse:min-h-11" />
              </dd>
            </div>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{settings.theme}</dt>
              <dd>
                <Select<string>
                  value={theme ?? "system"}
                  items={settings.themes}
                  onValueChange={(next) => {
                    if (next !== null) setTheme(next);
                  }}
                >
                  <SelectTrigger aria-label={settings.theme} className="min-h-10 pointer-coarse:min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end" alignItemWithTrigger={false}>
                    <SelectGroup>
                      {Object.entries(settings.themes).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </dd>
            </div>
          </dl>
        </section>
        <section aria-labelledby="agent-settings">
          <h2 id="agent-settings" className="mb-2 text-sm font-semibold">
            {settings.agent}
          </h2>
          <dl className="divide-y divide-border/70 rounded-xl border bg-card">
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <dt className="text-sm">{settings.defaultMode}</dt>
              <dd>
                <Select<GameMode>
                  value={mode}
                  items={messages.composer.modes}
                  onValueChange={(next) => {
                    if (next !== null) setMode(next);
                  }}
                >
                  <SelectTrigger aria-label={settings.defaultMode} className="min-h-10 pointer-coarse:min-h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end" alignItemWithTrigger={false}>
                    <SelectGroup>
                      {gameModes.map((item) => (
                        <SelectItem key={item} value={item}>
                          {messages.composer.modes[item]}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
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
          <dl className="divide-y divide-border/70 rounded-xl border bg-card">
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
