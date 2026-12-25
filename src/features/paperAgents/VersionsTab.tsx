import { Tag } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { PaperVersion } from "../../../electron/paperVersions";
import { uiLocale } from "../../uiLocale";
import { Intro, type PaperAgentsHost } from "./panelParts";
import { errorText } from "./useAgentTask";

const ideas = ["Submitted", "After rebuttal", "Camera-ready"];

/** "After rebuttal (ICSE)" → "after-rebuttal-icse", a name Git accepts. */
export function versionTag(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[-.]+|[-.]+$/g, "")
    .replace(/\.lock$/, "")
    .slice(0, 100);
}

export function VersionsTab({ host }: { host: PaperAgentsHost }) {
  const { projectId } = host;
  const [versions, setVersions] = useState<PaperVersion[] | null>(null);
  const [tracked, setTracked] = useState<boolean | null>(null);
  const [remote, setRemote] = useState(false);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const info = await window.latexdo.getGitRepositoryInfo(projectId);
      setRemote(info.remotes.length > 0);
      setVersions(await window.latexdo.listPaperVersions(projectId));
      setTracked(true);
    } catch (reason) {
      const text = errorText(reason);
      setTracked(false);
      // Not a repository yet is the normal start, not an error.
      if (!/not a git repository/i.test(text)) setError(text);
    }
  }, [projectId]);
  useEffect(() => void load(), [load]);

  const act = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setMessage((await work()) ?? "");
      await load();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const tag = versionTag(name);
  const create = () =>
    act(async () => {
      await host.saveAll();
      const done = await window.latexdo.runGitAction(projectId, {
        kind: "create-version",
        tag,
        title: name.trim(),
        notes,
      });
      setName("");
      setNotes("");
      return done.message;
    });

  return (
    <>
      <Intro icon={Tag} title="Keep a version">
        Give the paper as it is now a name, such as “Submitted”, and come back to it
        later. Each version is a Git tag.
      </Intro>
      {tracked === false ? (
        <div className="paper-agents-actions">
          <button
            type="button"
            className="paper-agents-primary"
            disabled={busy}
            onClick={() =>
              void act(
                async () =>
                  (await window.latexdo.runGitAction(projectId, { kind: "init" }))
                    .message,
              )
            }
          >
            Start Keeping Versions
          </button>
        </div>
      ) : null}
      {tracked ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (tag && !busy) void create();
          }}
        >
          <div className="paper-agents-fields">
            <label htmlFor="paper-agents-version">Name</label>
            <input
              id="paper-agents-version"
              value={name}
              maxLength={100}
              list="paper-agents-version-ideas"
              placeholder="Submitted to ICSE 2027"
              onChange={(event) => setName(event.target.value)}
            />
            <datalist id="paper-agents-version-ideas">
              {ideas.map((idea) => (
                <option key={idea} value={idea} />
              ))}
            </datalist>
            <label htmlFor="paper-agents-notes">Notes</label>
            <textarea
              id="paper-agents-notes"
              rows={3}
              value={notes}
              placeholder="Optional: what changed since the last version"
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
          <small className="paper-agents-note">
            Saves and commits every change in the project folder first.
          </small>
          <div className="paper-agents-actions">
            <button
              type="submit"
              className="paper-agents-primary"
              disabled={busy || !tag}
            >
              Save This Version
            </button>
          </div>
        </form>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {versions?.length ? (
        <ul className="paper-agents-list">
          {versions.map((version) => (
            <li key={version.name}>
              <p>
                <strong>{version.title || version.name}</strong>
              </p>
              <small>
                {[
                  version.createdAt
                    ? new Date(version.createdAt).toLocaleString(uiLocale(), {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })
                    : "",
                  version.author,
                  version.name,
                  version.commit.slice(0, 7),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              {version.notes ? (
                <p className="paper-agents-notes">{version.notes}</p>
              ) : null}
              <div className="paper-agents-actions">
                <button
                  type="button"
                  onClick={() =>
                    host.comparePdf(version.commit, version.title || version.name)
                  }
                >
                  Compare PDF with Now
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      const saved = await window.latexdo.exportPaperVersion(
                        projectId,
                        version.commit,
                        version.name,
                      );
                      return saved ? `Saved ${saved}` : null;
                    })
                  }
                >
                  Save Files…
                </button>
                {remote ? (
                  <button
                    type="button"
                    disabled={busy}
                    title="Push this version's tag to your remote repository"
                    onClick={() =>
                      void act(
                        async () =>
                          (
                            await window.latexdo.runGitAction(projectId, {
                              kind: "push-version",
                              tag: version.name,
                            })
                          ).message,
                      )
                    }
                  >
                    Push
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : tracked ? (
        <p>No versions yet.</p>
      ) : null}
    </>
  );
}
