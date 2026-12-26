import type { ReactNode } from "react";
import {
  changeWellbeing,
  wellbeingSettings,
  type WellbeingSettings,
} from "./wellbeingSettings";

type Flag = {
  [K in keyof WellbeingSettings]: WellbeingSettings[K] extends boolean ? K : never;
}[keyof WellbeingSettings];

/** One choice, with what belongs to it while it is on. */
export function SettingSwitch({
  name,
  note,
  setting,
  children,
}: {
  name: string;
  note?: string;
  setting: Flag;
  children?: ReactNode;
}) {
  const settings = wellbeingSettings.use();
  return (
    <div className="settings-row settings-toggle wellbeing-row">
      <span>
        <strong>{name}</strong>
        {note ? <small>{note}</small> : null}
      </span>
      {settings[setting] ? children : null}
      <input
        type="checkbox"
        aria-label={name}
        checked={settings[setting]}
        onChange={(event) => changeWellbeing({ [setting]: event.target.checked })}
      />
    </div>
  );
}
