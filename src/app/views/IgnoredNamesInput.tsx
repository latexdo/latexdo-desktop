import { useState } from "react";
import { Plus, X } from "lucide-react";
import { parseProjectTreeIgnoredNamesText } from "../../features/settings/settings";
import "../../features/wellbeing/wellbeing.css";

/** The names that the project tree leaves out, each one taken away with a click. */
export function IgnoredNamesInput({
  names,
  onChange,
}: {
  names: string[];
  onChange: (names: string[]) => void;
}) {
  const [typed, setTyped] = useState("");
  const typedNames = parseProjectTreeIgnoredNamesText(typed);
  const add = () => {
    if (!typedNames.length) return;
    onChange(parseProjectTreeIgnoredNamesText([...names, ...typedNames].join("\n")));
    setTyped("");
  };
  return (
    <ul className="interests">
      {names.map((name) => (
        <li key={name}>
          {name}
          <button
            type="button"
            aria-label={`Show ${name} again`}
            title="Show again"
            onClick={() => onChange(names.filter((other) => other !== name))}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </li>
      ))}
      <li className="interests-new">
        <input
          aria-label="Hide a name in the project tree"
          placeholder="Add"
          value={typed}
          spellCheck={false}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            add();
          }}
        />
        <button
          type="button"
          aria-label="Hide this name"
          disabled={!typedNames.length}
          onClick={add}
        >
          <Plus size={13} aria-hidden="true" />
        </button>
      </li>
    </ul>
  );
}
