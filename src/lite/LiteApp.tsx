/*
 * LatexDo Lite: open a folder, write, make the PDF. Nothing else is loaded: no
 * Monaco, no AI, no sharing, no checks. Text is a plain text area, and one PDF
 * page is drawn at a time, so that a very old computer can keep up.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  Play,
  Save,
  Square,
  Undo2,
} from "lucide-react";
import type { DeveloperState } from "../../electron/developerMode";
import { findMainFile } from "../features/project/findMainFile";
import { flattenEntries } from "../features/project/projectUtils";
import type { CompileResult, Engine, OpenProject, ProjectEntry } from "../types";
import { switchLite } from "./lite";
import { LitePdf } from "./LitePdf";
import "./lite.css";

const textFile = /\.(tex|ltx|bib|sty|cls|bst|txt|md)$/i;
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The look and the TeX engine chosen in the full app. */
function savedChoices(): { look: string; engine: Engine; stamp: boolean } {
  let saved: Partial<Record<"appearanceMode" | "defaultEngine" | "pdfStamp", unknown>> =
    {};
  try {
    saved = JSON.parse(window.localStorage.getItem("latexdo.settings") ?? "{}") ?? {};
  } catch {
    // The usual ones, then.
  }
  const { appearanceMode: look, defaultEngine: engine } = saved;
  return {
    look: look === "dark" || look === "light" ? look : "light dark",
    engine: engine === "xelatex" || engine === "lualatex" ? engine : "pdflatex",
    stamp: saved.pdfStamp === true,
  };
}

