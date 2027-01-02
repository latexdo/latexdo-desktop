import { Ruler } from "lucide-react";
import { useState } from "react";
import {
  AiNotice,
  Badge,
  loadForm,
  PlaceButton,
  saveForm,
  TaskState,
  type PaperAgentsHost,
  type Tone,
  Intro,
} from "./panelParts";
import { readPdfText } from "./pdfText";
import {
  checkSubmission,
  emptyRules,
  extractRules,
  identityTerms,
  judgeOtherRules,
  type SubmissionFinding,
  type SubmissionRules,
} from "./submissionRules";
import { errorText, textLimit, useAgentTask } from "./useAgentTask";

const states: Record<SubmissionFinding["state"], { label: string; tone: Tone }> = {
  problem: { label: "Fix", tone: "bad" },
  look: { label: "Look", tone: "warn" },
  ok: { label: "OK", tone: "good" },
};
const order: SubmissionFinding["state"][] = ["problem", "look", "ok"];

interface Form {
  address: string;
  track: string;
  names: string;
  rules: SubmissionRules | null;
}

const number = (value: string) => {
  const parsed = Math.floor(Number(value));
  return parsed > 0 ? parsed : null;
};

export function SubmissionTab({ host }: { host: PaperAgentsHost }) {
  const task = useAgentTask(host.aiConfig);
  const [form, setForm] = useState<Form>(() =>
    loadForm("submission", host.projectId, {
      address: "",
      track: "",
      names: host.knownNames,
      rules: null,
    }),
  );
  const [pasted, setPasted] = useState("");
  const [findings, setFindings] = useState<SubmissionFinding[] | null>(null);
  const change = (changes: Partial<Form>) => {
    const next = { ...form, ...changes };
    setForm(next);
    saveForm("submission", host.projectId, next);
  };
  const { rules } = form;
  const changeRules = (changes: Partial<SubmissionRules>) => {
    setFindings(null);
    change({ rules: { ...(rules ?? emptyRules), ...changes } });
  };

  const readCall = () =>
    task.start(async (run, note) => {
      setFindings(null);
      note("Reading the call for papers");
      const text =
        pasted.trim() || (await window.latexdo.fetchWebText(form.address)).text;
      const read = await extractRules(text, form.track, run, textLimit(host.aiConfig));
      if (!run.isStopped()) change({ rules: read });
    });

  const check = () =>
    task.start(async (run, note) => {
      if (!rules) return;
      setFindings(null);
      note("Compiling the paper");
      let pdf = null;
      let pdfProblem = "";
      try {
        pdf = await readPdfText(await host.buildPdf());
      } catch (error) {
        pdfProblem = errorText(error);
      }
      if (run.isStopped()) return;
      const source = await host.readSource();
      const measured = checkSubmission(
        rules,
        source,
        pdf,
        identityTerms(form.names),
      ).map((finding) =>
        finding.id === "pdf" ? { ...finding, detail: pdfProblem } : finding,
      );
      setFindings(measured);
      if (!rules.other.length) return;
      if (host.aiProblem) {
        setFindings([
          ...measured,
          ...rules.other.map((title, index) => ({
            id: `other-${index}`,
            state: "look" as const,
            title,
            detail: "Check this one yourself.",
          })),
        ]);
        return;
      }
      note("Checking the other rules");
      const judged = await judgeOtherRules(
        rules.other,
        source,
        run,
        textLimit(host.aiConfig),
      );
      if (!run.isStopped()) setFindings([...measured, ...judged]);
    });

  const quote = (name: string) =>
    rules?.quotes[name] ? <small>“{rules.quotes[name]}”</small> : null;

  return (
    <>
      <Intro icon={Ruler} title="Follow the rules">
        Reads a call for papers, then checks your paper and its PDF against it.
      </Intro>
      <div className="paper-agents-fields">
        <label htmlFor="paper-agents-call">Call for papers</label>
        <input
          id="paper-agents-call"
          value={form.address}
          placeholder="conference.org/2027/call-for-papers"
          onChange={(event) => change({ address: event.target.value })}
        />
        <label htmlFor="paper-agents-track">Track</label>
        <input
          id="paper-agents-track"
          value={form.track}
          placeholder="Optional, such as short paper"
          onChange={(event) => change({ track: event.target.value })}
        />
        <details>
          <summary>Paste the text instead</summary>
          <textarea
            aria-label="Text of the call for papers"
            rows={5}
            value={pasted}
            onChange={(event) => setPasted(event.target.value)}
          />
        </details>
      </div>
      <AiNotice host={host} />
      <div className="paper-agents-actions">
        <button
          type="button"
          className={rules ? undefined : "paper-agents-primary"}
          disabled={
            task.running ||
            Boolean(host.aiProblem) ||
            (!form.address.trim() && !pasted.trim())
          }
          onClick={() => void readCall()}
        >
          Read the Rules
        </button>
        {rules ? null : (
          <button type="button" onClick={() => changeRules({})}>
            Enter Them Myself
          </button>
        )}
      </div>
      {rules ? (
        <fieldset className="paper-agents-rules" disabled={task.running}>
          <legend>{rules.venue || "Rules"}</legend>
          {rules.deadline ? <p>Deadline: {rules.deadline}</p> : null}
          <label>
            Page limit
            <input
              type="number"
              min={1}
              value={rules.pageLimit ?? ""}
              onChange={(event) =>
                changeRules({ pageLimit: number(event.target.value) })
              }
            />
          </label>
          {quote("pageLimit")}
          <label>
            <input
              type="checkbox"
              checked={rules.referencesCount}
              onChange={(event) =>
                changeRules({ referencesCount: event.target.checked })
              }
            />
            References count towards the limit
          </label>
          <label>
            Extra pages for references
            <input
              type="number"
              min={1}
              value={rules.referencePages ?? ""}
              onChange={(event) =>
                changeRules({ referencePages: number(event.target.value) })
              }
            />
          </label>
          <label>
            LaTeX class
            <input
              value={rules.documentClass}
              onChange={(event) =>
                changeRules({ documentClass: event.target.value.trim() })
              }
            />
          </label>
          {quote("documentClass")}
          <label>
            Words in the abstract
            <input
              type="number"
              min={1}
              value={rules.abstractWords ?? ""}
              onChange={(event) =>
                changeRules({ abstractWords: number(event.target.value) })
              }
            />
          </label>
          {quote("abstractWords")}
          <label>
            <input
              type="checkbox"
              checked={rules.anonymous === true}
              onChange={(event) => changeRules({ anonymous: event.target.checked })}
            />
            Authors must be hidden (double-blind)
          </label>
          {quote("anonymous")}
          {rules.anonymous ? (
            <label className="paper-agents-names">
              Names that must not appear, separated by commas
              <textarea
                rows={2}
                value={form.names}
                placeholder="Authors, universities, project names"
                onChange={(event) => change({ names: event.target.value })}
              />
            </label>
          ) : null}
          <small>Compare these with the call before you rely on them.</small>
        </fieldset>
      ) : null}
      {rules ? (
        <div className="paper-agents-actions">
          <button
            type="button"
            className="paper-agents-primary"
            disabled={task.running}
            onClick={() => void check()}
          >
            Check My Paper
          </button>
        </div>
      ) : null}
      <TaskState task={task} />
      {findings ? (
        <ul className="paper-agents-list">
          {order
            .flatMap((state) => findings.filter((finding) => finding.state === state))
            .map((finding) => (
              <li key={finding.id}>
                <div className="paper-agents-row">
                  <Badge tone={states[finding.state].tone}>
                    {states[finding.state].label}
                  </Badge>
                  <strong>{finding.title}</strong>
                </div>
                {finding.detail ? <p>{finding.detail}</p> : null}
                {finding.rule && finding.state !== "ok" ? (
                  <blockquote>{finding.rule}</blockquote>
                ) : null}
                <div className="paper-agents-actions">
                  <PlaceButton host={host} file={finding.file} line={finding.line} />
                </div>
              </li>
            ))}
        </ul>
      ) : null}
    </>
  );
}
