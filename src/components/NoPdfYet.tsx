import { useEffect, useState } from "react";
import { useAppIconUrl } from "../app/appIcon";
import "./NoPdfYet.css";

const isMac = /mac/i.test(`${navigator.platform} ${navigator.userAgent}`);

/** The keys that compile: the menu's, which the person may have changed. */
function useCompileKeys(): string {
  const [keys, setKeys] = useState("");
  useEffect(() => {
    let gone = false;
    void window.latexdo
      .getMenuShortcuts()
      .then((shortcuts) => {
        if (gone) return;
        // The browser version has no menu; there, saving compiles.
        if (!shortcuts.length) setKeys(isMac ? "⌘S" : "Ctrl+S");
        else setKeys(shortcuts.find(({ id }) => id === "build.compile")?.keys ?? "");
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);
  return keys;
}

/**
 * The PDF's place before there is one: the pale logo that CompilingScene then
 * fills, in the same spot, so making the PDF starts from what is on screen.
 */
export function NoPdfYet({
  failed,
  canCompile,
  onCompile,
  onShowProblems,
}: {
  failed: boolean;
  canCompile: boolean;
  onCompile: () => void;
  onShowProblems: () => void;
}) {
  const appIconUrl = useAppIconUrl();
  const keys = useCompileKeys();
  return (
    <div className="no-pdf">
      <img src={appIconUrl} alt="" draggable={false} />
      <div className="no-pdf-words">
        <strong>{failed ? "Your PDF could not be made" : "No PDF yet"}</strong>
        <span>
          {failed
            ? "See what went wrong, then try again."
            : "Your pages will appear here."}
        </span>
        <div className="no-pdf-actions">
          {failed ? (
            <button type="button" className="no-pdf-main" onClick={onShowProblems}>
              Show Problems
            </button>
          ) : null}
          <button
            type="button"
            className={failed ? "" : "no-pdf-main"}
            disabled={!canCompile}
            onClick={onCompile}
          >
            {failed ? "Try Again" : "Make PDF"}
            {keys ? <kbd aria-hidden="true">{keys}</kbd> : null}
          </button>
        </div>
      </div>
    </div>
  );
}
