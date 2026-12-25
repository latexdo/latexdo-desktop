import { useEffect, useRef, useState } from "react";
import type {
  LibrarySettings as Settings,
  LibrarySettingsState,
} from "../../../electron/library/types";
import { errorText } from "./ui";
import "./referenceLibrary.css";

const keyPatterns: Array<{
  value: Settings["citationKeyPattern"];
  label: string;
}> = [
  { value: "authorYear", label: "Author and year (vaswani2017)" },
  {
    value: "authorYearTitle",
    label: "Author, year and title word (vaswani2017Attention)",
  },
  {
    value: "authorTitleYear",
    label: "Author, title word and year (vaswaniAttention2017)",
  },
];

/** How the library keeps PDFs and names citations, and where it is. */
export function LibrarySettings() {
  const [state, setState] = useState<LibrarySettingsState | null>(null);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  // Every save sends all settings: a change made before the last one was saved
  // must include it, or it would undo it.
  const latestRef = useRef<Settings | null>(null);

  useEffect(() => {
    const load = async () => {
      const next = await window.latexdo.library.getSettings();
      latestRef.current = next.settings;
      setState(next);
      setEmail(next.settings.contactEmail);
    };
    load().catch((reason: unknown) => setMessage(errorText(reason)));
  }, []);

  if (!state) return <p role="status">{message}</p>;
  const { settings } = state;
  const save = async (changes: Partial<Settings>) => {
    const wanted: Settings = { ...(latestRef.current ?? settings), ...changes };
    latestRef.current = wanted;
    try {
      const next = await window.latexdo.library.saveSettings(wanted);
      // A newer change is on its way: its answer has this one too.
      if (latestRef.current === wanted) latestRef.current = next.settings;
      setState(next);
      setMessage(
        changes.contactEmail !== undefined &&
          next.settings.contactEmail !== changes.contactEmail.trim()
          ? "That is not an email address; the previous one was kept."
          : "Saved.",
      );
    } catch (reason) {
      if (latestRef.current === wanted) latestRef.current = settings;
      setMessage(errorText(reason));
    }
  };

  return (
    <>
      <div className="settings-section-heading">
        <strong>PDFs and citations</strong>
      </div>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Look for a free PDF</strong>
          <small>When a reference is added to the library.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.findPdfOnAdd}
          onChange={(event) => void save({ findPdfOnAdd: event.target.checked })}
        />
      </label>

      <label className="settings-row settings-toggle">
        <span>
          <strong>Download a copy of each PDF</strong>
          <small>To read offline. When off, only the link is kept.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.pdfMode === "store"}
          onChange={(event) =>
            void save({ pdfMode: event.target.checked ? "store" : "link" })
          }
        />
      </label>

      <label className="settings-row">
        <span>
          <strong>Citation keys</strong>
          <small>How new references are named in \cite.</small>
        </span>
        <select
          value={settings.citationKeyPattern}
          onChange={(event) =>
            void save({
              citationKeyPattern: event.target.value as Settings["citationKeyPattern"],
            })
          }
        >
          {keyPatterns.map((pattern) => (
            <option key={pattern.value} value={pattern.value}>
              {pattern.label}
            </option>
          ))}
        </select>
      </label>

      <label className="settings-row">
        <span>
          <strong>Contact email (optional)</strong>
          <small>
            Crossref and Unpaywall answer faster when they know whom to contact. It is
            sent only to them, and only if you fill it in.
          </small>
        </span>
        <input
          type="email"
          className="reflib-settings-email"
          placeholder="Leave empty to send none"
          value={email}
          onChange={(event) => {
            setMessage("");
            setEmail(event.target.value);
          }}
          onBlur={() => {
            if (email.trim() !== settings.contactEmail)
              void save({ contactEmail: email });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </label>

      <div className="settings-row">
        <span>
          <strong>Where your library is</strong>
          <small>
            On this computer only: one file for the references and a folder for the PDFs
            you keep. Back them up like any other file.
          </small>
        </span>
        <div className="reflib-settings-place">
          <code>{state.libraryPath}</code>
          <button
            type="button"
            className="sidebar-mini-action subtle"
            onClick={() =>
              void window.latexdo.library
                .openFolder()
                .catch((reason: unknown) => setMessage(errorText(reason)))
            }
          >
            Open the folder
          </button>
        </div>
      </div>
      <p className="reflib-settings-status" role="status">
        {message}
      </p>
    </>
  );
}
