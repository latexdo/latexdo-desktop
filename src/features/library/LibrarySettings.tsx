import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import type {
  LibrarySettings as Settings,
  LibrarySettingsState,
} from "../../../electron/library/types";
import { errorText } from "./ui";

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

  useEffect(() => {
    window.latexdo.library.getSettings().then(
      (next) => {
        setState(next);
        setEmail(next.settings.contactEmail);
      },
      (reason: unknown) => setMessage(errorText(reason)),
    );
  }, []);

  if (!state) return <p role="status">{message}</p>;
  const { settings } = state;
  const save = async (changes: Partial<Settings>) => {
    try {
      const next = await window.latexdo.library.saveSettings({
        ...settings,
        ...changes,
      });
      setState(next);
      setMessage(
        changes.contactEmail !== undefined &&
          next.settings.contactEmail !== changes.contactEmail.trim()
          ? "That is not an email address; the previous one was kept."
          : "Saved.",
      );
    } catch (reason) {
      setMessage(errorText(reason));
    }
  };

  return (
    <div className="reflib-settings">
      <h1>Library settings</h1>
      <fieldset className="reflib-choice-group">
        <legend>When a PDF is found</legend>
        <label className="reflib-choice">
          <input
            type="radio"
            name="reflib-pdf-mode"
            checked={settings.pdfMode === "link"}
            onChange={() => void save({ pdfMode: "link" })}
          />
          <span>Keep the link; nothing is downloaded</span>
        </label>
        <label className="reflib-choice">
          <input
            type="radio"
            name="reflib-pdf-mode"
            checked={settings.pdfMode === "store"}
            onChange={() => void save({ pdfMode: "store" })}
          />
          <span>Download a copy, to read offline</span>
        </label>
        <label className="reflib-choice">
          <input
            type="checkbox"
            checked={settings.findPdfOnAdd}
            onChange={(event) => void save({ findPdfOnAdd: event.target.checked })}
          />
          <span>Look for a free PDF when a reference is added</span>
        </label>
      </fieldset>

      <div className="reflib-setting">
        <label htmlFor="reflib-key-pattern">Citation keys of new references</label>
        <select
          id="reflib-key-pattern"
          className="reflib-input"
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
      </div>

      <form
        className="reflib-setting"
        onSubmit={(event) => {
          event.preventDefault();
          void save({ contactEmail: email });
        }}
      >
        <label htmlFor="reflib-contact-email">Contact email (optional)</label>
        <div className="reflib-link-form">
          <input
            id="reflib-contact-email"
            className="reflib-input"
            type="email"
            placeholder="Leave empty to send none"
            value={email}
            onChange={(event) => {
              setMessage("");
              setEmail(event.target.value);
            }}
          />
          <button type="submit" className="reflib-button">
            Save
          </button>
        </div>
        <p className="reflib-muted">
          Crossref and Unpaywall answer faster when they know whom to contact. It is
          sent only to them, and only if you fill it in.
        </p>
      </form>

      <div className="reflib-setting">
        <strong>Where your library is</strong>
        <span className="reflib-code">{state.libraryPath}</span>
        <p className="reflib-muted">
          One file for the references and a folder for the PDFs you keep, on this
          computer only. Back them up like any other file.
        </p>
        <button
          type="button"
          className="reflib-button"
          onClick={() =>
            void window.latexdo.library
              .openFolder()
              .catch((reason: unknown) => setMessage(errorText(reason)))
          }
        >
          <FolderOpen size={14} aria-hidden="true" /> Open the folder
        </button>
      </div>
      <p className="reflib-muted" role="status">
        {message}
      </p>
    </div>
  );
}
