import { LoaderCircle, MessageCircle, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { dailyLook, refreshInterests, type Person } from "./dailyLook";
import { activeInterests, foundInterests } from "./interests";
import {
  breakChoices,
  changeWellbeing,
  paperCounts,
  wellbeingSettings,
  type WellbeingSettings,
} from "./wellbeingSettings";
import { howLong } from "./workClock";
import { LearnedRow } from "../needs/LearnedRow";
import "./wellbeing.css";

type Flag = {
  [K in keyof WellbeingSettings]: WellbeingSettings[K] extends boolean ? K : never;
}[keyof WellbeingSettings];

const hours = Array.from({ length: 24 }, (_, hour) => hour);
const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

function Switch({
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

export function WellbeingSettingsPage({
  person,
  onTalk,
}: {
  person: Person;
  /** Opens the assistant to say it in words. */
  onTalk?: () => void;
}) {
  const settings = wellbeingSettings.use();
  const found = foundInterests.use();
  const interests = activeInterests(settings, found);
  const [typed, setTyped] = useState("");
  const [looking, setLooking] = useState(false);
  const [said, setSaid] = useState("");

  const { orcid, papers } = person;
  useEffect(() => {
    void refreshInterests({ orcid, papers }).catch(() => undefined);
  }, [orcid, papers]);

  const add = () => {
    const interest = typed.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!interest) return;
    const is = (other: string) => other.toLowerCase() === interest.toLowerCase();
    changeWellbeing({
      interests: interests.some(is)
        ? settings.interests
        : [interest, ...settings.interests],
      notInterested: settings.notInterested.filter((other) => !is(other)),
      avoid: settings.avoid.filter((other) => !is(other)),
    });
    setTyped("");
  };
  const remove = (interest: string) => {
    const is = (other: string) => other.toLowerCase() === interest.toLowerCase();
    changeWellbeing({
      interests: settings.interests.filter((other) => !is(other)),
      notInterested: found.some(is)
        ? [...settings.notInterested, interest]
        : settings.notInterested,
    });
  };
  const look = async () => {
    setLooking(true);
    setSaid("");
    try {
      const count = await dailyLook(person, { force: true });
      setSaid(count ? `${count} new, under the bell` : "Nothing new worth your time");
    } catch {
      setSaid("Could not look. Try again later.");
    } finally {
      setLooking(false);
    }
  };

  return (
    <>
      <div className="settings-section-heading">
        <strong>You</strong>
      </div>
      <Switch name="Say hello" setting="greeting" />
      <Switch name="Remind me to take a break" setting="breaks">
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
      </Switch>
      <Switch name="Dark in the evening" setting="eveningDark">
        <select
          aria-label="Dark from"
          value={settings.eveningFrom}
          onChange={(event) =>
            changeWellbeing({ eveningFrom: Number(event.target.value) })
          }
        >
          {hours
            .filter((hour) => hour !== settings.morningFrom)
            .map((hour) => (
              <option key={hour} value={hour}>
                {clock(hour)}
              </option>
            ))}
        </select>
        <select
          aria-label="Light from"
          value={settings.morningFrom}
          onChange={(event) =>
            changeWellbeing({ morningFrom: Number(event.target.value) })
          }
        >
          {hours
            .filter((hour) => hour !== settings.eveningFrom)
            .map((hour) => (
              <option key={hour} value={hour}>
                {clock(hour)}
              </option>
            ))}
        </select>
      </Switch>

      <div className="settings-section-heading">
        <strong>News</strong>
        {onTalk ? (
          <button type="button" className="needs-talk" onClick={onTalk}>
            <MessageCircle size={14} aria-hidden="true" />
            Tell the AI what I need
          </button>
        ) : null}
      </div>
      <Switch name="New papers for me" setting="papers">
        <select
          aria-label="How many papers"
          value={settings.papersCount}
          onChange={(event) =>
            changeWellbeing({ papersCount: Number(event.target.value) })
          }
        >
          {paperCounts.map((count) => (
            <option key={count} value={count}>
              {count === 1 ? "the best one" : `at most ${count}`}
            </option>
          ))}
        </select>
        <select
          aria-label="How often"
          value={settings.papersEvery}
          onChange={(event) =>
            changeWellbeing({
              papersEvery: event.target.value === "week" ? "week" : "day",
            })
          }
        >
          <option value="day">a day</option>
          <option value="week">a week</option>
        </select>
      </Switch>
      {settings.papers ? (
        <div className="settings-row settings-row-stack">
          <span>
            <strong>My interests</strong>
            {interests.length ? null : (
              <small>Add your ORCID iD to your account, or a few words here.</small>
            )}
          </span>
          <ul className="interests">
            {interests.map((interest) => (
              <li key={interest}>
                {interest}
                <button
                  type="button"
                  aria-label={`Remove ${interest}`}
                  title="Remove"
                  onClick={() => remove(interest)}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            ))}
            <li className="interests-new">
              <input
                aria-label="Add an interest"
                placeholder="Add"
                value={typed}
                maxLength={80}
                onChange={(event) => setTyped(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  add();
                }}
              />
              <button
                type="button"
                aria-label="Add this interest"
                disabled={!typed.trim()}
                onClick={add}
              >
                <Plus size={13} aria-hidden="true" />
              </button>
            </li>
          </ul>
          {interests.length ? (
            <div className="interests-look">
              <button type="button" disabled={looking} onClick={() => void look()}>
                {looking ? (
                  <LoaderCircle className="spin" size={13} />
                ) : (
                  <RefreshCw size={13} aria-hidden="true" />
                )}
                Look now
              </button>
              <span role="status">{said}</span>
            </div>
          ) : null}
        </div>
      ) : null}
      {settings.papers && settings.avoid.length ? (
        <div className="settings-row settings-row-stack">
          <span>
            <strong>Never</strong>
          </span>
          <ul className="interests">
            {settings.avoid.map((subject) => (
              <li key={subject}>
                {subject}
                <button
                  type="button"
                  aria-label={`Allow ${subject} again`}
                  title="Allow again"
                  onClick={() =>
                    changeWellbeing({
                      avoid: settings.avoid.filter((other) => other !== subject),
                    })
                  }
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <LearnedRow />
      <Switch name="Citations of my papers" setting="citations" />
      <Switch name="Results of papers I reviewed" setting="reviews" />
      <p className="settings-hint compact wellbeing-hint">
        Sent to find news: your interests, your ORCID iD and names of conferences.
      </p>
    </>
  );
}
