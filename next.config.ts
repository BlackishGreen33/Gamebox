import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  experimental: {
    goRoutes: true,
    serverActions: { bodySizeLimit: "4.25mb" },
  },
  reactCompiler: true,
  serverExternalPackages: ["@daytona/sdk"],
  outputFileTracingIncludes: {
    "/": ["./src/libs/games/runtime/**/*"],
    "/games/*": ["./src/libs/games/runtime/**/*", "./src/libs/daytona/game-versions.py"],
    "/api/games/*/*": ["./src/libs/daytona/game-versions.py"],
    "/play/*/*": ["./src/libs/daytona/*.py"],
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,

  // Build-time secret, used to upload source maps
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Upload a wider set of client files so stack traces resolve
  widenClientFileUpload: true,

  // Proxy events through the app to sidestep ad-blockers
  tunnelRoute: "/monitoring",

  // Same source as the server-side `release`, so both halves agree
  release: {
    name: process.env.SENTRY_RELEASE ?? process.env.RAILWAY_GIT_COMMIT_SHA,
  },

  silent: !process.env.CI,
});
