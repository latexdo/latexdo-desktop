import { useEffect, useRef, useState } from "react";
import type {
  ExtensionOption,
  ExtensionRun,
  PaperExtension,
} from "../../../electron/extensions";
import { diffLines } from "../history/lineDiff";
import { ExtensionIcon } from "./ExtensionIcon";
import "./extensions.css";

type Values = Record<string, string | boolean>;

/** What the page needs from the open paper. */
export interface ExtensionPageHost {
  projectId: string;
  mainFile: string;
  saveAll: () => Promise<void>;
  openPlace: (file: string, line: number) => void;
  /** The paper on the disk has changed. */
  onApplied: (paths: string[]) => Promise<void>;
}

const problemText = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    "",
  );

const choicesOf = (option: ExtensionOption, files: string[]) =>
  option.type === "file"
    ? files.filter(
        (file) => !option.accept || option.accept.some((end) => file.endsWith(end)),
      )
    : (option.choices ?? []);

/** One extension at work: its options, a button, and what it found. */
export function ExtensionPage({
  extension,
  host,
}: {
  extension: PaperExtension;
  host: ExtensionPageHost | null;
}) {
  const [chosen, setChosen] = useState<Values>({});
  const [files, setFiles] = useState<string[]>([]);
  const [run, setRun] = useState<ExtensionRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; problem: boolean } | null>(
    null,
  );
  const projectId = host?.projectId;
  const mainFile = host?.mainFile;
  const wantsFile = extension.options.some(({ type }) => type === "file");

  // An answer belongs to the paper it was made from.
  const shownFor = useRef(projectId);
  if (shownFor.current !== projectId) {
    shownFor.current = projectId;
    setRun(null);
    setMessage(null);
  }

  useEffect(() => {
    if (!wantsFile || !projectId || !mainFile) return;
    let current = true;
    const look = () =>
      void window.latexdo
        .listExtensionFiles(projectId, mainFile)
        .then((found) => current && setFiles(found))
        .catch(() => undefined);
    look();
    // Someone may add the file in another program.
    window.addEventListener("focus", look);
    return () => {
      current = false;
      window.removeEventListener("focus", look);
    };
  }, [wantsFile, projectId, mainFile]);

  const values: Values = Object.fromEntries(
    extension.options.map((option) => {
      const choices = choicesOf(option, files);
      const listed = option.type === "choice" || option.type === "file";
      const start = option.value ?? (option.type === "switch" ? false : "");
      const value = chosen[option.id] ?? start;
      return [
        option.id,
        listed && !choices.includes(value as string) ? (choices[0] ?? "") : value,
      ];
    }),
  );
  const choose = (id: string, value: string | boolean) =>
    setChosen((current) => ({ ...current, [id]: value }));

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch (error) {
      setMessage({ text: problemText(error), problem: true });
    } finally {
      setBusy(false);
    }
  };
  const start = () =>
    attempt(async () => {
      setRun(null);
      // Extensions read the files, not the tabs.
      await host!.saveAll();
      setRun(
        await window.latexdo.runExtension(projectId!, extension.id, mainFile!, values),
      );
    });
  const apply = () =>
    attempt(async () => {
      await host!.saveAll();
      const changed = await window.latexdo.applyExtensionEdits(projectId!);
      await host!.onApplied(changed);
      setRun(null);
      setMessage({ text: "Your paper is changed.", problem: false });
    });
  const save = () =>
    attempt(async () => {
      if (await window.latexdo.saveExtensionDownload(projectId!))
        setMessage({ text: "Saved.", problem: false });
    });

  return (
    <div className="extension-page">
      <header>
        <span className="extension-tile large">
          <ExtensionIcon extension={extension} size={38} />
        </span>
        <div>
          <h1>{extension.name}</h1>
          <p>{extension.description}</p>
        </div>
      </header>
      {host ? (
        <>
          {extension.options.length ? (
            <div className="extension-options">
              {extension.options.map((option) => {
                const choices = choicesOf(option, files);
                const value = values[option.id];
                return (
                  <label key={option.id}>
                    <span>{option.label}</span>
                    {option.type === "switch" ? (
                      <input
                        type="checkbox"
                        checked={value === true}
                        onChange={(event) => choose(option.id, event.target.checked)}
                      />
                    ) : option.type === "text" ? (
                      <input
                        type="text"
                        value={String(value)}
                        onChange={(event) => choose(option.id, event.target.value)}
                      />
                    ) : (
                      <select
                        value={String(value)}
                        disabled={!choices.length}
                        onChange={(event) => choose(option.id, event.target.value)}
                      >
                        {choices.length ? (
                          choices.map((choice) => (
                            <option key={choice}>{choice}</option>
                          ))
                        ) : (
                          <option value="">None in this paper</option>
                        )}
                      </select>
                    )}
                  </label>
                );
              })}
            </div>
          ) : null}
          <button
            type="button"
            className="dialog-submit"
            disabled={busy}
            onClick={() => void start()}
          >
            {busy ? "Working…" : "Run"}
          </button>
        </>
      ) : (
        <p className="extension-quiet">Open a paper first.</p>
      )}
      {message ? (
        <p
          className={message.problem ? "extension-problem" : "extension-quiet"}
          role={message.problem ? "alert" : "status"}
        >
          {message.text}
        </p>
      ) : null}
      {run && host ? (
        <section className="extension-result" aria-label="Result">
          <h2>{run.summary}</h2>
          {run.canApply || run.saveName ? (
            <div className="extension-actions">
              {run.canApply ? (
                <button
                  type="button"
                  className="dialog-submit"
                  disabled={busy}
                  onClick={() => void apply()}
                >
                  Change my paper
                </button>
              ) : null}
              {run.saveName ? (
                <button
                  type="button"
                  className="dialog-submit"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  Save {run.saveName}
                </button>
              ) : null}
            </div>
          ) : null}
          {run.notes.length ? (
            <>
              <h3>Look at</h3>
              <ul className="extension-notes">
                {run.notes.map((note, index) => (
                  <li key={index}>
                    {note.text}
                    {note.path ? (
                      <button
                        type="button"
                        onClick={() => host.openPlace(note.path, note.line || 1)}
                      >
                        {note.line ? `${note.path}, line ${note.line}` : note.path}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {run.changes.length ? (
            <>
              <h3>Changed</h3>
              {run.changes.map((change) => (
                <Change
                  key={change.path}
                  change={change}
                  open={run.changes.length === 1}
                />
              ))}
            </>
          ) : null}
          {run.leftOut.length ? (
            <>
              <h3>Left out</h3>
              <p className="extension-left">
                {run.leftOut.map((path) => (
                  <span key={path}>{path}</span>
                ))}
              </p>
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function Change({
  change,
  open: startOpen,
}: {
  change: ExtensionRun["changes"][number];
  open: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const lines = !open
    ? []
    : change.before === null
      ? change.after.split("\n").map((line) => `+${line}`)
      : diffLines(change.before, change.after).hunks.flatMap((hunk, index) =>
          index ? ["~…", ...hunk.lines] : hunk.lines,
        );
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{change.path}</summary>
      <pre>
        {lines.map((line, index) => (
          <span key={index} data-kind={line[0]}>
            {line[0] === "~" ? line.slice(1) : `${line[0]} ${line.slice(1)}`}
            {"\n"}
          </span>
        ))}
      </pre>
    </details>
  );
}
