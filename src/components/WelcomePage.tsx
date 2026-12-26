/*
 * The Welcome tab: start, open or review a paper, or continue a recent one.
 * Templates and imports stay one click away.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpenCheck,
  ChevronDown,
  Code2,
  FileCode2,
  FileImage,
  FilePlus2,
  FileUp,
  Folder,
  FolderOpen,
  FolderPlus,
  Folders,
  type LucideIcon,
  SquarePen,
} from "lucide-react";
import type { AppCtx } from "../app/appContext";
import { AppIcon } from "../app/appShared";
import { notify } from "../features/notifications/notifications";
import { supportLatexDoUrl } from "../features/settings/settings";
import { productConfig } from "../productConfig";
import { uiLocale } from "../uiLocale";
import { TemplateThumbnail } from "./TemplateThumbnail";
import "./WelcomePage.css";

type LocalProject = Awaited<ReturnType<Window["latexdo"]["listLocalProjects"]>>[number];

const maxRecent = 5;

/** What the page keeps out of the way until it is asked for. */
type Section = "templates" | "import";

/** "2 days ago", in the largest unit that fits. */
export function timeAgo(at: number, now = Date.now()): string {
  const minutes = Math.round((at - now) / 60_000);
  const format = new Intl.RelativeTimeFormat(uiLocale(), { numeric: "auto" });
  if (minutes > -1) return "just now";
  if (minutes > -60) return format.format(minutes, "minute");
  if (minutes > -60 * 24) return format.format(Math.round(minutes / 60), "hour");
  const days = Math.round(minutes / (60 * 24));
  if (days > -30) return format.format(days, "day");
  if (days > -365) return format.format(Math.round(days / 30), "month");
  return format.format(Math.round(days / 365), "year");
}

