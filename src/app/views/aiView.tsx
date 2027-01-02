import { Plus, MessageSquare, X } from "lucide-react";
import { useEffect } from "react";
import { ChatPlace } from "../../components/MovableChat";
import type { AppCtx } from "../appContext";
import { renderSidebarSplitter } from "./sidebarSplitter";
import "../../features/tools/tools.css";

/** The assistant, on the whole window: the same chats as beside the paper. */
export function AiEnvironment({ ctx, chat }: { ctx: AppCtx; chat: HTMLElement }) {
  const active = ctx.environment === "ai";
  const { activeAiChatId, aiChats } = ctx;
  useEffect(() => {
    if (active)
      chat
        .querySelector<HTMLElement>(".ai-chat-pane.active .ai-composer-box textarea")
        ?.focus();
  }, [active, activeAiChatId, chat]);
  if (!active) return null;
  return (
    <section className="environment ai-environment" aria-label="AI">
      <nav
        className="tools-list"
        data-tour-id="ai-chats"
        aria-label="Chats"
        style={ctx.sidebarWidthStyle}
      >
        <h2>Chats</h2>
        {aiChats.map(({ id, title }) => (
          <div key={id} className="ai-environment-chat">
            <button
              type="button"
              aria-current={id === activeAiChatId ? "page" : undefined}
              onClick={() => ctx.setActiveAiChatId(id)}
            >
              <MessageSquare size={16} aria-hidden="true" />
              <span>{title}</span>
            </button>
            <button
              type="button"
              className="ai-environment-close"
              aria-label={`Close ${title}`}
              title="Close"
              onClick={() => ctx.closeAiChat(id)}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" onClick={ctx.createAiChat}>
          <Plus size={16} aria-hidden="true" />
          New chat
        </button>
      </nav>
      {renderSidebarSplitter(ctx)}
      <div className="ai-environment-main">
        <ChatPlace node={chat} />
      </div>
    </section>
  );
}
