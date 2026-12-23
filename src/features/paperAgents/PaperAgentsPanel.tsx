import { useState } from "react";
import { ListChecks, X } from "lucide-react";
import { ArtifactsTab } from "./ArtifactsTab";
import { ClaimsTab } from "./ClaimsTab";
import { HotcrpTab } from "./HotcrpTab";
import type { PaperAgentsHost } from "./panelParts";
import { ReferencesTab } from "./ReferencesTab";
import { SubmissionTab } from "./SubmissionTab";
import { VersionsTab } from "./VersionsTab";
import "./PaperAgentsPanel.css";

export const paperAgentTabs = [
  { id: "claims", label: "Citations" },
  { id: "references", label: "New References" },
  { id: "submission", label: "Rules" },
  { id: "artifacts", label: "Data & Code" },
  { id: "versions", label: "Versions" },
  { id: "hotcrp", label: "Upload" },
] as const;
export type PaperAgentTab = (typeof paperAgentTabs)[number]["id"];

/**
 * The checks a paper needs around a submission. It floats over a corner, and
 * a tab keeps working while another one is in front.
 */
export function PaperAgentsPanel({
  tab,
  onTab,
  host,
  onClose,
}: {
  tab: PaperAgentTab;
  onTab: (tab: PaperAgentTab) => void;
  host: PaperAgentsHost;
  onClose: () => void;
}) {
  const [opened, setOpened] = useState<ReadonlySet<PaperAgentTab>>(new Set([tab]));
  const [wish, setWish] = useState("");
  if (!opened.has(tab)) setOpened(new Set([...opened, tab]));

  const content: Record<PaperAgentTab, () => React.ReactNode> = {
    claims: () => (
      <ClaimsTab
        host={host}
        onFindBetter={(sentence) => {
          setWish(sentence);
          onTab("references");
        }}
      />
    ),
    references: () => <ReferencesTab host={host} wish={wish} />,
    submission: () => <SubmissionTab host={host} />,
    artifacts: () => <ArtifactsTab host={host} />,
    versions: () => <VersionsTab host={host} />,
    hotcrp: () => <HotcrpTab host={host} />,
  };

  return (
    <section className="paper-agents" aria-labelledby="paper-agents-title">
      <header>
        <ListChecks size={16} aria-hidden="true" />
        <h2 id="paper-agents-title">Prepare your paper</h2>
        <button type="button" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="paper-agents-tabs" role="tablist" aria-label="Paper checks">
        {paperAgentTabs.map(({ id, label }, index) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`paper-agents-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`paper-agents-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => onTab(id)}
            onKeyDown={(event) => {
              const step =
                event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              event.preventDefault();
              const next =
                paperAgentTabs[
                  (index + step + paperAgentTabs.length) % paperAgentTabs.length
                ]!.id;
              onTab(next);
              document.getElementById(`paper-agents-tab-${next}`)?.focus();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {paperAgentTabs.map(({ id }) =>
        opened.has(id) ? (
          <div
            key={id}
            id={`paper-agents-${id}`}
            role="tabpanel"
            aria-labelledby={`paper-agents-tab-${id}`}
            className="paper-agents-body"
            hidden={tab !== id}
          >
            {content[id]()}
          </div>
        ) : null,
      )}
    </section>
  );
}
