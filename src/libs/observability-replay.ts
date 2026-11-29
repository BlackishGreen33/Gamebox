import { addIntegration, replayIntegration } from "@sentry/nextjs";

export function install() {
  addIntegration(replayIntegration());
}
