import { Children, Fragment, isValidElement, useState, type ReactNode } from "react";
import { TipBeside } from "./hoverTip";

type ActivityProps = {
  title: string;
  "aria-label"?: string;
  "aria-pressed"?: boolean;
};

const storageKey = "latexdo.activity-order.v1";

/**
 * The left toolbar's buttons, in the person's own order. `dividerBefore` names
 * the first button that opens a workspace: a line sets those apart from the
 * side panels above, and reordering stays within each group.
 */
export function ActivityItems({
  children,
  dividerBefore,
}: {
  children: ReactNode;
  dividerBefore?: string;
}) {
  const [order, setOrder] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      return Array.isArray(saved)
        ? saved.filter((id): id is string => typeof id === "string")
        : [];
    } catch {
      return [];
    }
  });
  const [dragged, setDragged] = useState<string | null>(null);
  const items = Children.toArray(children).filter(isValidElement<ActivityProps>);
  const ids = [...new Set([...order, ...items.map((item) => item.props.title)])];
  const boundary = items.findIndex((item) => item.props.title === dividerBefore);
  const second = new Set(
    boundary < 0 ? [] : items.slice(boundary).map((item) => item.props.title),
  );
  const sorted = [...items].sort(
    (a, b) =>
      Number(second.has(a.props.title)) - Number(second.has(b.props.title)) ||
      ids.indexOf(a.props.title) - ids.indexOf(b.props.title),
  );
  const dividerAt = sorted.length - second.size;
  const move = (from: string, to: string) => {
    if (from === to || second.has(from) !== second.has(to)) return;
    const next = ids.filter((id) => id !== from);
    next.splice(ids.indexOf(to), 0, from);
    setOrder(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Session order still works. */
    }
  };
  return (
    <div className="activity-items">
      {sorted.map((item, index) => (
        <Fragment key={item.props.title}>
          {index > 0 && index === dividerAt ? (
            <span className="activity-divider" role="separator" />
          ) : null}
          <div
            draggable
            className={dragged === item.props.title ? "activity-dragging" : ""}
            onDragStart={(event) => {
              setDragged(item.props.title);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", item.props.title);
            }}
            onDragEnd={() => setDragged(null)}
            onDragOver={(event) => {
              if (dragged && second.has(dragged) === second.has(item.props.title)) {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (dragged) move(dragged, item.props.title);
              setDragged(null);
            }}
            onKeyDown={(event) => {
              if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key))
                return;
              const target = sorted[index + (event.key === "ArrowUp" ? -1 : 1)];
              if (!target) return;
              event.preventDefault();
              // Moving down means inserting the next item before the focused item.
              if (event.key === "ArrowDown") move(target.props.title, item.props.title);
              else move(item.props.title, target.props.title);
            }}
          >
            <TipBeside
              hint={
                item.props["aria-pressed"]
                  ? "Click again to hide its panel"
                  : "Drag to reorder, or Alt+Up/Down"
              }
            >
              {item}
            </TipBeside>
          </div>
        </Fragment>
      ))}
    </div>
  );
}
