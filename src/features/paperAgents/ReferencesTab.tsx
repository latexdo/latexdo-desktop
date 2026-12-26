import { Compass } from "lucide-react";
import { useEffect, useState } from "react";
import { mergeOnlinePapers } from "../citations/citationAssistant";
import { searchCrossref, searchOpenAlex } from "../scholarly/scholarlyClient";
import {
  AiNotice,
  TaskState,
  WebLink,
  type PaperAgentsHost,
  Intro,
} from "./panelParts";
import { findReferences, type SuggestedReference } from "./referenceFinder";
import { useAgentTask } from "./useAgentTask";

async function search(query: string) {
  const results = await Promise.allSettled([
    searchOpenAlex(query, { perProviderLimit: 10 }),
    searchCrossref(query, { perProviderLimit: 6 }),
  ]);
  const found = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  if (!found.length) throw new Error("No scholarly index answered.");
  return mergeOnlinePapers(found, 14);
}

export function ReferencesTab({
  host,
  wish,
}: {
  host: PaperAgentsHost;
  /** A sentence that needs a better reference. */
  wish: string;
}) {
  const task = useAgentTask(host.aiConfig);
  const [focus, setFocus] = useState(wish);
  const [found, setFound] = useState<SuggestedReference[] | null>(null);
  const [added, setAdded] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (wish) setFocus(wish);
  }, [wish]);

  const start = () =>
    task.start(async (run, note) => {
      setFound(null);
      const references = await findReferences(
        await host.readSource(),
        host.bibliography,
        focus,
        {
          ...run,
          search,
          onProgress: note,
          thisYear: new Date().getFullYear(),
        },
      );
      if (!run.isStopped()) setFound(references);
    });

  const add = async ({ paper }: SuggestedReference) => {
    // One at a time: each needs a key the last one did not take.
    setAdding(true);
    try {
      const key = await host.addReference(paper);
      if (key) setAdded((current) => ({ ...current, [paper.title]: key }));
      else task.setError("The reference could not be added to your bibliography.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <>
      <Intro icon={Compass} title="Find missing papers">
        Related papers you do not cite yet. Every result is a real record from OpenAlex
        or Crossref.
      </Intro>
      <div className="paper-agents-fields">
        <label htmlFor="paper-agents-focus">Look for something in particular</label>
        <textarea
          id="paper-agents-focus"
          rows={3}
          value={focus}
          placeholder="Optional: a topic, or a sentence that needs a reference"
          onChange={(event) => setFocus(event.target.value)}
        />
      </div>
      <AiNotice host={host} />
      <div className="paper-agents-actions">
        <button
          type="button"
          className="paper-agents-primary"
          disabled={task.running || Boolean(host.aiProblem)}
          onClick={() => void start()}
        >
          Find References
        </button>
      </div>
      <TaskState task={task} />
      {found && !found.length ? <p>Nothing relevant was found that you miss.</p> : null}
      {found?.length ? (
        <ul className="paper-agents-list">
          {found.map((reference) => {
            const { paper, why, where } = reference;
            return (
              <li key={`${paper.doi ?? ""}${paper.title}`}>
                <p>
                  <strong>{paper.title}</strong>
                </p>
                <small>
                  {[
                    paper.authors.slice(0, 3).join(", ") +
                      (paper.authors.length > 3 ? " et al." : ""),
                    paper.year,
                    paper.venue,
                    paper.citationCount ? `cited ${paper.citationCount} times` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                {why ? <p>{why}</p> : null}
                {where ? <small>Fits in: {where}</small> : null}
                <div className="paper-agents-actions">
                  {added[paper.title] ? (
                    <span>
                      Added as <code>{added[paper.title]}</code>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={adding}
                      onClick={() => void add(reference)}
                    >
                      Add to Bibliography
                    </button>
                  )}
                  {paper.url ? <WebLink url={paper.url}>Open</WebLink> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}
