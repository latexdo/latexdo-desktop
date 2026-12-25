import { Database } from "lucide-react";
import { useState } from "react";
import type { LinkReport } from "../../../electron/paperTools";
import {
  artifactVerdict,
  findArtifacts,
  type ArtifactLink,
  type ArtifactPromise,
} from "./artifactLinks";
import {
  Badge,
  PlaceButton,
  TaskState,
  WebLink,
  type PaperAgentsHost,
  type Tone,
  Intro,
} from "./panelParts";
import { useAgentTask } from "./useAgentTask";

const states: Record<LinkReport["state"], { label: string; tone: Tone }> = {
  ok: { label: "Available", tone: "good" },
  missing: { label: "Not available", tone: "bad" },
  empty: { label: "Empty", tone: "bad" },
  unknown: { label: "Could not check", tone: "warn" },
};
const maxLinks = 30;

export function ArtifactsTab({ host }: { host: PaperAgentsHost }) {
  const task = useAgentTask(host.aiConfig);
  const [result, setResult] = useState<{
    links: ArtifactLink[];
    reports: LinkReport[];
    promises: ArtifactPromise[];
    left: number;
  } | null>(null);

  const start = () =>
    task.start(async (run, note) => {
      setResult(null);
      note("Opening the links in your paper");
      const { links, promises } = findArtifacts(await host.readSource());
      const checked = links.slice(0, maxLinks);
      const reports = checked.length
        ? await window.latexdo.checkArtifactLinks(checked.map(({ url }) => url))
        : [];
      if (!run.isStopped())
        setResult({
          links: checked,
          reports,
          promises,
          left: links.length - checked.length,
        });
    });

  return (
    <>
      <Intro icon={Database} title="Test your data and code">
        Opens every link in your paper and looks for what a reader needs: files, a
        README, a license, a permanent archive.
      </Intro>
      <div className="paper-agents-actions">
        <button
          type="button"
          className="paper-agents-primary"
          disabled={task.running}
          onClick={() => void start()}
        >
          {result ? "Check Again" : "Check Links"}
        </button>
        <button type="button" onClick={host.runExperiment}>
          Run the Code…
        </button>
      </div>
      <small className="paper-agents-note">
        This shows what is available, not that it works. Run the Code builds it in
        Docker and compares its results with the paper.
      </small>
      <TaskState task={task} />
      {result ? (
        <>
          <p role="status">
            {result.reports.length
              ? artifactVerdict(result.reports)
              : "The paper links to no data or code."}
            {result.left ? ` ${result.left} more links were not checked.` : ""}
          </p>
          <ul className="paper-agents-list">
            {result.promises.map((promise) => (
              <li key={`${promise.file}:${promise.line}:${promise.text}`}>
                <div className="paper-agents-row">
                  <Badge tone="warn">Only a promise</Badge>
                </div>
                <p>“{promise.text}”</p>
                <p>{promise.message}</p>
                <div className="paper-agents-actions">
                  <PlaceButton host={host} file={promise.file} line={promise.line} />
                </div>
              </li>
            ))}
            {result.reports.map((report, index) => {
              const link = result.links[index]!;
              return (
                <li key={link.url}>
                  <div className="paper-agents-row">
                    <Badge tone={states[report.state].tone}>
                      {states[report.state].label}
                    </Badge>
                    <WebLink url={link.url}>
                      {link.url.replace(/^https?:\/\/(?:www\.)?/, "")}
                    </WebLink>
                  </div>
                  <p>{report.summary}</p>
                  {report.found.length ? (
                    <small>Found: {report.found.join(", ")}</small>
                  ) : null}
                  {/* What someone else's repository lacks is not the author's to fix. */}
                  {link.own && report.problems.length ? (
                    <ul>
                      {report.problems.map((problem) => (
                        <li key={problem}>{problem}</li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="paper-agents-actions">
                    <PlaceButton host={host} file={link.file} line={link.line} />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </>
  );
}