export default function LiteApp() {
  const [project, setProject] = useState<OpenProject | null>(null);
  const [files, setFiles] = useState<ProjectEntry[]>([]);
  const [file, setFile] = useState<{ path: string; text: string } | null>(null);
  const [changed, setChanged] = useState(false);
  const [compiling, setCompiling] = useState(false);
  const [result, setResult] = useState<CompileResult | null>(null);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  const [message, setMessage] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const root = useRef("");
  /** What the disk holds, as far as Lite knows. */
  const saved = useRef("");
  const [{ look, engine, stamp }] = useState(savedChoices);

  const save = useCallback(async () => {
    const text = area.current?.value;
    if (!project || !file || text === undefined || text === saved.current) return;
    const onDisk = await window.latexdo
      .readFile(project.id, file.path)
      .catch(() => saved.current);
    if (
      onDisk !== saved.current &&
      !window.confirm(`${file.path} was changed by another app. Replace it with yours?`)
    )
      throw new Error(`${file.path} was not saved.`);
    await window.latexdo.writeFile(project.id, file.path, text);
    saved.current = text;
    // More may have been typed while the disk was busy.
    setChanged(area.current?.value !== text);
  }, [project, file]);

  const show = useCallback(async (projectId: string, path: string) => {
    const text = await window.latexdo.readFile(projectId, path);
    // A text area turns every line end into \n; that alone is not a change.
    saved.current = text.replace(/\r\n?/g, "\n");
    if (saved.current !== text) setMessage("Line ends become \\n when you save.");
    setFile({ path, text: saved.current });
    setChanged(false);
  }, []);

  const open = useCallback(
    async (next: OpenProject | null) => {
      if (!next) return;
      const entries = flattenEntries(await window.latexdo.listProject(next.id));
      const main = await findMainFile(next.id, entries);
      root.current = main?.relativePath ?? "";
      setProject(next);
      setFiles(
        entries.filter((entry) => entry.type === "file" && textFile.test(entry.name)),
      );
      setResult(null);
      setPdf(null);
      setFile(null);
      setMessage(main ? "" : "There is no .tex file in this folder.");
      if (main) await show(next.id, main.relativePath);
    },
    [show],
  );

  /** One thing at a time, and a problem is always said. */
  const attempt = useCallback((work: () => Promise<void>) => {
    void work().catch((error: unknown) => setMessage(messageOf(error)));
  }, []);

  const makePdf = useCallback(async () => {
    if (!project || !root.current || compiling) return;
    await save();
    setCompiling(true);
    setMessage("");
    try {
      const made = await window.latexdo.compile({
        projectId: project.id,
        rootFile: root.current,
        engine,
        ...(stamp ? { stamp } : {}),
      });
      setResult(made);
      if (made.pdfPath) setPdf(await window.latexdo.readPdf(project.id, made.pdfPath));
      setMessage(
        made.ok
          ? `PDF ready in ${(made.durationMs / 1000).toFixed(1)} s`
          : made.diagnostics.some(({ severity }) => severity === "error")
            ? "Fix the problems above, then make the PDF again."
            : (made.error ?? "The PDF could not be made."),
      );
    } finally {
      setCompiling(false);
    }
  }, [project, compiling, save, engine, stamp]);

  const chooseFolder = useCallback(async () => {
    await save();
    await open(await window.latexdo.openProject());
  }, [open, save]);

  const leave = useCallback(async () => {
    await save();
    switchLite(false);
  }, [save]);

  useEffect(() => {
    attempt(async () => open(await window.latexdo.reopenLastProject()));
  }, [attempt, open]);

  // The app's own menu keeps working for what Lite can do.
  const actions = useRef<Record<string, () => Promise<unknown>>>({});
  actions.current = {
    "file.save": save,
    "file.saveAll": save,
    open: chooseFolder,
    "build.compile": makePdf,
    "build.stop": async () => project && window.latexdo.cancelCompile(project.id),
  };
  useEffect(
    () =>
      window.latexdo.onMenuCommand((command) => {
        const action = actions.current[command];
        if (action) attempt(async () => void (await action()));
        else setMessage("That is in the full LatexDo.");
      }),
    [attempt],
  );

  useEffect(
    () =>
      window.latexdo.onOpenProjectMenu(() =>
        attempt(async () => void (await actions.current.open!())),
      ),
    [attempt],
  );

  // Turning Developer Mode off puts everything back, Lite too.
  const leaving = useRef(leave);
  leaving.current = leave;
  useEffect(() => {
    const check = ({ enabled }: DeveloperState) => {
      if (!enabled) attempt(() => leaving.current());
    };
    void window.latexdo.getDeveloperState().then(check, () => undefined);
    return window.latexdo.onDeveloperChanged(check);
  }, [attempt]);

  // Closing the window saves first, as in the full app.
  const saving = useRef(save);
  saving.current = save;
  useEffect(() => {
    let closing = false;
    const beforeClose = (event: BeforeUnloadEvent) => {
      if (closing || !area.current || area.current.value === saved.current) return;
      event.preventDefault();
      closing = true;
      void saving.current().then(
        () => window.latexdo.finishClose(),
        (error: unknown) => {
          closing = false;
          void window.latexdo.closeCancelled().catch(() => undefined);
          setMessage(messageOf(error));
        },
      );
    };
    window.addEventListener("beforeunload", beforeClose);
    return () => window.removeEventListener("beforeunload", beforeClose);
  }, []);

  const goToLine = (line: number) => {
    const text = area.current;
    if (!text) return;
    const lines = text.value.split("\n");
    const start = lines.slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
    text.focus();
    text.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    text.scrollTop =
      (text.scrollHeight / lines.length) * (line - 1) - text.clientHeight / 2;
  };

  const errors = (result?.diagnostics ?? []).filter(
    ({ severity }) => severity === "error",
  );

  return (
    <div className="lite" style={{ colorScheme: look }}>
      <header className={/Mac/.test(navigator.platform) ? "is-mac" : undefined}>
        <strong>{project?.name ?? "LatexDo Lite"}</strong>
        <span className="lite-buttons">
          <button type="button" onClick={() => attempt(chooseFolder)}>
            <FolderOpen size={15} aria-hidden="true" /> Open
          </button>
          <button type="button" disabled={!changed} onClick={() => attempt(save)}>
            <Save size={15} aria-hidden="true" /> Save
          </button>
          {compiling ? (
            <button
              type="button"
              onClick={() => void window.latexdo.cancelCompile(project!.id)}
            >
              <Square size={15} aria-hidden="true" /> Stop
            </button>
          ) : (
            <button
              type="button"
              className="lite-main"
              disabled={!project || !root.current}
              onClick={() => attempt(makePdf)}
            >
              <Play size={15} aria-hidden="true" /> Make PDF
            </button>
          )}
          <button
            type="button"
            title="Back to the full LatexDo"
            onClick={() => attempt(leave)}
          >
            <Undo2 size={15} aria-hidden="true" /> Full LatexDo
          </button>
        </span>
      </header>
      <main>
        <nav aria-label="Files">
          {files.map(({ relativePath }) => (
            <button
              key={relativePath}
              type="button"
              aria-current={relativePath === file?.path ? "true" : undefined}
              onClick={() =>
                attempt(async () => {
                  if (!project || relativePath === file?.path) return;
                  await save();
                  await show(project.id, relativePath);
                })
              }
            >
              <FileText size={14} aria-hidden="true" /> {relativePath}
            </button>
          ))}
        </nav>
        {file ? (
          <textarea
            key={`${project?.id} ${file.path}`}
            ref={area}
            aria-label={file.path}
            defaultValue={file.text}
            spellCheck={false}
            onInput={(event) => setChanged(event.currentTarget.value !== saved.current)}
          />
        ) : (
          <div className="lite-empty">
            <button type="button" onClick={() => attempt(chooseFolder)}>
              <FolderOpen size={18} aria-hidden="true" /> Open a folder
            </button>
          </div>
        )}
        <section aria-label="PDF">
          {pdf ? (
            <LitePdf
              data={pdf}
              previous={<ChevronLeft size={16} />}
              next={<ChevronRight size={16} />}
            />
          ) : (
            <div className="lite-empty">
              <FileText size={28} strokeWidth={1.4} aria-hidden="true" />
            </div>
          )}
        </section>
      </main>
      {errors.length ? (
        <ul aria-label="Problems">
          {errors.slice(0, 50).map((error, index) => (
            <li key={index}>
              <button
                type="button"
                onClick={() =>
                  attempt(async () => {
                    if (!project) return;
                    if (error.file && error.file !== file?.path) {
                      await save();
                      await show(project.id, error.file);
                    }
                    requestAnimationFrame(() => goToLine(error.line));
                  })
                }
              >
                {error.file}:{error.line} {error.message}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <footer role="status">
        {compiling ? "Making the PDF…" : message || (changed ? "Not saved" : "")}
      </footer>
    </div>
  );
}
