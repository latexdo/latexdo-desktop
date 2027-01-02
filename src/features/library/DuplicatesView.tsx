import { useState } from "react";
import { Merge } from "lucide-react";
import type { Item } from "../../../electron/library/types";
import { creatorSummary, dateTime, folderPath, year } from "./view";
import type { Collection } from "../../../electron/library/types";

/** The one that knows most about the paper is kept unless another is chosen. */
function completeness(item: Item): number {
  const fields = [item.doi, item.containerTitle, item.date, item.abstract, item.pages];
  return (
    fields.filter(Boolean).length +
    item.attachments.filter((entry) => entry.kind !== "link").length * 3 +
    item.annotations.length +
    item.collections.length
  );
}

function mostComplete(group: Item[]): Item {
  return [...group].sort((a, b) => completeness(b) - completeness(a))[0];
}

/** Items that are the same paper, and a button to make them one. */
export function DuplicatesView({
  groups,
  collections,
  busy,
  onMerge,
  onMergeAll,
}: {
  groups: Item[][];
  collections: Collection[];
  busy: boolean;
  onMerge: (keep: string, others: string[]) => void;
  /** Merges every group into its most complete item. */
  onMergeAll: (merges: { keep: string; others: string[] }[]) => void;
}) {
  if (!groups.length)
    return (
      <p className="reflib-empty-list reflib-muted">
        No duplicates: every paper is here once.
      </p>
    );
  return (
    <div className="reflib-duplicates-page">
      <div className="reflib-duplicates-all">
        <p>
          {groups.length === 1
            ? "One paper is here more than once."
            : `${groups.length} papers are here more than once.`}{" "}
          <span className="reflib-muted">
            Merging keeps the most complete copy, with every file, tag and comment. The
            other copies go to the trash.
          </span>
        </p>
        <button
          type="button"
          className="reflib-button reflib-primary"
          disabled={busy}
          onClick={() =>
            onMergeAll(
              groups.map((group) => {
                const keep = mostComplete(group).id;
                return {
                  keep,
                  others: group.map((item) => item.id).filter((id) => id !== keep),
                };
              }),
            )
          }
        >
          <Merge size={14} aria-hidden="true" />{" "}
          {busy ? "Merging…" : "Fix all duplicates"}
        </button>
      </div>
      <ul className="reflib-duplicates" aria-label="Duplicates">
        {groups.map((group) => (
          <DuplicateGroup
            key={group.map((item) => item.id).join()}
            group={group}
            collections={collections}
            busy={busy}
            onMerge={onMerge}
          />
        ))}
      </ul>
    </div>
  );
}

function DuplicateGroup({
  group,
  collections,
  busy,
  onMerge,
}: {
  group: Item[];
  collections: Collection[];
  busy: boolean;
  onMerge: (keep: string, others: string[]) => void;
}) {
  const best = mostComplete(group);
  const [keep, setKeep] = useState(best.id);
  return (
    <li className="reflib-card">
      <fieldset>
        <legend>{best.title}</legend>
        {group.map((item) => (
          <label key={item.id}>
            <input
              type="radio"
              name={`keep-${best.id}`}
              checked={keep === item.id}
              onChange={() => setKeep(item.id)}
            />
            <span>
              <span>
                {[creatorSummary(item), year(item), item.containerTitle]
                  .filter(Boolean)
                  .join(" · ") || item.title}
              </span>
              <span className="reflib-muted">
                {[
                  `Added ${dateTime(item.addedAt)}`,
                  item.attachments.length
                    ? `${item.attachments.length} ${item.attachments.length === 1 ? "file or link" : "files or links"}`
                    : "",
                  item.annotations.length ? `${item.annotations.length} comments` : "",
                  ...item.collections.map((id) => folderPath(collections, id)),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="reflib-add-actions">
        <button
          type="button"
          className="reflib-button reflib-primary"
          disabled={busy}
          onClick={() =>
            onMerge(
              keep,
              group.map((item) => item.id).filter((id) => id !== keep),
            )
          }
        >
          <Merge size={14} aria-hidden="true" /> Merge into the chosen one
        </button>
        <span className="reflib-muted">
          Tags, collections, files and comments of all are kept.
        </span>
      </div>
    </li>
  );
}
