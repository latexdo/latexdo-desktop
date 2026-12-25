import { uiLocale } from "../uiLocale";
import React from "react";
import {
  Check,
  ClipboardCheck,
  FilePlus2,
  FileText,
  MessageSquareText,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import type { ReviewChat } from "../types";
import { AiMessageMarkdown } from "./AiMessageMarkdown";
import "./ReviewSidebar.css";

interface ReviewSidebarProps {
  chats: ReviewChat[];
  activeChatId?: string | null;
  onAddChat: () => void;
  onAddComment: (chatId: string, text: string) => void;
  onDeleteChat: (chatId: string) => void;
  onJumpToSelection: (chat: ReviewChat) => void;
  onInsertIntoTex: (chat: ReviewChat) => void;
  /** Has the AI review the paper as it is now, following up on its last review. */
  onReviewPaper?: () => void;
}

const when = (timestamp: number) =>
  new Date(timestamp).toLocaleString(uiLocale(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export const ReviewSidebar: React.FC<ReviewSidebarProps> = ({
  chats,
  activeChatId,
  onAddChat,
  onAddComment,
  onDeleteChat,
  onJumpToSelection,
  onInsertIntoTex,
  onReviewPaper,
}) => {
  const [commentTexts, setCommentTexts] = React.useState<Record<string, string>>({});

  const activeCardRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    activeCardRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [activeChatId]);

  const submitComment = (chatId: string) => {
    const text = commentTexts[chatId]?.trim();
    if (!text) return;
    onAddComment(chatId, text);
    setCommentTexts((prev) => ({ ...prev, [chatId]: "" }));
  };

  const paperReviews = chats.filter((chat) => chat.kind === "paper").reverse();
  const files = new Map<string, ReviewChat[]>();
  for (const chat of chats) {
    if (chat.kind === "paper") continue;
    files.set(chat.filePath, [...(files.get(chat.filePath) ?? []), chat]);
  }

  const card = (chat: ReviewChat) => (
    <div
      key={chat.id}
      ref={chat.id === activeChatId ? activeCardRef : undefined}
      className={`sidebar-item-card review-chat-card ${chat.id === activeChatId ? "is-active" : ""}`}
      onClick={(event) => {
        // Let the reply field and thread actions keep their own behavior.
        if ((event.target as Element).closest("button, textarea, input, select, a"))
          return;
        onJumpToSelection(chat);
      }}
    >
      <div className="review-chat-header">
        <button
          type="button"
          className="review-chat-selection"
          onClick={() => onJumpToSelection(chat)}
          title={chat.kind === "paper" ? undefined : "Click to jump to selection"}
        >
          {chat.kind === "paper"
            ? `Review of ${when(chat.comments[0]?.timestamp ?? Date.now())}`
            : `"${chat.selection.text.substring(0, 50)}${
                chat.selection.text.length > 50 ? "..." : ""
              }"`}
        </button>
        <div className="review-chat-actions">
          {chat.kind === "paper" ? null : chat.insertedInTex ? (
            <span
              className="review-chat-in-tex"
              title="This thread is in the TeX source"
            >
              <Check size={12} />
              <span>In TeX</span>
            </span>
          ) : (
            <button
              type="button"
              className="review-insert-button"
              onClick={() => onInsertIntoTex(chat)}
              disabled={chat.comments.length === 0}
              aria-label="Insert into TeX"
              title={
                chat.comments.length === 0
                  ? "Write a message first, then insert the thread into the TeX source"
                  : "Insert this review thread into the TeX source"
              }
            >
              <FilePlus2 size={12} />
              <span>Insert</span>
            </button>
          )}
          <button
            className="small-icon delete-button"
            onClick={() => onDeleteChat(chat.id)}
            title="Delete review chat"
            aria-label="Delete review chat"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      <div className="review-comments-list">
        {chat.comments.length > 0 ? (
          chat.comments.map((comment, index) => (
            <div key={comment.id} className="review-comment">
              <div className="comment-meta">
                <User size={12} />
                <span className="comment-author">{comment.author}</span>
                <span className="comment-time">{when(comment.timestamp)}</span>
              </div>
              {chat.kind === "paper" && index === 0 ? (
                <div className="comment-text review-report">
                  <AiMessageMarkdown text={comment.text} />
                </div>
              ) : (
                <div className="comment-text">{comment.text}</div>
              )}
            </div>
          ))
        ) : (
          <div className="review-thread-empty">No messages yet.</div>
        )}
      </div>

      <div className="comment-input-area">
        <textarea
          aria-label="Review message"
          placeholder="Reply to this review..."
          value={commentTexts[chat.id] || ""}
          onChange={(e) =>
            setCommentTexts((prev) => ({ ...prev, [chat.id]: e.target.value }))
          }
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submitComment(chat.id);
            }
          }}
        />
        <button
          type="button"
          className="comment-send-button"
          onClick={() => submitComment(chat.id)}
          disabled={!commentTexts[chat.id]?.trim()}
          title="Send review message"
          aria-label="Send review message"
        >
          <Send size={13} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="review-sidebar">
      <div className="sidebar-header-actions">
        <button className="sidebar-primary-action" onClick={onAddChat}>
          <Plus size={14} />
          <span>New Review Thread</span>
        </button>
        {onReviewPaper ? (
          <button
            className="sidebar-primary-action"
            onClick={onReviewPaper}
            title={
              paperReviews.length
                ? "The AI reads the paper as it is now and says what is solved, still open and new"
                : "The AI reads the whole paper and writes a review"
            }
          >
            {paperReviews.length ? (
              <RefreshCw size={14} aria-hidden="true" />
            ) : (
              <Sparkles size={14} aria-hidden="true" />
            )}
            <span>{paperReviews.length ? "Update the review" : "Review with AI"}</span>
          </button>
        ) : null}
      </div>

      <div className="sidebar-list">
        {chats.length === 0 ? (
          <div className="sidebar-empty">
            <ClipboardCheck size={32} />
            <p>No review threads yet.</p>
            <p className="sub-text">
              Select text in the editor and start a sidebar discussion.
            </p>
          </div>
        ) : null}
        {paperReviews.length ? (
          <details className="review-group" open>
            <summary>
              <FileText size={13} aria-hidden="true" /> The whole paper
            </summary>
            {card(paperReviews[0])}
            {paperReviews.length > 1 ? (
              <details className="review-group">
                <summary>Earlier reviews ({paperReviews.length - 1})</summary>
                {paperReviews.slice(1).map(card)}
              </details>
            ) : null}
          </details>
        ) : null}
        {[...files].map(([file, threads]) => (
          <details key={file} className="review-group" open>
            <summary>
              <MessageSquareText size={13} aria-hidden="true" /> {file}{" "}
              <small>{threads.length}</small>
            </summary>
            {threads.map(card)}
          </details>
        ))}
      </div>
    </div>
  );
};
