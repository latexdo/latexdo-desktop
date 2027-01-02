import {
  Check,
  ChevronRight,
  LoaderCircle,
  Newspaper,
  Plus,
  UserRoundSearch,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AuthorMatch } from "../../../electron/library/types";
import { Sheet } from "../../components/Sheet";
import { mostKeywords, readWork, sameWords, type AboutYou } from "./aboutYou";
import "./FindYourWork.css";

type Stage = "looking" | "who" | "reading" | "choose";

/** Ready to go for someone who only wants to press Done. */
const chosenAtFirst = 4;

/** The library of this computer finds people by name; a browser has none. */
export const canFindPeople = () =>
  window.latexdo?.runtime !== "browser" &&
  typeof window.latexdo?.library?.findAuthors === "function";

/**
 * Opens over the setup once someone gave their name: finds them, reads what they
 * wrote, and lets them choose what their news will be about.
 */
export function FindYourWork({
  name,
  before,
  onDone,
  onSkip,
  onClose,
}: {
  name: string;
  /** What was chosen the last time this was open. */
  before: AboutYou | null;
  onDone: (about: AboutYou) => void;
  onSkip: () => void;
  /** Back to the name. */
  onClose: () => void;
}) {
  const [stage, setStage] = useState<Stage>(before ? "choose" : "looking");
  const [people, setPeople] = useState<AuthorMatch[]>([]);
  const [about, setAbout] = useState<AboutYou>(
    before ?? { person: null, papers: [], suggested: [], chosen: [] },
  );
  const [failed, setFailed] = useState(false);
  const [typed, setTyped] = useState("");
  const here = useRef(true);
  const started = useRef(Boolean(before));

  const choose = async (person: AuthorMatch) => {
    setStage("reading");
    const work = await readWork(person).catch(() => ({
      papers: [],
      suggested: person.topics,
    }));
    if (!here.current) return;
    setAbout({ person, ...work, chosen: work.suggested.slice(0, chosenAtFirst) });
    setStage("choose");
  };

  const look = async () => {
    setStage("looking");
    setFailed(false);
    setAbout({ person: null, papers: [], suggested: [], chosen: [] });
    try {
      const { matches, more } = await window.latexdo.library.findAuthors(name);
      if (!here.current) return;
      setPeople(matches);
      // One person with this name and papers: no need to ask. They can object.
      if (matches.length === 1 && !more && matches[0].papers)
        return await choose(matches[0]);
      setStage(matches.length ? "who" : "choose");
    } catch {
      if (!here.current) return;
      setFailed(true);
      setStage("choose");
    }
  };

  useEffect(() => {
    here.current = true;
    if (!started.current) {
      started.current = true;
      void look();
    }
    return () => {
      here.current = false;
    };
    // Once: another name opens another sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notMe = () => {
    if (!people.length) return void look();
    setAbout({ person: null, papers: [], suggested: [], chosen: [] });
    setStage("who");
  };

  const { person, suggested, chosen } = about;
  const isChosen = (word: string) => chosen.some((other) => sameWords(other, word));
  const full = chosen.length >= mostKeywords;
  const words = [...suggested, ...chosen.filter((word) => !suggested.includes(word))];
  const toggle = (word: string) =>
    setAbout((current) => ({
      ...current,
      chosen: isChosen(word)
        ? current.chosen.filter((other) => !sameWords(other, word))
        : [...current.chosen, word],
    }));
  const withTyped = (): AboutYou => {
    const text = typed.replace(/\s+/g, " ").trim();
    if (!text || full) return about;
    const word = suggested.find((other) => sameWords(other, text)) ?? text;
    return isChosen(word) ? about : { ...about, chosen: [...chosen, word] };
  };
  const add = () => {
    setAbout(withTyped());
    setTyped("");
  };

  const busy = stage === "looking" || stage === "reading";
  const [title, subtitle] = {
    looking: ["Looking for your work", "On OpenAlex and ORCID"],
    reading: ["Reading your papers", "To see what you work on"],
    who: ["Which one is you?", "Several people have this name."],
    choose: [
      "What do you work on?",
      suggested.length
        ? `Found in your papers. Choose up to ${mostKeywords} for your news.`
        : failed
          ? "We could not look right now. Add a few words for your news."
          : person
            ? "Add a few words for your news."
            : `No papers by ${name} yet. Add a few words for your news.`,
    ],
  }[stage];
  const Icon = stage === "choose" ? Newspaper : UserRoundSearch;

  return (
    <Sheet
      className="find-work"
      title={title}
      subtitle={<span role="status">{subtitle}</span>}
      picture={<Icon size={52} strokeWidth={1.3} aria-hidden="true" />}
      onClose={onClose}
      footer={
        <>
          {stage === "choose" ? (
            <button
              type="button"
              className="sheet-main"
              onClick={() => onDone(withTyped())}
            >
              Done
            </button>
          ) : null}
          {stage === "who" ? (
            <button
              type="button"
              className="sheet-link"
              onClick={() => {
                setPeople([]);
                setStage("choose");
              }}
            >
              None of these
            </button>
          ) : (
            <button type="button" className="sheet-link" onClick={onSkip}>
              Not now
            </button>
          )}
        </>
      }
    >
      {busy ? <LoaderCircle className="spin find-work-busy" size={26} /> : null}
      {stage === "who" ? (
        <ul className="sheet-rows">
          {people.map((match) => (
            <li key={match.id || match.orcid}>
              <button
                type="button"
                className="sheet-row"
                onClick={() => void choose(match)}
              >
                <span className="sheet-row-text">
                  <strong>{match.name}</strong>
                  <small>
                    {[
                      match.institution,
                      match.papers
                        ? `${match.papers} ${match.papers === 1 ? "paper" : "papers"}`
                        : "",
                      match.topics[0],
                    ]
                      .filter(Boolean)
                      .join(" · ") || match.orcid}
                  </small>
                </span>
                <ChevronRight className="sheet-chevron" size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {stage === "choose" ? (
        <>
          <div className="find-work-words" role="group" aria-label="Keywords">
            {words.map((word) => (
              <button
                key={word}
                type="button"
                aria-pressed={isChosen(word)}
                disabled={full && !isChosen(word)}
                onClick={() => toggle(word)}
              >
                {isChosen(word) ? (
                  <Check size={14} strokeWidth={2.4} aria-hidden="true" />
                ) : (
                  <Plus size={14} aria-hidden="true" />
                )}
                {word}
              </button>
            ))}
            <input
              aria-label="Add your own"
              placeholder="Add your own"
              autoFocus={!suggested.length}
              value={typed}
              maxLength={80}
              disabled={full}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                add();
              }}
            />
          </div>
          {person ? (
            <p className="find-work-person">
              {[person.name, person.institution].filter(Boolean).join(" · ")}
              <button type="button" className="sheet-link" onClick={notMe}>
                Not you?
              </button>
            </p>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}
