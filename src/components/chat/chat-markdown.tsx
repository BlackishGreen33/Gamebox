import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { CopyChatText } from "@/components/chat/chat-message-actions";

const components: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
  img: ({ alt }) => alt,
  pre: ({ node, children }) => {
    const code = node?.children[0];
    const text = code?.type === "element" ? code.children[0] : undefined;
    return (
      <div className="overflow-hidden rounded-lg border bg-card">
        {text?.type === "text" && (
          <div className="flex items-center justify-end gap-1 border-b px-2 py-0.5">
            <CopyChatText text={text.value} code />
          </div>
        )}
        <pre className="overflow-x-auto p-3 text-left text-xs">{children}</pre>
      </div>
    );
  },
  table: ({ children }) => (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
};

export function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="chat-markdown w-full min-w-0 space-y-3">
      <Markdown components={components} remarkPlugins={[remarkGfm]} skipHtml>
        {text}
      </Markdown>
    </div>
  );
}
