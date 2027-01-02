import type { ReactNode } from "react";
import { LoaderCircle, Sparkles, type LucideIcon } from "lucide-react";
import type { PaperSource } from "../../checks/paperSource";
import type { CitationEntry } from "../../latex/latexIndex";
import type { AiConfig } from "../ai/aiConfig";
import type { ScholarlyPaper } from "../scholarly/scholarlyTypes";
import type { AgentTask } from "./useAgentTask";

/** What the tabs may do with the open project. */
export interface PaperAgentsHost {
  projectId: string;
  aiConfig: AiConfig;
  /** Null when the assistant can be used; else why it cannot. */
  aiProblem: string | null;
  bibliography: CitationEntry[];
  /** Name, affiliation: what must not show in an anonymous paper. */
  knownNames: string;
  /** The paper as it is in the editor now. */
  readSource(): Promise<PaperSource>;
  /** Compiles the paper and returns its PDF. */
  buildPdf(): Promise<Uint8Array>;
  /** The same, with the project path of the PDF. */
  buildPaper(): Promise<{ data: Uint8Array; path: string }>;
  saveAll(): Promise<void>;
  openPlace(file: string, line: number): void;
  addReference(paper: ScholarlyPaper): Promise<string | null>;
  openAiSettings(): void;
  runExperiment(): void;
  comparePdf(commit: string, label: string): void;
}

export type Tone = "good" | "bad" | "warn" | "quiet";

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className="paper-agents-badge" data-tone={tone}>
      {children}
    </span>
  );
}

/** What a page does, in the way the account window presents itself. */
export function Intro({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <header className="paper-agents-intro">
      <span aria-hidden="true">
        <Icon size={30} strokeWidth={1.6} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </header>
  );
}

export function AiNotice({ host }: { host: PaperAgentsHost }) {
  if (host.aiProblem) {
    return (
      <div className="paper-agents-setup">
        <Sparkles size={20} strokeWidth={1.7} aria-hidden="true" />
        <span>{host.aiProblem}</span>
        <button type="button" onClick={host.openAiSettings}>
          AI Settings
        </button>
      </div>
    );
  }
  return (
    <small className="paper-agents-note">
      {host.aiConfig.provider === "cloud"
        ? "Parts of your paper are sent to your AI provider."
        : "This runs on your computer. A small local model makes more mistakes."}
    </small>
  );
}

export function TaskState({ task }: { task: AgentTask }) {
  return (
    <>
      {task.running ? (
        <p className="paper-agents-busy" role="status">
          <LoaderCircle size={15} aria-hidden="true" />
          <span>{task.note || "Working"}…</span>
          <button type="button" onClick={task.stop}>
            Stop
          </button>
        </p>
      ) : null}
      {task.error ? <p role="alert">{task.error}</p> : null}
    </>
  );
}

export function PlaceButton({
  host,
  file,
  line,
}: {
  host: PaperAgentsHost;
  file?: string;
  line?: number;
}) {
  return file && line ? (
    <button
      type="button"
      title={`${file}, line ${line}`}
      onClick={() => host.openPlace(file, line)}
    >
      Show in Text
    </button>
  ) : null;
}

/** The window itself opens no web pages; the person's browser does. */
export function WebLink({ url, children }: { url: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className="paper-agents-link"
      title={url}
      onClick={() => void window.latexdo.openExternalUrl(url).catch(() => undefined)}
    >
      {children}
    </button>
  );
}

/** Remembers a form per project. Losing it is only an inconvenience. */
export function loadForm<T extends object>(name: string, project: string, empty: T): T {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(`latexdo.${name}.v1.${project}`) ?? "null",
    );
    return typeof stored === "object" && stored !== null
      ? { ...empty, ...stored }
      : empty;
  } catch {
    return empty;
  }
}

export function saveForm(name: string, project: string, value: object): void {
  try {
    window.localStorage.setItem(`latexdo.${name}.v1.${project}`, JSON.stringify(value));
  } catch {
    // Storage is full or off.
  }
}
