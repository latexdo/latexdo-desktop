import {
  accessibilityOptionsIn,
  type AccessibilityGroup,
  type AccessibilityKey,
  type AccessibilitySettings,
} from "./accessibility";

/** The switches of one group, in Settings. */
export function AccessibilityOptions({
  group,
  settings,
  onChange,
}: {
  group: AccessibilityGroup;
  settings: AccessibilitySettings;
  onChange: (key: AccessibilityKey, on: boolean) => void;
}) {
  return (
    <>
      {accessibilityOptionsIn(group).map(({ key, label, description }) => (
        <label key={key} className="settings-row settings-toggle">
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
