import { ArrowLeft, RefreshCw } from "lucide-react";
import type { ComponentProps } from "react";
import type { LatexDoExtensionManifest } from "../extensions";
import { ExtensionDetailPanel, ExtensionsSidebar } from "./ExtensionsSidebar";
import "./ExtensionsSettings.css";

/** The extensions, and the page of one of them. */
export function ExtensionsSettings({
  detailsId,
  onShowDetails,
  onRefresh,
  onUninstallExtension,
  onOpenExternal,
  ...list
}: Omit<
  ComponentProps<typeof ExtensionsSidebar>,
  "onShowDetails" | "selectedExtensionId"
> & {
  /** The extension on show; "" is all of them. */
  detailsId: string;
  onShowDetails: (id: string) => void;
  onRefresh: () => void;
  onUninstallExtension: (extension: LatexDoExtensionManifest) => void;
  onOpenExternal: (url: string) => void;
}) {
  const details = list.catalog.extensions.find(({ id }) => id === detailsId);
  return (
    <div className="extensions-settings">
      <div className="extensions-settings-bar">
        {details ? (
          <button
            type="button"
            className="extensions-settings-back"
            onClick={() => onShowDetails("")}
          >
            <ArrowLeft size={14} aria-hidden="true" /> All extensions
          </button>
        ) : (
          <button
            type="button"
            className="small-icon"
            onClick={onRefresh}
            title="Refresh extensions"
            aria-label="Refresh extensions"
            disabled={list.catalogLoading}
          >
            <RefreshCw size={14} className={list.catalogLoading ? "spin" : ""} />
          </button>
        )}
      </div>
      {details ? (
        <ExtensionDetailPanel
          extension={details}
          installed={list.installedExtensionIdSet.has(details.id)}
          onInstallExtension={list.onInstallExtension}
          onUninstallExtension={onUninstallExtension}
          onOpenExternal={onOpenExternal}
        />
      ) : (
        <ExtensionsSidebar {...list} onShowDetails={({ id }) => onShowDetails(id)} />
      )}
    </div>
  );
}
