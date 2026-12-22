import React from "react";
import type { WhatsNewResult } from "../types";
import { isMajorUpgrade } from "../features/pdf/updateFormatting";
import { WhatsNewModal } from "./WhatsNewModal";
import { WhatsNewTour, whatsNewTourMajor } from "./WhatsNewTour";

export interface WhatsNewProps {
  result: WhatsNewResult;
  onClose: () => void;
  onViewFullNotes: () => void;
}

/**
 * The slides for a new major version, and the list of changes for every other
 * update. Opened from the menu, the slides come first and lead to the list.
 */
export const WhatsNew: React.FC<WhatsNewProps> = ({
  result,
  onClose,
  onViewFullNotes,
}) => {
  const { fromVersion, toVersion } = result;
  const upgraded = isMajorUpgrade(fromVersion, toVersion);
  const [tour, setTour] = React.useState(
    Number.parseInt(toVersion, 10) === whatsNewTourMajor &&
      (upgraded || !result.shouldPresent),
  );
  if (tour) {
    return (
      <WhatsNewTour
        fromVersion={upgraded ? fromVersion : null}
        onClose={onClose}
        onShowAll={() => setTour(false)}
      />
    );
  }
  return (
    <WhatsNewModal
      fromVersion={fromVersion}
      toVersion={toVersion}
      currentCommit={result.currentCommit}
      releases={result.releases}
      notesAvailable={result.notesAvailable}
      buildChanges={result.buildChanges}
      buildChangesSinceUpdate={result.buildChangesSinceUpdate}
      onClose={onClose}
      onViewFullNotes={onViewFullNotes}
    />
  );
};
