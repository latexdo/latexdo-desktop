import React from "react";
import type { WhatsNewResult } from "../types";
import { isMajorUpgrade } from "../features/pdf/updateFormatting";
import { WhatsNewHighlights, whatsNewHighlightsMajor } from "./WhatsNewHighlights";
import { WhatsNewModal } from "./WhatsNewModal";

export interface WhatsNewProps {
  result: WhatsNewResult;
  onClose: () => void;
  onViewFullNotes: () => void;
}

/**
 * The highlights of a new major version, and the list of changes for every other
 * update. Opened from the menu, the highlights come first and lead to the list.
 */
export const WhatsNew: React.FC<WhatsNewProps> = ({
  result,
  onClose,
  onViewFullNotes,
}) => {
  const { fromVersion, toVersion } = result;
  const upgraded = isMajorUpgrade(fromVersion, toVersion);
  const [highlights, setHighlights] = React.useState(
    Number.parseInt(toVersion, 10) === whatsNewHighlightsMajor &&
      (upgraded || !result.shouldPresent),
  );
  if (highlights) {
    return (
      <WhatsNewHighlights
        upgraded={upgraded}
        onClose={onClose}
        onShowAll={() => setHighlights(false)}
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
