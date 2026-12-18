import "server-only";

import { auth as triggerAuth } from "@trigger.dev/sdk";

export function createSessionToken(chatId: string) {
  return triggerAuth.createPublicToken({
    scopes: {
      read: { sessions: chatId },
      write: { sessions: chatId },
    },
    expirationTime: "1h",
  });
}
