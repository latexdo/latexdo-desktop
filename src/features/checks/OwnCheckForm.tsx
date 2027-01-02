import { useEffect, useId, useState } from "react";
import { ruleOf, type CheckDraft, type CheckFinding } from "./checksStore";
import { partsOf, wordList, wordRule } from "./ownChecks";
import type { ChecksTools } from "./ChecksPanel";
import "../../components/ProfileDialog.css"; // The switch.

const wordExamples = [
  { avoid: "subjects", instead: "participants" },
  { avoid: "data set, data sets", instead: "dataset" },
  { avoid: "obviously, clearly", instead: "" },
];
const ruleExamples = [
  "Every figure is explained in the text",
  "Every claim has a number or a citation",
  "The method is written in the past tense",
];
/** Enough to see whether the rule does what was meant. */
const shownPlaces = 4;

/** Writes or changes one own check, and tries it before it is kept. */
export function OwnCheckForm({
  tools,
  check,
  onSave,
  onCancel,
}: {
  tools: ChecksTools;
  check?: CheckDraft;
  /** Says why it was refused, or nothing. */
  onSave: (draft: CheckDraft) => string | undefined;
  onCancel: () => void;
}) {
  const id = useId();
  const { host } = tools;
  const [byWords, setByWords] = useState(!check || Boolean(check.words));
  const [avoid, setAvoid] = useState(check?.words?.join(", ") ?? "");
  const [instead, setInstead] = useState(check?.instead ?? "");
  const [rule, setRule] = useState(check && !check.words ? check.instruction : "");
  const [where, setWhere] = useState(check?.where ?? "");
  const [everywhere, setEverywhere] = useState(Boolean(check?.everywhere));
  const [parts, setParts] = useState<string[]>([]);
  const [found, setFound] = useState<CheckFinding[] | null>(null);
  const [problem, setProblem] = useState("");
  const [trying, setTrying] = useState(false);

  const { readSource } = host;
  useEffect(() => {
    let gone = false;
    void readSource()
      .then((source) => {
        if (!gone) setParts(partsOf(source));
      })
      // Without them the whole paper can still be chosen.
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [readSource]);

  const words = wordList(avoid);
  const instruction = byWords
    ? words.length
      ? wordRule(words, instead.trim())
      : ""
    : ruleOf(rule);
  const draft: CheckDraft = {
    instruction,
    ...(byWords ? { words } : {}),
    ...(byWords && instead.trim() ? { instead: instead.trim() } : {}),
    ...(where ? { where } : {}),
    ...(everywhere ? { everywhere } : {}),
  };
  // What was found belongs to the rule as it was then.
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setFound(null);
      setProblem("");
    };

  const tryIt = async () => {
    setFound(null);
    setProblem("");
    setTrying(true);
    try {
      setFound(await tools.tryOut(draft));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setTrying(false);
    }
  };
  const aiProblem = byWords ? null : host.aiProblem;
  const empty = byWords ? !avoid.trim() : !rule.trim();

  return (
    <form
      className="own-check"
      aria-label={check ? "Change your check" : "New check"}
      onSubmit={(event) => {
        event.preventDefault();
        if (instruction) setProblem(onSave(draft) ?? "");
      }}
    >
      <div className="own-check-how" role="radiogroup" aria-label="How to check">
        {[true, false].map((value) => (
          <button
            key={String(value)}
            type="button"
            role="radio"
            aria-checked={byWords === value}
            disabled={trying}
            onClick={() => change(setByWords)(value)}
          >
            {value ? "Find Words" : "Ask the AI"}
          </button>
        ))}
      </div>
      <fieldset disabled={trying}>
        {byWords ? (
          <>
            <label htmlFor={`${id}-avoid`}>Never write</label>
            <input
              id={`${id}-avoid`}
              value={avoid}
              maxLength={400}
              placeholder="subjects, test persons"
              onChange={(event) => change(setAvoid)(event.target.value)}
            />
            <label htmlFor={`${id}-instead`}>Write instead</label>
            <input
              id={`${id}-instead`}
              value={instead}
              maxLength={100}
              placeholder="Optional"
              onChange={(event) => change(setInstead)(event.target.value)}
            />
          </>
        ) : (
          <>
            <label htmlFor={`${id}-rule`}>Rule</label>
            <textarea
              id={`${id}-rule`}
              rows={3}
              value={rule}
              maxLength={600}
              placeholder={ruleExamples[0]}
              onChange={(event) => change(setRule)(event.target.value)}
            />
          </>
        )}
        <label htmlFor={`${id}-where`}>Look in</label>
        <select
          id={`${id}-where`}
          value={where}
          onChange={(event) => change(setWhere)(event.target.value)}
        >
          <option value="">Whole paper</option>
          {[...new Set([...(where ? [where] : []), ...parts])].map((part) => (
            <option key={part}>{part}</option>
          ))}
        </select>
        <label htmlFor={`${id}-everywhere`}>Use in all my papers</label>
        <input
          id={`${id}-everywhere`}
          type="checkbox"
          role="switch"
          className="account-switch"
          checked={everywhere}
          onChange={(event) => setEverywhere(event.target.checked)}
        />
      </fieldset>

      {empty ? (
        <div className="own-check-examples" role="group" aria-label="Examples">
          {byWords
            ? wordExamples.map((example) => (
                <button
                  key={example.avoid}
                  type="button"
                  onClick={() => {
                    setAvoid(example.avoid);
                    setInstead(example.instead);
                  }}
                >
                  {wordRule(wordList(example.avoid).slice(0, 2), example.instead)}
                </button>
              ))
            : ruleExamples.map((example) => (
                <button key={example} type="button" onClick={() => setRule(example)}>
                  {example}
                </button>
              ))}
        </div>
      ) : null}
      <small>
        {aiProblem ??
          (byWords
            ? "Instant, and nothing leaves this computer. End a word with * for all its forms: signific*"
            : "The assistant you chose reads your paper for it.")}
      </small>

      <div role="status" className="own-check-found">
        {trying ? (
          "Trying it on your paper…"
        ) : problem ? (
          <span className="own-check-problem">{problem}</span>
        ) : found ? (
          <>
            <strong>
              {found.length
                ? `${found.length} ${found.length === 1 ? "place" : "places"} found`
                : "Nothing found in this paper"}
            </strong>
            <ul>
              {found.slice(0, shownPlaces).map((finding, index) => (
                <li key={index}>
                  <span>{finding.detail ?? finding.message}</span>
                  {finding.file && finding.line ? (
                    <button
                      type="button"
                      className="check-link"
                      onClick={() => host.openPlace(finding.file!, finding.line!)}
                    >
                      {finding.file}, line {finding.line}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            {found.length > shownPlaces ? (
              <small>and {found.length - shownPlaces} more</small>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="check-actions">
        <button
          type="button"
          disabled={
            !instruction || Boolean(aiProblem) || Boolean(tools.running) || trying
          }
          onClick={() => void tryIt()}
        >
          Try It
        </button>
        <span />
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className="checks-primary"
          disabled={!instruction || trying}
        >
          {check ? "Save" : "Add"}
        </button>
      </div>
    </form>
  );
}
