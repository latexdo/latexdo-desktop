import {
  BookOpenCheck,
  ChartNoAxesColumn,
  LibraryBig,
  SquarePen,
  Shapes,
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
  tools: "Tools",
  statistics: "Statistics",
};

const icons: Record<Environment, LucideIcon> = {
  library: LibraryBig,
  review: BookOpenCheck,
  write: SquarePen,
  tools: Shapes,
  statistics: ChartNoAxesColumn,
};

/** Top left: from one environment to another. */
export function EnvironmentSwitch() {
  const active = useEnvironment();
  const shown = environmentIds.filter(hasEnvironment);
  return (
    <div
      className="environment-switch"
      role="group"
      aria-label="Environments"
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
