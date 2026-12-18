import { createPublicKey, generateKeyPairSync } from "node:crypto";

import { defineConfig, devices } from "@playwright/test";

const port = process.env.GAMEBOX_E2E_PORT ?? "3100";
const baseURL = `http://localhost:${port}`;
const isolatedDatabase = process.env.GAMEBOX_E2E_DATABASE_URL;
let clerkPublicKey = "";
if (isolatedDatabase) {
  const database = new URL(isolatedDatabase);
  if (database.hostname !== "127.0.0.1" || database.protocol !== "postgresql:") {
    throw new Error("GAMEBOX_E2E_DATABASE_URL must point to an isolated PostgreSQL on 127.0.0.1");
  }
  const privateKey =
    process.env.GAMEBOX_E2E_SIGNING_KEY ??
    generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    }).privateKey;
  clerkPublicKey = createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString();
  process.env.GAMEBOX_E2E_SIGNING_KEY = privateKey;
}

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
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_live_${Buffer.from("clerk.gamebox.test$").toString("base64")}`,
      CLERK_SECRET_KEY: "sk_live_gameboxtest",
      CLERK_JWT_KEY: clerkPublicKey,
      CLERK_AUTHORIZED_PARTIES: baseURL,
      NEXT_PUBLIC_CLERK_SIGN_IN_URL: "/sign-in",
      NEXT_PUBLIC_CLERK_SIGN_UP_URL: "/sign-up",
      DATABASE_URL: isolatedDatabase ?? "postgresql://gamebox:gamebox@127.0.0.1:1/gamebox",
      DATABASE_URL_UNPOOLED: isolatedDatabase ?? "postgresql://gamebox:gamebox@127.0.0.1:1/gamebox",
      DAYTONA_API_KEY: "fixture",
      DAYTONA_API_URL: `http://127.0.0.1:${Number(port) + 3}/api`,
      CLERK_API_URL: `http://127.0.0.1:${Number(port) + 1}/v1`,
      TRIGGER_API_URL: `http://127.0.0.1:${Number(port) + 2}`,
      TRIGGER_SECRET_KEY: "tr_dev_test",
      TRIGGER_PREVIEW_BRANCH: "gamebox-vercel",
      VERCEL_GIT_COMMIT_REF: "main",
      MODEL_INPUT_USD_PER_MILLION: isolatedDatabase ? "0.25" : "",
      MODEL_OUTPUT_USD_PER_MILLION: isolatedDatabase ? "1.5" : "",
      NEXT_PUBLIC_SENTRY_DSN: "",
      SENTRY_DSN: "",
      SENTRY_AUTH_TOKEN: "",
    },
    url: `${baseURL}/logo.svg`,
    timeout: 180_000,
  },
});
