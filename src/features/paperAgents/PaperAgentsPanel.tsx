import { useEffect, useRef, useState } from "react";
import { Compass, Database, Link2, Ruler, Tag, X } from "lucide-react";
import { ArtifactsTab } from "./ArtifactsTab";
import { ClaimsTab } from "./ClaimsTab";
import type { PaperAgentsHost } from "./panelParts";
import { ReferencesTab } from "./ReferencesTab";
import { SubmissionTab } from "./SubmissionTab";
import { VersionsTab } from "./VersionsTab";
import "./PaperAgentsPanel.css";

export const paperAgentTabs = [
  {
    id: "claims",
    label: "Citations",
    icon: Link2,
    about: "Do the papers you cite say what you write?",
  },
  {
    id: "references",
    label: "New References",
    icon: Compass,
    about: "Find real papers that are missing",
  },
  {
    id: "submission",
    label: "Rules",
    icon: Ruler,
    about: "Compare your paper with the call for papers",
  },
  {
    id: "artifacts",
    label: "Data & Code",
    icon: Database,
    about: "Test the links to your data and code",
  },
  {
    id: "versions",
    label: "Versions",
    icon: Tag,
    about: "Keep and compare what you submitted",
  },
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
  hidden,
}: {
  tab: PaperAgentTab;
  onTab: (tab: PaperAgentTab) => void;
  host: PaperAgentsHost;
  onClose: () => void;
  /** Another place is in front. What runs here goes on. */
  hidden?: boolean;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panel.current?.focus(), []);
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
  };

  return (
    <section
      ref={panel}
      className="paper-agents"
      aria-labelledby="paper-agents-title"
      tabIndex={-1}
      hidden={hidden}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="paper-agents-side">
        <h2 id="paper-agents-title">Prepare your paper</h2>
        <div
          className="paper-agents-tabs"
          role="tablist"
          aria-label="Paper checks"
          aria-orientation="vertical"
        >
          {paperAgentTabs.map(({ id, label, icon: Icon, about }, index) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`paper-agents-tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`paper-agents-${id}`}
              title={about}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => onTab(id)}
              onKeyDown={(event) => {
                const step =
                  event.key === "ArrowDown" || event.key === "ArrowRight"
                    ? 1
                    : event.key === "ArrowUp" || event.key === "ArrowLeft"
                      ? -1
                      : 0;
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
              <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        className="paper-agents-close"
        aria-label="Close"
        onClick={onClose}
      >
        <X size={16} />
      </button>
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
