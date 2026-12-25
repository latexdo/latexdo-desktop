/*
 * The Welcome tab: continue a recent project, start a new one, bring in
 * existing work, or begin from a template shown as the page it produces.
 */

import { useEffect, useState, type ReactNode } from "react";
import {
  BookOpenText,
  ChevronRight,
  Code2,
  FilePlus2,
  FileImage,
  FileUp,
  Folder,
  FolderOpen,
  FolderPlus,
  Folders,
  Plus,
  type LucideIcon,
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

/** The folder a project is in: its own name is already shown. */
function parentFolder(rootPath: string): string {
  return rootPath.replace(/[\\/][^\\/]*[\\/]?$/, "") || rootPath;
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
  children,
  primary = false,
  ...button
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  primary?: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`welcome-main-action ${primary ? "is-primary" : ""}`}
      {...button}
    >
      <Icon size={20} aria-hidden="true" />
      <strong>{title}</strong>
      <small>{children}</small>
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

  return (
    <div className="welcome-page">
      <div className="welcome-content">
        <header className="welcome-header">
          <AppIcon className="welcome-brand" />
          <div>
            <h1>{productConfig.welcomeTitle}</h1>
            <p>{productConfig.welcomeSubtitle}</p>
          </div>
        </header>

        {productConfig.commandCenterItems.length > 0 ? (
          <section
            className="welcome-command-center"
            aria-labelledby="welcome-command-title"
          >
            <h2 id="welcome-command-title">{productConfig.commandCenterTitle}</h2>
            <dl>
              {productConfig.commandCenterItems.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>
                    <strong>{item.value}</strong>
                    <small>{item.detail}</small>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        <section aria-labelledby="welcome-start">
          <h2 id="welcome-start">Start</h2>
          <div className="welcome-main-actions">
            <MainAction
              primary
              icon={Plus}
              title={productConfig.newProjectTitle}
              onClick={() => void ctx.createProject()}
            >
              {productConfig.newProjectDescription}
            </MainAction>
            <MainAction
              icon={FolderOpen}
              title="Open Folder or Research Space"
              onClick={() => void ctx.openProject()}
            >
              Any folder with your LaTeX files, or a .latexdo-space file
            </MainAction>
            <MainAction
              icon={BookOpenText}
              title="Review Paper"
              disabled={ctx.paperReviewImporting}
              onClick={() => void ctx.reviewPaper()}
            >
              Read, annotate, highlight, and ask AI about a PDF
            </MainAction>
          </div>
        </section>

        <div className={`welcome-columns ${recent.length ? "has-recent" : ""}`}>
          {recent.length ? (
            <section aria-labelledby="welcome-recent">
              <h2 id="welcome-recent">Recent</h2>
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
                    <small>{parentFolder(project.rootPath)}</small>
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
              <button
                type="button"
                className="welcome-all-projects"
                onClick={openMyProjects}
              >
                My projects, local and online
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </section>
          ) : null}

          <section aria-labelledby="welcome-more">
            <h2 id="welcome-more">Bring in or organize work</h2>
            <div className="welcome-rows">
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
                  Add a .tex, .bib, or text file to this project
                </RowAction>
              ) : null}
              <RowAction
                icon={FileUp}
                title="Import DOCX"
                disabled={ctx.docxImporting}
                onClick={() => void ctx.importDocx()}
              >
                Turn a Word document into LaTeX
              </RowAction>
              <RowAction
                icon={Code2}
                title="Import Markdown"
                disabled={ctx.markdownImporting}
                onClick={() => void ctx.importMarkdown()}
              >
                Turn a Markdown file into LaTeX
              </RowAction>
              <RowAction
                icon={FileImage}
                title="Convert PDF to LaTeX"
                disabled={ctx.pdfImporting}
                onClick={() => void ctx.importPdf()}
              >
                Rebuild editable LaTeX from a searchable PDF
              </RowAction>
              <RowAction
                icon={FolderPlus}
                title="New Research Space"
                onClick={() => void ctx.createResearchSpace()}
              >
                Keep several papers, .bib files, and data together
              </RowAction>
            </div>
          </section>
        </div>

        <section aria-labelledby="welcome-templates">
          <h2 id="welcome-templates">{productConfig.templateGalleryTitle}</h2>
          <div className="welcome-templates">
            {ctx.availableWelcomeTemplates.map((template) => (
              <button
                key={template.id}
                type="button"
                className="welcome-template"
                title={`Creates ${template.files}`}
                disabled={ctx.templateCreating !== null}
                onClick={() => void ctx.createProjectFromTemplate(template)}
              >
                <TemplateThumbnail templateId={template.id} />
                <strong>
                  {ctx.templateCreating === template.id ? "Creating…" : template.name}
                </strong>
                <small>{template.summary}</small>
              </button>
            ))}
          </div>
        </section>

        <footer className="welcome-footer">
          <span>
            {productConfig.compileTip}{" "}
            <kbd>{/mac/i.test(navigator.platform) ? "⌘" : "Ctrl"}</kbd> <kbd>Enter</kbd>
          </span>
          <span>
            LatexDo is free and open source, built by a nonprofit.{" "}
            <button
              type="button"
              onClick={() => ctx.openExternalLink(supportLatexDoUrl)}
            >
              Support it
            </button>
          </span>
        </footer>
      </div>
    </div>
  );
}
