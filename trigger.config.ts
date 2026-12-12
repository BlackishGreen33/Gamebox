import { readFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { join } from "node:path";

import { sentryEsbuildPlugin } from "@sentry/esbuild-plugin";
import { type BuildExtension, esbuildPlugin } from "@trigger.dev/build/extensions";
import { additionalFiles } from "@trigger.dev/build/extensions/core";
import { defineConfig } from "@trigger.dev/sdk";

// Daytona loads upload and archive dependencies at runtime. Install the SDK
// in the worker image so those imports can resolve. Trigger's build.external
// looks for a name in dist/cjs/package.json, which has no name field.
const daytonaExternal: BuildExtension = {
  name: "daytona-external",
  onBuildStart(context) {
    // Deploy-only: `trigger dev` runs unbundled off the local `node_modules`,
    // which is the arrangement this is recreating.
    if (context.target !== "deploy") {
      return;
    }

    context.registerPlugin(
      {
        name: "daytona-external",
        setup(build) {
          build.onResolve({ filter: /^@daytona\/sdk(\/.*)?$/ }, (args) => ({
            path: args.path,
            external: true,
          }));
        },
      },
      { placement: "first", target: "deploy" },
    );

    // An external is only half the fix — something has to install it. The
    // version is read from the installed package rather than pinned here so a
    // bump in package.json cannot silently deploy an older SDK than the one
    // this was typechecked against.
    const manifest = findPackageJSON("@daytona/sdk", join(context.workingDir, "package.json"));
    if (!manifest) {
      throw new Error("Could not find the installed @daytona/sdk package.json");
    }
    const { version } = JSON.parse(readFileSync(manifest, "utf8"));

    context.addLayer({
      id: "daytona-external",
      dependencies: { "@daytona/sdk": version },
    });
  },
};

export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF || "proj_gxygdcrcjdvzixpwmmvp",
  runtime: "node-24",
  logLevel: "log",
  // The max compute seconds a task is allowed to run. If the task run exceeds this duration, it will be stopped.
  // You can override this on an individual task.
  // See https://trigger.dev/docs/runs/max-duration
  maxDuration: 3600,
  retries: {
    enabledInDev: true,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 1000,
      maxTimeoutInMs: 10000,
      factor: 2,
      randomize: true,
    },
  },
  dirs: ["./src/trigger"],
  build: {
    extensions: [
      daytonaExternal,
      // The worker reads the game template and Skill from disk at runtime.
      additionalFiles({
        files: [
          "src/libs/games/runtime/**/*",
          "src/libs/games/skills/build-browser-game/*",
          "src/libs/daytona/game-versions.py",
        ],
      }),
      // Uploads source maps for the deployed bundle and injects the matching
      // release into it, so the stack traces Sentry shows for a failed run
      // point at this source rather than at minified worker output. Deploy-only
      // — `trigger dev` runs unbundled and needs neither.
      esbuildPlugin(
        {
          name: "sentry-source-maps",
          setup(build) {
            const { SENTRY_ORG, SENTRY_PROJECT, SENTRY_AUTH_TOKEN } = process.env;
            if (!SENTRY_ORG || !SENTRY_PROJECT || !SENTRY_AUTH_TOKEN) return;

            sentryEsbuildPlugin({
              org: SENTRY_ORG,
              project: SENTRY_PROJECT,
              authToken: SENTRY_AUTH_TOKEN,
            }).setup(build);
          },
        },
        { placement: "last", target: "deploy" },
      ),
    ],
  },
});
