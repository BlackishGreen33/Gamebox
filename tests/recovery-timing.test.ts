import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { chromium } from "@playwright/test";
import type { UIMessage } from "ai";
import { afterEach, expect, it, vi } from "vitest";

import { displayChatMessages, recordChatOutcome } from "@/libs/games/chat-delivery";
import { restoreGameChat } from "@/libs/games/chat-recovery";

import { gameId } from "../e2e/fixtures/data";
import { mountWorkspace, workspaceOrigin } from "../e2e/workspace-fixture";

const { getGame, retrieveSession } = vi.hoisted(() => ({ getGame: vi.fn(), retrieveSession: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/libs/games/queries", () => ({ getGame }));
vi.mock("@trigger.dev/sdk", () => ({
  NotFoundError: class extends Error {},
  sessions: { retrieve: retrieveSession },
  runs: { retrieve: vi.fn() },
}));

const messages = recordChatOutcome(
  [
    { id: "u1", role: "user", parts: [{ type: "text", text: "Describe the lanterns." }] },
    { id: "a1", role: "assistant", parts: [{ type: "text", text: "The lanterns are blue." }] },
    { id: "u2", role: "user", parts: [{ type: "text", text: "How many?" }] },
    { id: "a2", role: "assistant", parts: [{ type: "text", text: "There are four lanterns." }] },
  ],
  "idle",
);

function submission(seqNum: number, message: UIMessage) {
  return { seqNum, data: JSON.stringify({ kind: "message", payload: { trigger: "submit-message", message } }) };
}

type BrowserMarks = {
  input?: number;
  history?: number;
  send?: number;
  statusCleared?: number;
};
declare global {
  interface Window {
    gameboxRecoveryMarks: BrowserMarks;
  }
}
afterEach(() => vi.unstubAllGlobals());

it.skipIf(!process.env.GAMEBOX_MEASURE_RECOVERY)(
  "times actual send readiness under equal channel delays",
  async () => {
    const browser = await chromium.launch();
    const baseline = process.env.GAMEBOX_BASELINE;
    const variants: { label: string; root: string; restore: typeof restoreGameChat }[] = [];
    let temporary: string | undefined;
    try {
      if (baseline) {
        await mkdir("out", { recursive: true });
        temporary = await mkdtemp(join(process.cwd(), "out", "recovery-"));
        const source = join(temporary, "chat-recovery.ts");
        await copyFile(join(baseline, "src/libs/games/chat-recovery.ts"), source);
        const prior = await import(source);
        variants.push({ label: "baseline", root: baseline, restore: prior.restoreGameChat });
      }
      variants.push({ label: "candidate", root: process.cwd(), restore: restoreGameChat });
      const samples = await Promise.all(
        variants.map(async ({ label, root, restore }) => {
          const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
          let stages: Record<string, number[]>;
          let started: number;
          async function timed<T>(stage: string, ms: number, read: () => T) {
            const start = performance.now() - started;
            await delay(ms);
            stages[stage] = [start, performance.now() - started];
            return read();
          }
          await mountWorkspace(
            page,
            { messages: displayChatMessages(messages) },
            (route, url) => {
              if (!url.pathname.endsWith("/chat")) return;
              return (async () => {
                stages = {};
                started = performance.now();
                getGame.mockImplementation(() =>
                  timed("authorizedRow", 40, () => ({
                    messages,
                    chatLastEventId: "12",
                    chatAccessToken: "test",
                  })),
                );
                retrieveSession.mockImplementation(() =>
                  timed("session", 100, () => ({ currentRunId: "fixture-run" })),
                );
                vi.stubGlobal("fetch", (channel: URL) => {
                  const output = channel.pathname.endsWith("/out/records");
                  return timed(output ? "out" : "in", 300, () => {
                    const after = Number(channel.searchParams.get("afterEventId") ?? -1);
                    const records = output
                      ? [
                          {
                            seqNum: 12,
                            data: "",
                            headers: [
                              ["trigger-control", "turn-complete"],
                              ["session-in-event-id", "2"],
                              ["session-in-consumed-id", "2"],
                            ],
                          },
                        ]
                      : [submission(0, messages[0]), submission(2, messages[2])];
                    return Response.json({ records: records.filter(({ seqNum }) => seqNum > after) });
                  });
                });
                const snapshot = await restore({ chatId: gameId, signal: AbortSignal.timeout(5000) });
                expect(snapshot).toMatchObject({ phase: "idle", received: false, messages });
                await route.fulfill({ json: snapshot });
              })();
            },
            root,
          );
          await page.addInitScript(() => {
            const marks: BrowserMarks = {};
            let sawChecking = false;
            window.gameboxRecoveryMarks = marks;
            const observe = () => {
              const now = performance.now();
              const input = document.querySelector<HTMLTextAreaElement>("textarea[name=prompt]");
              if (input?.getBoundingClientRect().height && marks.input === undefined) marks.input = now;
              if (document.body?.textContent?.includes("There are four lanterns.") && marks.history === undefined) {
                marks.history = now;
              }
              const send = document.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');
              const checking = [...document.querySelectorAll("p[role=status]")].some((status) =>
                status.textContent?.startsWith("Checking for an active turn"),
              );
              if (checking) sawChecking = true;
              if (!checking && sawChecking && marks.statusCleared === undefined) marks.statusCleared = now;
              if (input?.value && send && !send.disabled) marks.send = now;
              else requestAnimationFrame(observe);
            };
            requestAnimationFrame(observe);
          });
          return {
            label,
            async measure() {
              await page.goto(workspaceOrigin);
              await page.goto(`${workspaceOrigin}/games/${gameId}`);
              await page.locator("textarea[name=prompt]").fill("Tell me more.");
              await page.waitForFunction(() => window.gameboxRecoveryMarks.send !== undefined);
              const browserTimes = await page.evaluate(() => {
                const [request] = performance
                  .getEntriesByType("resource")
                  .filter((entry) => entry.name.endsWith("/chat"));
                const recovery = request as PerformanceResourceTiming;
                return {
                  ...window.gameboxRecoveryMarks,
                  fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime,
                  recoveryStart: recovery.startTime,
                  recoveryEnd: recovery.responseEnd,
                };
              });
              expect(browserTimes.input).toBeLessThan(browserTimes.send!);
              return { ...browserTimes, stages };
            },
          };
        }),
      );

      for (let i = -1; i < 8; i++) {
        for (const { label, measure } of samples) {
          const sample = await measure();
          if (i >= 0) process.stdout.write(JSON.stringify({ label, run: i + 1, ...sample }) + "\n");
        }
      }
    } finally {
      await browser.close();
      if (temporary) await rm(temporary, { recursive: true, force: true });
    }
  },
  40_000,
);
