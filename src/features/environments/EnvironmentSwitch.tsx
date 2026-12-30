import type { CSSProperties } from "react";
import {
  environmentIds,
  hasEnvironment,
  setEnvironment,
  useEnvironment,
} from "./environment";
import {
  environmentHints,
  environmentIcons,
  environmentNames,
} from "./environmentLooks";
import { EnvironmentPicture } from "./EnvironmentPicture";
import "./environments.css";

const isMac = /mac/i.test(`${navigator.platform} ${navigator.userAgent}`);

/** Top left: from one environment to another. */
export function EnvironmentSwitch() {
  const active = useEnvironment();
  const shown = environmentIds.filter(hasEnvironment);
  return (
    <div
      className="environment-switch"
      role="group"
      aria-label="Environments"
      style={
        { "--place": shown.indexOf(active), "--places": shown.length } as CSSProperties
      }
    >
      {shown.map((id) => {
        const Icon = environmentIcons[id];
        const number = environmentIds.indexOf(id) + 1;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active === id}
            aria-label={environmentNames[id]}
            onClick={() => setEnvironment(id)}
          >
            <Icon size={15} aria-hidden="true" />
            <span className="environment-name">{environmentNames[id]}</span>
            {/* A look inside, before going there. */}
            <span className="environment-look" aria-hidden="true">
              <EnvironmentPicture of={id} />
              <span>
                <strong>{environmentNames[id]}</strong>
                <kbd>{`${isMac ? "⌥⌘" : "Ctrl+Alt+"}${number}`}</kbd>
                <small>{environmentHints[id]}</small>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
