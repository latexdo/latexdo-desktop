import { DeveloperBadge } from "../features/developer/DeveloperMode";
import React from "react";
import { Camera, FolderDown } from "lucide-react";
import type { ResearcherProfile } from "../features/ai/researcherProfile";
import {
  generateScholarToken,
  tokenCodename,
  type AcademicTitle,
  type ExternalProviderConnection,
  type Gender,
} from "../features/ai/researcherProfile";
import { fetchOrcidProfile, isValidOrcid } from "../features/ai/orcid";
import { profilePictureFrom } from "../features/ai/profilePicture";
import { AccountLibraries } from "./AccountLibraries";
import { ProfileAvatar } from "./ProfileAvatar";
import { Sheet } from "./Sheet";
import "./ProfileDialog.css";

interface ProfileDialogProps {
  profile: ResearcherProfile;
  onChange: (profile: ResearcherProfile) => void;
  onClose: () => void;
  onOpenExternal?: (url: string) => void;
  onImportOverleafProject?: (url: string) => Promise<void>;
  /** Looks the author up and brings their papers into the reference library. */
  onFindPapers?: (author: string) => void;
  /** Shows one of the person's libraries; absent where there are none. */
  onOpenLibrary?: (libraryId: string) => void;
}

const academicTitleOptions: AcademicTitle[] = [
  "",
  "Dr",
  "Prof",
  "Prof. Dr",
  "Mr",
  "Ms",
  "Mx",
];

const genderOptions: { value: Gender; label: string }[] = [
  { value: "", label: "Not set" },
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "undisclosed", label: "Prefer not to disclose" },
];

/** The last path segment of an Overleaf Git link, used as the project's label. */
function overleafProjectLabel(url: string): string {
  return url.replace(/\/+$/, "").split("/").pop() || "Overleaf project";
}

