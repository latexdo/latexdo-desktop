import {
  accessibilityOptionsIn,
  type AccessibilityGroup,
  type AccessibilityKey,
  type AccessibilitySettings,
} from "./accessibility";

/** The switches of one group: the same in setup and in Settings. */
export function AccessibilityOptions({
  group,
  settings,
  onChange,
  className = "settings-row settings-toggle",
}: {
  group: AccessibilityGroup;
  settings: AccessibilitySettings;
  onChange: (key: AccessibilityKey, on: boolean) => void;
  className?: string;
}) {
  return (
    <>
      {accessibilityOptionsIn(group).map(({ key, label, description }) => (
        <label key={key} className={className}>
          <span>
            <strong>{label}</strong>
            <small>{description}</small>
          </span>
          <input
            type="checkbox"
            checked={settings[key]}
            onChange={(event) => onChange(key, event.target.checked)}
          />
        </label>
      ))}
    </>
  );
}
