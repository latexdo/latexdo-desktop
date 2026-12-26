import { EveningClock } from "./EveningClock";
import { SettingSwitch } from "./SettingSwitch";
import { breakChoices, changeWellbeing, wellbeingSettings } from "./wellbeingSettings";
import { howLong } from "./workClock";
import "./wellbeing.css";

export function WellbeingSettingsPage() {
  const settings = wellbeingSettings.use();
  return (
    <>
      <SettingSwitch name="Say hello" setting="greeting" />
      <SettingSwitch name="Remind me to take a break" setting="breaks">
        <select
          aria-label="After how much work"
          value={settings.breakAfter}
          onChange={(event) =>
            changeWellbeing({ breakAfter: Number(event.target.value) })
          }
        >
          {breakChoices.map((minutes) => (
            <option key={minutes} value={minutes}>
              after {howLong(minutes * 60_000)}
            </option>
          ))}
        </select>
      </SettingSwitch>
      <SettingSwitch name="Dark in the evening" setting="eveningDark" />
      {settings.eveningDark ? <EveningClock /> : null}
    </>
  );
}
