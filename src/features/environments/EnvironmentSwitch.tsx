import {
  BookOpenCheck,
  ChartNoAxesColumn,
  LibraryBig,
  SquarePen,
  type LucideIcon,
} from "lucide-react";
import {
  environmentIds,
  hasEnvironment,
  setEnvironment,
  useEnvironment,
  type Environment,
} from "./environment";
import "./environments.css";

const isMac = /mac/i.test(`${navigator.platform} ${navigator.userAgent}`);

export const environmentNames: Record<Environment, string> = {
  library: "Library",
  review: "Review",
  write: "Write",
  statistics: "Statistics",
};

const icons: Record<Environment, LucideIcon> = {
  library: LibraryBig,
  review: BookOpenCheck,
  write: SquarePen,
  statistics: ChartNoAxesColumn,
};

/** Top left: from the library to the reviews to the paper, and back. */
export function EnvironmentSwitch() {
  const active = useEnvironment();
  const shown = environmentIds.filter(hasEnvironment);
  return (
    <div
      className="environment-switch"
      role="group"
      aria-label="Library, Review, Write or Statistics"
      style={{ "--place": shown.indexOf(active) } as React.CSSProperties}
    >
      {shown.map((id) => {
        const Icon = icons[id];
        const number = environmentIds.indexOf(id) + 1;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active === id}
            aria-label={environmentNames[id]}
            title={`${environmentNames[id]} (${isMac ? "⌥⌘" : "Ctrl+Alt+"}${number})`}
            onClick={() => setEnvironment(id)}
          >
            <Icon size={16} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
