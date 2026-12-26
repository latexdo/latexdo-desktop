import { LoaderCircle, MessageCircle, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { LearnedRow } from "../needs/LearnedRow";
import { dailyLook, refreshInterests, type Person } from "./dailyLook";
import { activeInterests, foundInterests } from "./interests";
import { SettingSwitch } from "./SettingSwitch";
import { changeWellbeing, paperCounts, wellbeingSettings } from "./wellbeingSettings";
import "./wellbeing.css";

/** What LatexDo looks for on someone's behalf, and how often. */
export function NewsSettingsPage({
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
      <SettingSwitch name="New papers for me" setting="papers">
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
      </SettingSwitch>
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
      <SettingSwitch name="Citations of my papers" setting="citations" />
      <SettingSwitch name="Results of papers I reviewed" setting="reviews" />
      {onTalk ? (
        <button type="button" className="needs-talk news-talk" onClick={onTalk}>
          <MessageCircle size={14} aria-hidden="true" />
          Tell the AI what I need
        </button>
      ) : null}
      <p className="settings-hint compact wellbeing-hint">
        Sent to find news: your interests, your ORCID iD and names of conferences.
      </p>
    </>
  );
}
