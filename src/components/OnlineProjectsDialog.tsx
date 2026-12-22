import { uiLocale } from "../uiLocale";
import { Fragment, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import {
  Cloud,
  ChevronDown,
  FolderOpen,
  Folders,
  HardDrive,
  LockKeyhole,
  Link2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import "./OnlineProjectsDialog.css";

type OnlineProject = Awaited<
  ReturnType<Window["latexdo"]["listOnlineProjects"]>
>[number];
type LocalProject = Awaited<ReturnType<Window["latexdo"]["listLocalProjects"]>>[number];
type ProjectRow = {
  key: string;
  name: string;
  kind: "local" | "online";
  detail: string;
  date: number | null;
  blocked: boolean;
  open: () => Promise<void>;
  onlineId?: string;
  localPath?: string;
};

interface Props {
  onClose: () => void;
  onOpen: (projectId: string) => Promise<void>;
  onDelete: (projectId: string) => Promise<void>;
  onOpenLocal: (rootPath?: string) => Promise<void>;
  onJoin: (invite: string) => Promise<void>;
  joining: boolean;
  joinError: string;
  waitingMessage: string;
  onCancelJoin: () => void;
}

export function OnlineProjectsDialog({
  onClose,
  onOpen,
  onDelete,
  onOpenLocal,
  onJoin,
  joining,
  joinError,
  waitingMessage,
  onCancelJoin,
}: Props) {
  const [projects, setProjects] = useState<OnlineProject[]>([]);
  const [localProjects, setLocalProjects] = useState<LocalProject[]>([]);
  const [localLoading, setLocalLoading] = useState(true);
  const [localError, setLocalError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "local" | "online">("all");
  const [sort, setSort] = useState<"az" | "za">("az");
  const [openError, setOpenError] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [opening, setOpening] = useState<string | null>(null);
  const [invite, setInvite] = useState("");
  const [inviteExpanded, setInviteExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const busy = joining || opening !== null || deleting !== null;
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef(() => {});
  closeRef.current = () => {
    if (opening === null && deleting === null) onClose();
  };

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    dialog?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dialog?.contains(document.activeElement)) {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (
        dialog?.contains(document.activeElement) ||
        document.activeElement === document.body
      )
        previous?.focus();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setProjects([]);
    void window.latexdo
      .listOnlineProjects()
      .then((list) => {
        if (!cancelled) setProjects(list);
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setError(
            error instanceof Error
              ? error.message
              : "Could not load your online projects. Check your connection and try again.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  useEffect(() => () => onCancelJoin(), [onCancelJoin]);

  useEffect(() => {
    let cancelled = false;
    setLocalLoading(true);
    setLocalError("");
    void window.latexdo
      .listLocalProjects()
      .then((list) => {
        if (!cancelled) setLocalProjects(list);
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setLocalError(
            error instanceof Error ? error.message : "Could not load local projects.",
          );
      })
      .finally(() => {
        if (!cancelled) setLocalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const reopen = async (key: string, open: () => Promise<void>) => {
    setOpening(key);
    setOpenError("");
    try {
      await open();
    } catch (error) {
      setOpenError(
        error instanceof Error ? error.message : "Could not reopen this project.",
      );
    } finally {
      setOpening(null);
    }
  };

  const rows: ProjectRow[] = [
    ...localProjects.map(
      (project): ProjectRow => ({
        key: `local:${project.rootPath}`,
        name: project.name,
        kind: "local",
        detail: project.rootPath,
        date: project.lastOpened,
        blocked: !project.available,
        open: () => onOpenLocal(project.available ? project.rootPath : undefined),
        localPath: project.rootPath,
      }),
    ),
    ...projects.map(
      (project): ProjectRow => ({
        key: `online:${project.id}`,
        name: project.needsKey ? "Encrypted project" : project.name,
        kind: "online",
        detail: project.needsKey ? "Invite key required" : "Private online copy",
        date: project.expiresAt,
        blocked: project.needsKey,
        open: () => onOpen(project.id),
        onlineId: project.id,
      }),
    ),
  ];
  const forgetLocal = async (rootPath: string) => {
    if (busy) return;
    setDeleting(rootPath);
    setOpenError("");
    try {
      await window.latexdo.forgetLocalProject(rootPath);
      setLocalProjects((current) =>
        current.filter((project) => project.rootPath !== rootPath),
      );
    } catch (error) {
      setOpenError(
        error instanceof Error
          ? error.message
          : "Could not remove this folder from the list.",
      );
    } finally {
      setDeleting(null);
    }
  };
  const removeOnlineCopy = async (id: string) => {
    if (busy) return;
    setDeleting(id);
    setOpenError("");
    try {
      await onDelete(id);
      setProjects((current) => current.filter((project) => project.id !== id));
      setConfirmDelete(null);
    } catch (error) {
      setOpenError(
        error instanceof Error ? error.message : "Could not delete this online copy.",
      );
    } finally {
      setDeleting(null);
    }
  };
  const visibleRows = rows
    .filter(
      (row) =>
        (filter === "all" || row.kind === filter) &&
        `${row.name} ${row.detail}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
    )
    .sort((a, b) => (sort === "az" ? 1 : -1) * a.name.localeCompare(b.name));
  const title =
    filter === "all"
      ? "All projects"
      : filter === "local"
        ? "Local projects"
        : "Online projects";
  const fetching =
    filter === "local"
      ? localLoading
      : filter === "online"
        ? loading
        : loading || localLoading;

  return (
    <div
      className="settings-backdrop online-projects-backdrop"
      style={
        {
          "--project-library-height": `${Math.min(620, 380 + Math.max(0, rows.length - 1) * 48 + (inviteExpanded || joining || joinError ? 52 : 0))}px`,
        } as CSSProperties
      }
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="settings-dialog online-projects"
        role="dialog"
        aria-modal="false"
        aria-labelledby="online-projects-title"
      >
        <header className="settings-header">
          <div className="dialog-icon">
            <Folders size={20} />
          </div>
          <div className="dialog-copy">
            <h2 id="online-projects-title">My projects</h2>
          </div>
          <button
            type="button"
            className="settings-close"
            aria-label="Close"
            title="Close (Esc)"
            disabled={opening !== null || deleting !== null}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>
        <div className="project-library-layout">
          <nav className="project-library-nav" aria-label="Project locations">
            <span className="project-library-nav-label">LIBRARY</span>
            {(
              [
                ["all", "All projects", Folders, rows.length],
                ["local", "Local", HardDrive, localProjects.length],
                ["online", "Online", Cloud, projects.length],
              ] as const
            ).map(([value, label, Icon, count]) => (
              <button
                key={value}
                type="button"
                aria-current={filter === value ? "page" : undefined}
                onClick={() => setFilter(value)}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{label}</span>
                <small>{count}</small>
              </button>
            ))}
          </nav>
          <div className="online-projects-content">
            <div className="online-projects-heading">
              <div className="project-library-section-title">
                <h3>{title}</h3>
                <p>{visibleRows.length}</p>
              </div>
              <button
                className="project-library-primary"
                type="button"
                disabled={busy}
                onClick={() => void reopen("browse", () => onOpenLocal())}
              >
                <FolderOpen size={15} /> Open folder…
              </button>
            </div>
            <div className="project-library-toolbar">
              <div className="project-library-search">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search projects"
                  placeholder="Search your projects…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <button
                type="button"
                aria-label="Refresh"
                title="Refresh projects"
                disabled={loading || localLoading || busy}
                onClick={() => setRefresh((value) => value + 1)}
              >
                <RefreshCw size={15} aria-hidden="true" />
              </button>
            </div>
            {fetching && <p role="status">Loading projects…</p>}
            {error && filter !== "local" && (
              <p className="online-projects-error" role="alert">
                Online: {error}
              </p>
            )}
            {localError && filter !== "online" && (
              <p className="online-projects-error" role="alert">
                Local: {localError}
              </p>
            )}
            {openError && (
              <p className="online-projects-error" role="alert">
                {openError}
              </p>
            )}
            <div className="project-library-table-wrap">
              <table className="project-library-table" aria-label={title}>
                <thead>
                  <tr>
                    <th
                      scope="col"
                      aria-sort={sort === "az" ? "ascending" : "descending"}
                    >
                      <button
                        type="button"
                        onClick={() => setSort(sort === "az" ? "za" : "az")}
                      >
                        Title{" "}
                        <span aria-hidden="true">{sort === "az" ? "↑" : "↓"}</span>
                      </button>
                    </th>
                    <th scope="col">Location</th>
                    <th scope="col">
                      {filter === "local"
                        ? "Last opened"
                        : filter === "online"
                          ? "Expires"
                          : "Last opened / expires"}
                    </th>
                    <th scope="col">
                      <span className="project-library-sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => (
                    <Fragment key={row.key}>
                      <tr>
                        <td>
                          <div className="project-library-name">
                            {row.blocked && row.kind === "online" ? (
                              <LockKeyhole size={17} />
                            ) : row.kind === "local" ? (
                              <FolderOpen size={17} />
                            ) : (
                              <Cloud size={17} />
                            )}
                            <div>
                              <span className="project-library-title" title={row.name}>
                                {row.name}
                              </span>
                              <small title={row.detail}>{row.detail}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className={`project-library-badge ${row.kind}`}>
                            {row.kind === "local" ? "Local" : "Online"}
                          </span>
                        </td>
                        <td className="project-library-date">
                          {row.blocked ? (
                            row.kind === "local" ? (
                              "Not found"
                            ) : (
                              "Key required"
                            )
                          ) : row.date ? (
                            <>
                              <span>
                                {new Date(row.date).toLocaleDateString(uiLocale(), {
                                  month: "short",
                                  day: "numeric",
                                  year: "numeric",
                                })}
                              </span>
                              {filter === "all" && (
                                <small>
                                  {row.kind === "local" ? "Last opened" : "Expires"}
                                </small>
                              )}
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          <div className="project-library-row-actions">
                            <button
                              type="button"
                              disabled={busy || (row.blocked && row.kind === "online")}
                              onClick={() => void reopen(row.key, row.open)}
                              aria-label={`${row.kind === "local" ? (row.blocked ? "Locate" : "Open") : "Reopen"} ${row.name}`}
                            >
                              {opening === row.key
                                ? "Opening…"
                                : row.kind === "local" && row.blocked
                                  ? "Locate…"
                                  : "Open"}
                            </button>
                            {row.localPath && (
                              <button
                                type="button"
                                className="project-library-remove"
                                title="Remove from list — keep files"
                                aria-label={`Remove ${row.name} from list`}
                                disabled={busy}
                                onClick={() => void forgetLocal(row.localPath!)}
                              >
                                <X size={14} />
                              </button>
                            )}
                            {row.onlineId && (
                              <button
                                type="button"
                                className="project-library-delete"
                                title="Delete online copy"
                                aria-label={`Delete online copy of ${row.name}`}
                                disabled={busy}
                                onClick={() => {
                                  setOpenError("");
                                  setConfirmDelete(row.onlineId!);
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {row.onlineId && confirmDelete === row.onlineId && (
                        <tr className="project-library-delete-row">
                          <td colSpan={4}>
                            <div
                              className="project-library-delete-confirm"
                              role="group"
                              aria-label={`Confirm deletion of ${row.name}`}
                            >
                              <div>
                                <strong>Delete “{row.name}” online?</strong>
                                <p>
                                  This cannot be undone. Local files stay on your
                                  computer.
                                </p>
                              </div>
                              <div className="project-library-row-actions">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmDelete(null)}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  className="project-library-delete"
                                  disabled={busy}
                                  onClick={() => void removeOnlineCopy(row.onlineId!)}
                                >
                                  {deleting === row.onlineId
                                    ? "Deleting…"
                                    : "Delete online copy"}
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
              {!fetching && visibleRows.length === 0 && (
                <div className="online-projects-empty">
                  <Folders size={28} />
                  <strong>
                    {query.trim() ? "No matching projects" : "No saved projects"}
                  </strong>
                  <p>
                    {query.trim()
                      ? "Try a different search."
                      : filter === "local"
                        ? "Open a folder to add it to your library."
                        : "Open a local folder or use a shared invite below."}
                  </p>
                </div>
              )}
            </div>
            <div className="project-library-invite-section">
              <button
                type="button"
                className="project-library-invite-toggle"
                aria-expanded={inviteExpanded || joining || Boolean(joinError)}
                aria-controls="project-library-invite-form"
                onClick={() => setInviteExpanded((value) => !value)}
              >
                <Link2 size={15} /> Open with an invite <ChevronDown size={14} />
              </button>
              {(inviteExpanded || joining || joinError) && (
                <form
                  id="project-library-invite-form"
                  className="online-projects-invite"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!busy && invite.trim()) void onJoin(invite.trim());
                  }}
                >
                  <label
                    className="project-library-sr-only"
                    htmlFor="online-project-invite"
                  >
                    Project link or invite
                  </label>
                  <div>
                    <input
                      id="online-project-invite"
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Paste your link or invite"
                      value={invite}
                      disabled={busy}
                      onChange={(event) => setInvite(event.target.value)}
                    />
                    <button type="submit" disabled={busy || !invite.trim()}>
                      {joining ? "Opening…" : "Open"}
                    </button>
                  </div>
                  {waitingMessage && <p role="status">{waitingMessage}</p>}
                  {joining && (
                    <button type="button" onClick={onCancelJoin}>
                      Cancel
                    </button>
                  )}
                  {joinError && (
                    <p className="online-projects-error" role="alert">
                      {joinError}
                    </p>
                  )}
                </form>
              )}
              <p className="online-projects-retention">
                Online copies expire 1 year after creation. Keep a local copy.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