export const ProfileDialog: React.FC<ProfileDialogProps> = ({
  profile,
  onChange,
  onClose,
  onOpenExternal,
  onImportOverleafProject,
  onFindPapers,
  onOpenLibrary,
}) => {
  const orcidLinked = profile.mode === "orcid" && Boolean(profile.orcidId);
  const [orcidOpen, setOrcidOpen] = React.useState(false);
  const [orcidInput, setOrcidInput] = React.useState(profile.orcidId);
  const [fetching, setFetching] = React.useState(false);
  const [error, setError] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  const [overleafOpen, setOverleafOpen] = React.useState(false);
  const [overleafUrl, setOverleafUrl] = React.useState("");
  const [importing, setImporting] = React.useState<string | null>(null);
  const [overleafMessage, setOverleafMessage] = React.useState("");

  const pictureInput = React.useRef<HTMLInputElement>(null);
  const [pictureProblem, setPictureProblem] = React.useState("");
  const latest = React.useRef(profile);
  latest.current = profile;
  const choosePicture = async (file: File | undefined) => {
    if (!file) return;
    setPictureProblem("");
    try {
      const picture = await profilePictureFrom(file);
      onChange({ ...latest.current, picture });
    } catch (err) {
      setPictureProblem(
        err instanceof Error ? err.message : "The picture could not be used.",
      );
    }
  };

  const patch = (part: Partial<ResearcherProfile>) => onChange({ ...profile, ...part });

  const codename = tokenCodename(profile.token);
  const overleafProjects = (profile.externalProviders ?? []).filter(
    (connection) => connection.provider === "overleaf" && connection.projectFetchUrl,
  );

  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(profile.token);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const connectOrcid = async (input = orcidInput) => {
    setError("");
    if (!isValidOrcid(input)) {
      setError("Enter a valid ORCID iD, e.g. 0000-0002-1825-0097.");
      return;
    }
    setFetching(true);
    try {
      const result = await fetchOrcidProfile(input);
      const id = input.match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/)?.[0] ?? input;
      onChange({
        ...profile,
        mode: "orcid",
        orcidId: id,
        displayName: result.name || profile.displayName,
        papers: result.papers,
        papersFetchedAt: Date.now(),
      });
      setOrcidOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reach ORCID.");
    } finally {
      setFetching(false);
    }
  };

  const unlinkOrcid = () => {
    setOrcidInput("");
    patch({ mode: "anonymous", orcidId: "", papers: [], papersFetchedAt: 0 });
  };

  const importOverleaf = async (url: string) => {
    const trimmed = url.trim();
    setOverleafMessage("");
    if (!/^https?:\/\//i.test(trimmed)) {
      setOverleafMessage("Paste the Git link from Overleaf (Menu → Git).");
      return;
    }
    if (!onImportOverleafProject) {
      setOverleafMessage("Importing from Overleaf needs the desktop app.");
      return;
    }
    setImporting(trimmed);
    try {
      await onImportOverleafProject(trimmed);
      const now = Date.now();
      const connection: ExternalProviderConnection = {
        provider: "overleaf",
        username: overleafProjectLabel(trimmed),
        displayName: profile.displayName,
        title: profile.title,
        confirmed: true,
        connectedAt: now,
        updatedAt: now,
        projectFetchUrl: trimmed,
      };
      patch({
        externalProviders: [
          ...(profile.externalProviders ?? []).filter(
            (item) => item.projectFetchUrl !== trimmed,
          ),
          connection,
        ],
      });
      setOverleafUrl("");
      setOverleafOpen(false);
      setOverleafMessage("Project imported and opened.");
    } catch (err) {
      setOverleafMessage(
        err instanceof Error ? err.message : "Could not import the Overleaf project.",
      );
    } finally {
      setImporting(null);
    }
  };

  const forgetOverleafProject = (url: string) =>
    patch({
      externalProviders: (profile.externalProviders ?? []).filter(
        (item) => item.projectFetchUrl !== url,
      ),
    });

  const name = profile.displayName.trim();
  const author = profile.orcidId || name;

  return (
    <Sheet
      label="Account"
      className="account"
      title={name ? [profile.title, name].filter(Boolean).join(" ") : "Your account"}
      subtitle={
        orcidLinked
          ? `ORCID ${profile.orcidId} · ${profile.papers.length} paper${
              profile.papers.length === 1 ? "" : "s"
            }`
          : "Kept on this computer. No sign-in needed."
      }
      picture={
        <button
          type="button"
          className="account-picture"
          aria-label="Change your picture"
          title="Change your picture"
          onClick={() => pictureInput.current?.click()}
        >
          <ProfileAvatar profile={profile} />
          <DeveloperBadge />
          <span className="account-picture-badge" aria-hidden="true">
            <Camera size={14} />
          </span>
        </button>
      }
      onClose={onClose}
      footer={
        <button type="button" className="sheet-main" onClick={onClose}>
          Done
        </button>
      }
    >
      <section className="sheet-group" aria-label="About you">
        <input
          ref={pictureInput}
          type="file"
          accept="image/*"
          hidden
          aria-label="Choose a profile picture"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void choosePicture(file);
          }}
        />
        {pictureProblem ? (
          <p className="account-problem" role="alert">
            {pictureProblem}
          </p>
        ) : null}
        <div className="sheet-rows">
          {profile.picture ? (
            <div className="sheet-row">
              <span className="account-row-label">Picture</span>
              <button
                type="button"
                className="sheet-link"
                onClick={() => patch({ picture: undefined })}
              >
                Remove picture
              </button>
            </div>
          ) : null}
          <label className="sheet-row">
            <span className="account-row-label">Name</span>
            <input
              type="text"
              className="account-input account-name"
              aria-label="Your name"
              placeholder="Your name"
              value={profile.displayName}
              onChange={(e) => patch({ displayName: e.target.value })}
            />
          </label>
          <label className="sheet-row">
            <span className="account-row-label">Title</span>
            <select
              className="account-select"
              aria-label="Title"
              value={profile.title}
              onChange={(e) => patch({ title: e.target.value as AcademicTitle })}
            >
              {academicTitleOptions.map((title) => (
                <option key={title || "none"} value={title}>
                  {title || "None"}
                </option>
              ))}
            </select>
          </label>
          <label className="sheet-row">
            <span className="account-row-label">Gender</span>
            <select
              className="account-select"
              aria-label="Gender"
              value={profile.gender ?? ""}
              onChange={(e) =>
                patch({ gender: (e.target.value || undefined) as Gender | undefined })
              }
            >
              {genderOptions.map(({ value, label }) => (
                <option key={label} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p>
          Your name appears on your comments. Your picture and gender only change how
          your account looks on this computer: they are not sent to the AI.
        </p>
      </section>

      {onOpenLibrary ? (
        <AccountLibraries
          onOpen={onOpenLibrary}
          onFindPapers={onFindPapers && author ? () => onFindPapers(author) : undefined}
        />
      ) : null}

      <section className="sheet-group" aria-label="Bring in your work">
        <h3>Bring in your work</h3>
        <div className="sheet-rows">
          <div className="sheet-row">
            <span className="account-badge" aria-hidden="true">
              iD
            </span>
            <span className="sheet-row-text">
              <strong>ORCID</strong>
              <small>
                {orcidLinked
                  ? "Public record imported. Ownership has not been verified."
                  : "Imports your public name and paper list. This does not sign you in."}
              </small>
            </span>
            {orcidLinked ? (
              <>
                <button
                  type="button"
                  className="sheet-link"
                  onClick={() => void connectOrcid(profile.orcidId)}
                  disabled={fetching}
                >
                  {fetching ? "Refreshing…" : "Refresh"}
                </button>
                <button type="button" className="sheet-link" onClick={unlinkOrcid}>
                  Remove
                </button>
              </>
            ) : orcidOpen ? null : (
              <button
                type="button"
                className="sheet-link"
                aria-label="Import ORCID record"
                onClick={() => setOrcidOpen(true)}
              >
                Import…
              </button>
            )}
          </div>
          {!orcidLinked && orcidOpen ? (
            <div className="sheet-row account-form">
              <input
                type="text"
                className="account-input"
                autoFocus
                aria-label="ORCID iD"
                placeholder="0000-0002-1825-0097"
                value={orcidInput}
                onChange={(e) => setOrcidInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void connectOrcid()}
              />
              <button
                type="button"
                className="sheet-link"
                onClick={() => void connectOrcid()}
                disabled={fetching}
              >
                {fetching ? "Importing…" : "Import record"}
              </button>
              <button
                type="button"
                className="sheet-link"
                title="Create an ORCID iD at orcid.org"
                onClick={() => onOpenExternal?.("https://orcid.org/register")}
              >
                Get an iD
              </button>
            </div>
          ) : null}
          {orcidLinked && profile.papers.length > 0 ? (
            <details className="account-papers">
              <summary className="sheet-row">
                Show my {profile.papers.length} paper
                {profile.papers.length === 1 ? "" : "s"}
              </summary>
              <ul>
                {profile.papers.map((paper, i) => (
                  <li key={i}>
                    {paper.title}
                    {paper.year ? ` (${paper.year})` : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className="sheet-row">
            <FolderDown size={20} strokeWidth={1.7} aria-hidden="true" />
            <span className="sheet-row-text">
              <strong>Overleaf</strong>
              <small>Copies a project here, to work on it offline.</small>
            </span>
            {overleafOpen ? null : (
              <button
                type="button"
                className="sheet-link"
                aria-label="Import from Overleaf"
                onClick={() => setOverleafOpen(true)}
              >
                Import…
              </button>
            )}
          </div>
          {overleafOpen ? (
            <div className="sheet-row account-form">
              <input
                type="url"
                className="account-input"
                autoFocus
                aria-label="Overleaf Git link"
                placeholder="https://git.overleaf.com/…"
                value={overleafUrl}
                onChange={(e) => setOverleafUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void importOverleaf(overleafUrl)}
              />
              <button
                type="button"
                className="sheet-link"
                onClick={() => void importOverleaf(overleafUrl)}
                disabled={importing !== null || !overleafUrl.trim()}
              >
                {importing === overleafUrl.trim() ? "Importing…" : "Import"}
              </button>
            </div>
          ) : null}
          {overleafProjects.length > 0 ? (
            <ul className="account-projects">
              {overleafProjects.map((connection) => {
                const url = connection.projectFetchUrl ?? "";
                return (
                  <li key={url} className="sheet-row">
                    <span className="sheet-row-text" title={url}>
                      <strong>{overleafProjectLabel(url)}</strong>
                    </span>
                    <button
                      type="button"
                      className="sheet-link"
                      disabled={importing !== null}
                      onClick={() => void importOverleaf(url)}
                    >
                      {importing === url ? "Fetching…" : "Fetch again"}
                    </button>
                    <button
                      type="button"
                      className="sheet-link"
                      onClick={() => forgetOverleafProject(url)}
                    >
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
        {error ? (
          <p className="account-problem" role="alert">
            {error}
          </p>
        ) : null}
        {overleafMessage ? <p role="status">{overleafMessage}</p> : null}
      </section>

      <section className="sheet-group" aria-label="Privacy">
        <h3>Privacy</h3>
        <div className="sheet-rows">
          <label className="sheet-row">
            <span className="sheet-row-text">
              <strong>Personalize the AI</strong>
              <small>The assistant knows your name and paper titles.</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="account-switch"
              aria-label="Personalize the AI"
              checked={profile.includeInContext}
              onChange={(e) => patch({ includeInContext: e.target.checked })}
            />
          </label>
          <div className="sheet-row">
            <span className="sheet-row-text">
              <strong>Anonymous ID</strong>
              <code title={profile.token}>{codename}</code>
            </span>
            <button
              type="button"
              className="sheet-link"
              onClick={() => void copyToken()}
              aria-label="Copy anonymous ID"
            >
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              className="sheet-link"
              onClick={() => patch({ token: generateScholarToken() })}
              aria-label="New anonymous ID"
            >
              New
            </button>
          </div>
        </div>
      </section>
    </Sheet>
  );
};
