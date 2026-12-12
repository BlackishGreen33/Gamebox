import type { ChatSessionPersistedState } from "@trigger.dev/sdk/chat";
import type { ChatTransport, UIMessage, UIMessageChunk } from "ai";
import { type ComponentProps, type ComponentType, lazy, Suspense, useSyncExternalStore } from "react";

function subscribe(callback: () => void) {
  window.addEventListener("popstate", callback);
  return () => window.removeEventListener("popstate", callback);
}

function push(href: string) {
  window.history.pushState(null, "", href);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

const router = { push, replace: push, refresh: () => {} };
export function useRouter() {
  return router;
}

export function usePathname() {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

export function useSearchParams() {
  return new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search));
}

export function unstable_rethrow() {}

export function Link({
  prefetch: _prefetch,
  onNavigate,
  onClick,
  ...props
}: ComponentProps<"a"> & {
  prefetch?: boolean;
  onNavigate?: (event: { preventDefault: () => void }) => void;
}) {
  return (
    <a
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || !props.href?.startsWith("/") || event.metaKey || event.ctrlKey || props.target) {
          return;
        }
        event.preventDefault();
        let handled = false;
        onNavigate?.({
          preventDefault: () => {
            handled = true;
          },
        });
        if (!handled) push(props.href);
        else window.dispatchEvent(new PopStateEvent("popstate"));
      }}
    />
  );
}

export function dynamic<T extends object>(
  load: () => Promise<{ default: ComponentType<T> }>,
  options: { loading?: ComponentType },
) {
  const Component = lazy(load);
  return function DynamicFixtureComponent(props: T) {
    return (
      <Suspense fallback={options.loading ? <options.loading /> : null}>
        <Component {...props} />
      </Suspense>
    );
  };
}

export function OrganizationSwitcher() {
  return (
    <button type="button" onClick={() => push("/?workspace=1")}>
      Choose fixture workspace
    </button>
  );
}

export function captureException(...args: unknown[]) {
  (window.gameboxLogs ??= []).push(args);
}
export const logger = {
  info: captureException,
  error: captureException,
  fmt: String.raw,
};

function action(name: string) {
  return async (...args: unknown[]) => {
    const response = await fetch(`/fixture/action/${name}`, { method: "POST", body: JSON.stringify(args) });
    if (!response.ok) throw new Error(`Fixture action ${name} failed`);
    return response.json();
  };
}

export const createGame = action("createGame");
export const uploadGameAsset = action("uploadGameAsset");
export const deleteGame = action("deleteGame");
export const renameGame = action("renameGame");
export const resolveConversationReference = action("resolveConversationReference");
export const prepareConversationContext = action("prepareConversationContext");
export const forkGame = action("forkGame");
export const getConversationShare = action("getConversationShare");
export const shareConversation = action("shareConversation");
export const revokeConversationShare = action("revokeConversationShare");
export const organizeProject = action("organizeProject");
export const mintGameChatAccessToken = action("mintGameChatAccessToken");
export const startGameChatSession = action("startGameChatSession");

type Turn = { chunks: UIMessageChunk[]; delay?: number };
type Event = { type: string; source?: string };

export class TriggerChatTransport implements ChatTransport<UIMessage> {
  readonly resumeStreamIsReplay = true;
  private session?: ChatSessionPersistedState;

  constructor(private options: { onEvent: (event: Event) => void }) {}

  setSession(_: string, session: ChatSessionPersistedState) {
    this.session = session;
  }
  getSession() {
    return this.session;
  }
  dispose() {}

  async stopGeneration(id: string) {
    const response = await fetch(`/fixture/stop/${id}`, { method: "POST" });
    return response.ok;
  }

  async sendMessages({ chatId, messages }: Parameters<ChatTransport<UIMessage>["sendMessages"]>[0]) {
    const response = await fetch(`/fixture/turns/${chatId}`, {
      method: "POST",
      body: JSON.stringify(messages.at(-1)),
    });
    if (!response.ok) throw new Error("Fixture stream unavailable");
    this.options.onEvent({ type: "message-sent" });
    return this.readTurn(await response.json());
  }

  async reconnectToStream({ chatId }: Parameters<ChatTransport<UIMessage>["reconnectToStream"]>[0]) {
    const response = await fetch(`/fixture/turns/${chatId}`);
    return response.ok ? this.readTurn(await response.json()) : null;
  }

  private readTurn({ chunks, delay = 0 }: Turn) {
    const { onEvent } = this.options;
    let timer: number;
    return new ReadableStream<UIMessageChunk>({
      start(controller) {
        timer = window.setTimeout(() => {
          onEvent({ type: "first-chunk" });
          for (const chunk of chunks) controller.enqueue(chunk);
          onEvent({ type: "turn-completed" });
          controller.close();
        }, delay);
      },
      cancel() {
        window.clearTimeout(timer);
      },
    });
  }
}
