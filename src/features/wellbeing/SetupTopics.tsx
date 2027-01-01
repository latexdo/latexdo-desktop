import { LoaderCircle, Newspaper, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AuthorMatch } from "../../../electron/library/types";
import { sameTopic, topicsOf, type AboutYou } from "./aboutYou";
import { findInterests } from "./interests";
import { fetchAuthorPapers, type OwnPaper } from "./ownPapers";
import "./wellbeing.css";

/** The news asks about six topics at most: one place is left for their own. */
const mostTopics = 5;

/**
 * Why the name matters: it leads to their papers, and those to the topics of the
 * news. The name is sent only when they ask, and they say which person they are.
 */
export function SetupTopics({
  name,
  about,
  onChange,
  onPerson,
  onPapers,
}: {
  name: string;
  about: AboutYou;
  onChange: (change: (about: AboutYou) => AboutYou) => void;
  onPerson: (person: AuthorMatch) => void;
  onPapers: (papers: OwnPaper[]) => void;
}) {
  const [people, setPeople] = useState<AuthorMatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [typed, setTyped] = useState("");
  // An answer for a name that was changed since, or a page that was left.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const library =
    window.latexdo?.runtime === "browser" ? undefined : window.latexdo?.library;
  const topics = topicsOf(about);
  // One word is a nickname more often than an author.
  const fullName = name.trim().split(/\s+/).length > 1;

  const look = async () => {
    if (!library) return;
    setBusy(true);
    setSaid("");
    try {
      const { matches } = await library.findAuthors(name);
      if (!here.current) return;
      setPeople(matches);
      if (!matches.length)
        setSaid("No papers under this name. Check the spelling, or add topics.");
    } catch {
      if (here.current) setSaid("Could not look. Try again, or add topics.");
    } finally {
      if (here.current) setBusy(false);
    }
  };

  const choose = async (person: AuthorMatch) => {
    setPeople(null);
    setBusy(true);
    setSaid("");
    onPerson(person);
    onChange((current) => ({ ...current, person, found: [], removed: [] }));
    const papers = await fetchAuthorPapers(person).catch(() => []);
    if (!here.current) return;
    const fromTitles = findInterests(
      papers.map(({ title }) => ({ title, own: true })),
      mostTopics,
    );
    const found = fromTitles.length ? fromTitles : person.topics;
    if (papers.length) onPapers(papers);
    onChange((current) => ({ ...current, found }));
    if (!found.length) setSaid("No topics found. Add a few.");
    setBusy(false);
  };

  const add = () => {
    const topic = typed.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!topic) return;
    onChange((current) => ({
      ...current,
      typed: topicsOf(current).some((other) => sameTopic(other, topic))
        ? current.typed
        : [...current.typed, topic],
      removed: current.removed.filter((other) => !sameTopic(other, topic)),
    }));
    setTyped("");
  };

  const remove = (topic: string) =>
    onChange((current) => {
      const others = (list: string[]) =>
        list.filter((other) => !sameTopic(other, topic));
      const wasFound = others(current.found).length < current.found.length;
      return {
        ...current,
        found: others(current.found),
        typed: others(current.typed),
        removed: wasFound ? [...current.removed, topic] : current.removed,
      };
    });

  return (
    <section className="setup-topics" aria-label="News about your work">
      <div className="setup-topics-head">
        <Newspaper size={22} strokeWidth={1.7} aria-hidden="true" />
        <span>
          <strong>News about your work</strong>
          <small>
            {library
              ? "Spell your name as on your papers, to find your topics."
              : "Add the topics you work on."}
          </small>
        </span>
        {library && !about.person ? (
          <button
            type="button"
            className="setup-link"
            disabled={!fullName || busy}
            title={fullName ? undefined : "Type your first and last name"}
            onClick={() => void look()}
          >
            Find my topics
          </button>
        ) : null}
      </div>
      {people?.length ? (
        <>
          <strong className="setup-topics-which">Which one is you?</strong>
          <ul
            className="setup-people"
            ref={(list) => list?.scrollIntoView?.({ block: "center" })}
          >
            {people.map((person) => (
              <li key={person.id || person.orcid}>
                <button type="button" onClick={() => void choose(person)}>
                  <strong>{person.name}</strong>
                  <small>
                    {[
                      person.institution,
                      person.topics[0],
                      person.papers === null
                        ? ""
                        : `${person.papers} ${person.papers === 1 ? "paper" : "papers"}`,
                    ]
                      .filter(Boolean)
                      .join(" · ") || person.orcid}
                  </small>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="setup-link" onClick={() => setPeople(null)}>
            None of them
          </button>
        </>
      ) : (
        <ul className="interests">
          {topics.map((topic) => (
            <li key={topic}>
              {topic}
              <button
                type="button"
                aria-label={`Remove ${topic}`}
                title="Remove"
                onClick={() => remove(topic)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
          <li className="interests-new">
            <input
              aria-label="Add a topic"
              placeholder="Add a topic"
              value={typed}
              maxLength={80}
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
              aria-label="Add this topic"
              disabled={!typed.trim()}
              onClick={add}
            >
              <Plus size={13} aria-hidden="true" />
            </button>
          </li>
        </ul>
      )}
      <small className="setup-topics-note" role="status">
        {busy ? (
          <>
            <LoaderCircle className="spin" size={12} aria-hidden="true" /> Looking…
          </>
        ) : (
          said ||
          (library && !about.person
            ? "Find sends your name to OpenAlex and ORCID."
            : "")
        )}
      </small>
    </section>
  );
}