function useRecentProjects(): LocalProject[] {
  const [projects, setProjects] = useState<LocalProject[]>([]);
  useEffect(() => {
    let cancelled = false;
    void window.latexdo.listLocalProjects?.().then(
      (list) => {
        if (cancelled) return;
        setProjects(
          list
            .filter((project) => project.available)
            .sort((left, right) => (right.lastOpened ?? 0) - (left.lastOpened ?? 0))
            .slice(0, maxRecent),
        );
      },
      // Without the list, the page still offers everything else.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return projects;
}

function MainAction({
  icon: Icon,
  title,
  hint,
  primary = false,
  ...button
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  primary?: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`welcome-main-action ${primary ? "is-primary" : ""}`}
      title={hint}
      {...button}
    >
      <Icon size={28} strokeWidth={1.5} aria-hidden="true" />
      <strong>{title}</strong>
    </button>
  );
}

function RowAction({
  icon: Icon,
  title,
  children,
  ...button
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="welcome-row" {...button}>
      <Icon size={17} aria-hidden="true" />
      <span className="welcome-row-text">
        <strong>{title}</strong>
        <small>{children}</small>
      </span>
    </button>
  );
}

export function WelcomePage({ ctx }: { ctx: AppCtx }) {
  const isDesktop = window.latexdo.runtime === "desktop";
  const recent = useRecentProjects();
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState<Section | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const openRecent = async (project: LocalProject) => {
    setOpening(project.rootPath);
    try {
      await ctx.openLocalProjectFromLibrary(project.rootPath);
    } catch (error) {
      notify(
        `Could not open ${project.name}: ${
          error instanceof Error ? error.message : "it may have moved."
        }`,
        { severity: "error" },
      );
    } finally {
      setOpening(null);
    }
  };

  const openMyProjects = () => ctx.setOnlineProjectsOpen(true);

  const toggle = (section: Section) =>
    setShown((current) => (current === section ? null : section));

  return (
    <div className="welcome-page">
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        aria-label="Choose a PDF to turn into LaTeX"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void ctx.turnPdfIntoLatex(file);
        }}
      />
      <div className="welcome-content">
        <header className="welcome-header">
          <AppIcon className="welcome-brand" />
          <h1>{productConfig.welcomeTitle}</h1>
          {productConfig.welcomeSubtitle ? (
            <p>{productConfig.welcomeSubtitle}</p>
          ) : null}
        </header>

        {productConfig.commandCenterItems.length > 0 ? (
          <dl
            className="welcome-command-center"
            aria-label={productConfig.commandCenterTitle}
          >
            {productConfig.commandCenterItems.map((item) => (
              <div key={item.label} title={item.detail}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}

        <section className="welcome-main-actions" aria-label="Start">
          <MainAction
            primary
            icon={SquarePen}
            title={productConfig.newProjectTitle}
            hint={productConfig.newProjectDescription}
            onClick={() => void ctx.createProject()}
          />
          <MainAction
            icon={FolderOpen}
            title="Open Folder"
            hint="Any folder with your LaTeX files, or a Research Space"
            onClick={() => void ctx.openProject()}
          />
          {isDesktop ? (
            <MainAction
              icon={FileCode2}
              title={ctx.pdfImporting ? "Converting…" : "PDF to LaTeX"}
              hint="Get the LaTeX of a paper from its PDF, from arXiv for example"
              disabled={ctx.pdfImporting}
              onClick={() => pdfInputRef.current?.click()}
            />
          ) : (
            <MainAction
              icon={BookOpenCheck}
              title="Review Paper"
              hint="Read a PDF, write notes and review it"
              disabled={ctx.paperReviewImporting}
              onClick={() => void ctx.reviewPaper()}
            />
          )}
        </section>

        {recent.length ? (
          <section className="welcome-recent" aria-labelledby="welcome-recent">
            <div className="welcome-recent-head">
              <h2 id="welcome-recent">Recent</h2>
              <button
                type="button"
                className="welcome-all-projects"
                title="Every project, local and online"
                onClick={openMyProjects}
              >
                My projects
              </button>
            </div>
            <div className="welcome-list">
              {recent.map((project) => (
                <button
                  key={project.rootPath}
                  type="button"
                  className="welcome-row"
                  title={project.rootPath}
                  disabled={opening !== null}
                  onClick={() => void openRecent(project)}
                >
                  <Folder size={17} aria-hidden="true" />
                  <span className="welcome-row-text">
                    <strong>{project.name}</strong>
                  </span>
                  <span className="welcome-row-time">
                    {opening === project.rootPath
                      ? "Opening…"
                      : project.lastOpened
                        ? timeAgo(project.lastOpened)
                        : null}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <div className="welcome-more">
          <button
            type="button"
            aria-expanded={shown === "templates"}
            onClick={() => toggle("templates")}
          >
            {productConfig.templateGalleryTitle}
            <ChevronDown size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-expanded={shown === "import"}
            onClick={() => toggle("import")}
          >
            Import and more
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        </div>

        {shown === "import" ? (
          <section className="welcome-list" aria-label="Import and more">
            {isDesktop && !recent.length ? (
              <RowAction icon={Folders} title="My projects" onClick={openMyProjects}>
                Local and shared online projects
              </RowAction>
            ) : null}
            {ctx.hasVisibleProject ? (
              <RowAction
                icon={FilePlus2}
                title="New File"
                onClick={() => ctx.openCreateDialog("file")}
              >
                In the open project
              </RowAction>
            ) : null}
            <RowAction
              icon={FileUp}
              title="Import DOCX"
              disabled={ctx.docxImporting}
              onClick={() => void ctx.importDocx()}
            >
              Word to LaTeX
            </RowAction>
            <RowAction
              icon={Code2}
              title="Import Markdown"
              disabled={ctx.markdownImporting}
              onClick={() => void ctx.importMarkdown()}
            >
              Markdown to LaTeX
            </RowAction>
            {ctx.hasVisibleProject ? (
              <RowAction
                icon={FileImage}
                title="Add a PDF as LaTeX"
                disabled={ctx.pdfImporting}
                onClick={() => void ctx.importPdf()}
              >
                In the open project
              </RowAction>
            ) : null}
            <RowAction
              icon={FolderPlus}
              title="New Research Space"
              onClick={() => void ctx.createResearchSpace()}
            >
              Several papers together
            </RowAction>
          </section>
        ) : null}

        {shown === "templates" ? (
          <section
            className="welcome-templates"
            aria-label={productConfig.templateGalleryTitle}
          >
            {ctx.availableWelcomeTemplates.map((template) => (
              <button
                key={template.id}
                type="button"
                className="welcome-template"
                title={template.summary}
                disabled={ctx.templateCreating !== null}
                onClick={() => void ctx.createProjectFromTemplate(template)}
              >
                <TemplateThumbnail templateId={template.id} />
                <strong>
                  {ctx.templateCreating === template.id ? "Creating…" : template.name}
                </strong>
              </button>
            ))}
          </section>
        ) : null}

        <footer className="welcome-footer">
          Free and open source.{" "}
          <button type="button" onClick={() => ctx.openExternalLink(supportLatexDoUrl)}>
            Support it
          </button>
        </footer>
      </div>
    </div>
  );
}
