import React from "react";
import type { BuildChangeNote, ReleaseNotesDocument } from "../types";
import { formatBuildLabel } from "../features/pdf/updateFormatting";
import { Sheet } from "./Sheet";

export interface WhatsNewModalProps {
  fromVersion: string | null;
  toVersion: string;
  currentCommit?: string | null;
  releases: ReleaseNotesDocument[];
  notesAvailable: boolean;
  /** Changes in this build since the one installed before the update. */
  buildChanges?: BuildChangeNote[];
  /** True when buildChanges came with the last update rather than recently. */
  buildChangesSinceUpdate?: boolean;
  onClose: () => void;
  onViewFullNotes: () => void;
}

const buildChangeLabel: Record<BuildChangeNote["kind"], string> = {
  new: "New",
  fixed: "Fixed",
  improved: "Improved",
};

function whatsNewHeaderText(
  fromVersion: string | null,
  releases: ReleaseNotesDocument[],
): string | null {
  if (!fromVersion) return null;
  if (releases.length > 1) {
    return `You've updated from ${fromVersion}. Here's what changed.`;
  }
  return `You've updated from ${fromVersion}.`;
}

export function WhatsNewModal({
  fromVersion,
  toVersion,
  currentCommit,
  releases,
  notesAvailable,
  buildChanges = [],
  buildChangesSinceUpdate = false,
  onClose,
  onViewFullNotes,
}: WhatsNewModalProps) {
  const showNotes = notesAvailable && releases.length > 0;
  const sameVersionUpdate = fromVersion === toVersion;
  const headerText = sameVersionUpdate
    ? "You've updated to a newer build of this version."
    : whatsNewHeaderText(fromVersion, releases);
  const buildLabel = formatBuildLabel(toVersion, currentCommit);
  const showVersionNotes = showNotes && !sameVersionUpdate;

  return (
    <Sheet
      title={<>What&rsquo;s new in LatexDo {buildLabel}</>}
      subtitle={headerText}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sheet-main" onClick={onClose} autoFocus>
            Continue
          </button>
          <button
            type="button"
            className="sheet-link"
            onClick={onViewFullNotes}
            disabled={!showNotes}
          >
            View full release notes
          </button>
        </>
      }
    >
      {buildChanges.length ? (
        <section
          className="whats-new-release"
          aria-label={
            buildChangesSinceUpdate ? "Changes in this update" : "Recent changes"
          }
        >
          <h3>{buildChangesSinceUpdate ? "In this update" : "Recent changes"}</h3>
          <ul className="whats-new-build-changes">
            {buildChanges.map((change, index) => (
              <li key={`${change.kind}-${index}`}>
                <span className={`whats-new-change-kind ${change.kind}`}>
                  {buildChangeLabel[change.kind]}
                </span>
                <span>{change.text}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {showVersionNotes ? (
        releases.map((release, index) => (
          <WhatsNewReleaseSection
            key={release.version}
            release={release}
            prominent={index === 0}
          />
        ))
      ) : !buildChanges.length ? (
        <div className="whats-new-fallback">
          <p>
            <strong>LatexDo {buildLabel} is installed.</strong>
          </p>
          {fromVersion && !sameVersionUpdate ? (
            <p>You&rsquo;ve successfully updated from {fromVersion}.</p>
          ) : null}
          <p>
            {sameVersionUpdate
              ? "No build-specific changes are available for this update."
              : "Release notes aren’t available right now."}
          </p>
        </div>
      ) : null}
    </Sheet>
  );
}

function WhatsNewReleaseSection({
  release,
  prominent,
}: {
  release: ReleaseNotesDocument;
  prominent: boolean;
}) {
  return (
    <section className="whats-new-release" aria-label={`Release ${release.version}`}>
      <h3
        className={
          prominent
            ? "whats-new-release-title whats-new-release-title--current"
            : "whats-new-release-title"
        }
      >
        LatexDo {release.version}
      </h3>
      {release.summary ? (
        <p className="whats-new-release-summary">{release.summary}</p>
      ) : null}
      {release.highlights.length > 0 ? (
        <ul className="whats-new-highlights">
          {release.highlights.map((highlight) => (
            <li key={highlight.id} className="whats-new-highlight">
              <strong>{highlight.title}</strong>
              {highlight.description ? <span>{highlight.description}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {release.fixes && release.fixes.length > 0 ? (
        <ul className="whats-new-fixes">
          {release.fixes.map((fix, index) => (
            <li key={`${release.version}-fix-${index}`}>{fix}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
