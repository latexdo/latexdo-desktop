import { Link2 } from "lucide-react";
import { useMemo, useState } from "react";
import { checkClaims, collectClaims, type CheckedClaim } from "./claimCheck";
import { readCitedSource } from "./citedSource";
import {
  AiNotice,
  Badge,
  PlaceButton,
  TaskState,
  type PaperAgentsHost,
  type Tone,
  Intro,
} from "./panelParts";
import { textLimit, useAgentTask } from "./useAgentTask";

const verdicts: Record<CheckedClaim["verdict"], { label: string; tone: Tone }> = {
  contradicted: { label: "Paper says otherwise", tone: "bad" },
  partly: { label: "Only partly right", tone: "warn" },
  "not-found": { label: "Not found in the paper", tone: "warn" },
  unchecked: { label: "Not checked", tone: "quiet" },
  supported: { label: "Correct", tone: "good" },
};
const order = Object.keys(verdicts) as CheckedClaim["verdict"][];

export function ClaimsTab({
  host,
  onFindBetter,
}: {
  host: PaperAgentsHost;
  onFindBetter: (sentence: string) => void;
}) {
  const task = useAgentTask(host.aiConfig);
  const [results, setResults] = useState<CheckedClaim[] | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [complete, setComplete] = useState(false);
  const sorted = useMemo(
    () =>
      [...(results ?? [])].sort(
        (a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict),
      ),
    [results],
  );

  const start = () =>
    task.start(async (run, note) => {
      note("Reading your paper");
      setResults(null);
      setComplete(false);
      const claims = collectClaims(await host.readSource());
      if (!claims.length) throw new Error("No sentence with a citation was found.");
      const items =
        (await window.latexdo.library?.snapshot().catch(() => null))?.items ?? [];
      if (run.isStopped()) return;
      setResults([]);
      await checkClaims(claims, host.bibliography, {
        ...run,
        sourceLimit: textLimit(host.aiConfig),
        readSource: (entry) => readCitedSource(entry, items),
        onProgress: (done, total, title) => {
          if (run.isStopped()) return;
          setProgress({ done, total });
          note(
            `Reading cited paper ${Math.min(done + 1, total)} of ${total}: ${title}`,
          );
        },
        onChecked: (checked) => {
          if (!run.isStopped())
            setResults((current) => [...(current ?? []), ...checked]);
        },
      });
      if (!run.isStopped()) setComplete(true);
    });

  const count = (verdict: CheckedClaim["verdict"]) =>
    sorted.filter((claim) => claim.verdict === verdict).length;

  return (
    <>
      <Intro icon={Link2} title="Check your citations">
        Do the papers you cite really say what you write? LatexDo reads your library
        first, then open copies, then abstracts.
      </Intro>
      <AiNotice host={host} />
      <div className="paper-agents-actions">
        <button
          type="button"
          className="paper-agents-primary"
          disabled={task.running || Boolean(host.aiProblem)}
          onClick={() => void start()}
        >
          {results ? "Check Again" : "Check Citations"}
        </button>
      </div>
      <TaskState task={task} />
      {results && !task.running && !complete ? (
        <p>
          Stopped after {progress.done} of {progress.total} cited papers.
        </p>
      ) : null}
      {sorted.length ? (
        <>
          <p className="paper-agents-summary">
            {order.filter(count).map((verdict) => (
              <Badge key={verdict} tone={verdicts[verdict].tone}>
                {count(verdict)} {verdicts[verdict].label.toLowerCase()}
              </Badge>
            ))}
          </p>
          <ul className="paper-agents-list">
            {sorted.map((claim) => (
              <li key={claim.id}>
                <div className="paper-agents-row">
                  <Badge tone={verdicts[claim.verdict].tone}>
                    {verdicts[claim.verdict].label}
                  </Badge>
                  <code>{claim.key}</code>
                  {claim.coverage === "abstract" ? <small>abstract only</small> : null}
                </div>
                <p>{claim.text}</p>
                {claim.explanation ? <p>{claim.explanation}</p> : null}
                {claim.quote ? (
                  <blockquote>
                    {claim.quote}
                    <cite>From {claim.origin}</cite>
                  </blockquote>
                ) : null}
                {claim.suggestion ? (
                  <p>
                    <strong>Suggested:</strong> {claim.suggestion}
                  </p>
                ) : null}
                <div className="paper-agents-actions">
                  <PlaceButton host={host} file={claim.file} line={claim.line} />
                  {claim.verdict !== "supported" && claim.verdict !== "unchecked" ? (
                    <button type="button" onClick={() => onFindBetter(claim.text)}>
                      Find a Better Reference
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          <small>
            An assistant can be wrong. Read the quoted passage before you change a
            sentence.
          </small>
        </>
      ) : null}
    </>
  );
}
