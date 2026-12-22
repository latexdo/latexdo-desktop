import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Keeps the AI chat alive while it moves between the side panel and a tab.
 * Its elements live in one node that is handed from place to place, so an
 * answer that is being written, a dictation or a draft is never interrupted.
 */
export function useMovableChat(): HTMLElement {
  const [node] = useState(() => {
    const element = document.createElement("div");
    element.className = "ai-chat-content";
    return element;
  });
  return node;
}

export function MovableChat({
  node,
  children,
}: {
  node: HTMLElement;
  children: ReactNode;
}) {
  return createPortal(children, node);
}

/** The place where the chat is now. */
export function ChatPlace({ node }: { node: HTMLElement }) {
  const placeRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = placeRef.current!;
    place.append(node);
    // Moving an element forgets how far it was scrolled: show the last answer.
    for (const list of node.querySelectorAll(".ai-sidebar-messages"))
      list.scrollTop = list.scrollHeight;
    return () => {
      if (node.parentElement === place) node.remove();
    };
  }, [node]);
  return <div ref={placeRef} className="ai-chat-place" />;
}
