import { defineConfig, devices } from "@playwright/test";

const port = process.env.GAMEBOX_E2E_PORT ?? "3100";
const baseURL = `http://localhost:${port}`;

// Keep Playwright's local readiness check off any configured HTTP proxy.
process.env.no_proxy = [process.env.no_proxy ?? process.env.NO_PROXY, "localhost", "127.0.0.1"]
  .filter(Boolean)
  .join(",");

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: {
    // Launch Next.js directly so Playwright can stop the server process.
    command: "pnpm build && next start --hostname localhost",
    env: {
      PORT: port,
      NEXT_TELEMETRY_DISABLED: "1",
      // Anonymous routes need valid key formats but never call these services.
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_live_${Buffer.from("clerk.gamebox.test$").toString("base64")}`,
      CLERK_SECRET_KEY: "sk_live_gameboxtest",
      NEXT_PUBLIC_CLERK_SIGN_IN_URL: "/sign-in",
      NEXT_PUBLIC_CLERK_SIGN_UP_URL: "/sign-up",
      DATABASE_URL: "postgresql://gamebox:gamebox@127.0.0.1:1/gamebox",
      DAYTONA_API_KEY: "gamebox-test",
      NEXT_PUBLIC_SENTRY_DSN: "",
      SENTRY_DSN: "",
      SENTRY_AUTH_TOKEN: "",
    },
    url: `${baseURL}/logo.svg`,
    timeout: 180_000,
  },
});
