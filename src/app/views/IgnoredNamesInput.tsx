import { useState } from "react";
import { parseProjectTreeIgnoredNamesText } from "../../features/settings/settings";

/** One name per line; the text stays as typed, so a new line can be started. */
export function IgnoredNamesInput({
  names,
  onChange,
}: {
  names: string[];
  onChange: (names: string[]) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <textarea
      className="settings-textarea project-tree-ignore-input"
      value={draft ?? names.join("\n")}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(parseProjectTreeIgnoredNamesText(event.target.value));
      }}
      onBlur={() => setDraft(null)}
      spellCheck={false}
      aria-label="Ignored project tree names"
    />
  );
}
