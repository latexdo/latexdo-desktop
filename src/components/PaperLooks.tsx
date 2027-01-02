import { Compass, List, Waypoints, type LucideIcon } from "lucide-react";

export type PaperLook = "list" | "graph" | "discover";

const looks: { id: PaperLook; label: string; title: string; icon: LucideIcon }[] = [
  { id: "list", label: "List", title: "The papers in a table", icon: List },
  {
    id: "graph",
    label: "Graph",
    title: "How these papers are connected",
    icon: Waypoints,
  },
  {
    id: "discover",
    label: "Discover",
    title: "Find related papers online",
    icon: Compass,
  },
];

/** The same papers in another way: always the same buttons, in the same place. */
export function PaperLooks({
  shown,
  onShow,
  withList = true,
}: {
  shown: PaperLook;
  onShow: (look: PaperLook) => void;
  withList?: boolean;
}) {
  return (
    <div
      className="reflib-looks"
      data-tour-id="library-looks"
      role="group"
      aria-label="Show as"
    >
      {looks
        .filter(({ id }) => withList || id !== "list")
        .map(({ id, label, title, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={shown === id}
            title={title}
            onClick={() => {
              if (shown !== id) onShow(id);
            }}
          >
            <Icon size={14} aria-hidden="true" /> {label}
          </button>
        ))}
    </div>
  );
}
