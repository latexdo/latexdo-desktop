import { useEffect, useState } from "react";
import type { HotcrpField } from "../../../electron/hotcrp";
import type { HotcrpCheck } from "../../../electron/paperToolsIpc";
import {
  Badge,
  loadForm,
  saveForm,
  type PaperAgentsHost,
  type Tone,
} from "./panelParts";
import { errorText } from "./useAgentTask";

const tones: Record<"error" | "warning" | "note", { label: string; tone: Tone }> = {
  error: { label: "Problem", tone: "bad" },
  warning: { label: "Warning", tone: "warn" },
  note: { label: "Note", tone: "quiet" },
};

interface Form {
  site: string;
  pid: string;
  field: HotcrpField;
}

export function HotcrpTab({ host }: { host: PaperAgentsHost }) {
  const [form, setForm] = useState<Form>(() =>
    loadForm("hotcrp", host.projectId, { site: "", pid: "", field: "submission" }),
  );
  const [token, setToken] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  /** The PDF that was checked is the one that is uploaded. */
  const [checked, setChecked] = useState<{
    pdf: Uint8Array;
    answer: HotcrpCheck;
  } | null>(null);

  const change = (changes: Partial<Form>) => {
    const next = { ...form, ...changes };
    setForm(next);
    saveForm("hotcrp", host.projectId, next);
    setChecked(null);
    setDone("");
  };

  useEffect(() => {
    let current = true;
    setSaved(false);
    // Asked once typing stops.
    const timer = setTimeout(() => {
      if (!form.site.trim()) return;
      window.latexdo
        .hasHotcrpToken(form.site)
        .then((has) => current && setSaved(has))
        .catch(() => undefined);
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [form.site]);

  const act = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setError("");
    setDone("");
    try {
      await work();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy("");
    }
  };

  const check = () =>
    act("Compiling and checking", async () => {
      setChecked(null);
      if (token.trim()) {
        await window.latexdo.saveHotcrpToken(form.site, token);
        setToken("");
        setSaved(true);
      }
      const pdf = await host.buildPdf();
      setChecked({
        pdf,
        answer: await window.latexdo.checkHotcrpUpload(
          form.site,
          form.pid,
          form.field,
          pdf,
        ),
      });
    });

  const upload = (pdf: Uint8Array) =>
    act("Uploading", async () => {
      const result = await window.latexdo.uploadToHotcrp(
        form.site,
        form.pid,
        form.field,
        pdf,
      );
      if (result.status === "cancelled") return;
      if (result.status === "uploaded") {
        setChecked(null);
        setDone("Uploaded. Open the submission on the site to see the new version.");
        return;
      }
      throw new Error(
        result.messages.map(({ text }) => text).join(" ") ||
          "The site did not accept this version.",
      );
    });

  return (
    <>
      <p>
        Replaces the PDF of a submission you already registered on a HotCRP site. arXiv,
        EasyChair and other systems still need their own website.
      </p>
      <label htmlFor="paper-agents-site">Conference site</label>
      <input
        id="paper-agents-site"
        value={form.site}
        placeholder="https://conf27.hotcrp.com"
        disabled={Boolean(busy)}
        onChange={(event) => change({ site: event.target.value })}
      />
      <label htmlFor="paper-agents-pid">Submission number</label>
      <input
        id="paper-agents-pid"
        inputMode="numeric"
        value={form.pid}
        placeholder="42"
        disabled={Boolean(busy)}
        onChange={(event) => change({ pid: event.target.value })}
      />
      <label htmlFor="paper-agents-field">What to replace</label>
      <select
        id="paper-agents-field"
        value={form.field}
        disabled={Boolean(busy)}
        onChange={(event) => change({ field: event.target.value as HotcrpField })}
      >
        <option value="submission">The submission</option>
        <option value="final">The final version, after acceptance</option>
      </select>
      {saved ? (
        <p className="paper-agents-row">
          Your API token for this site is saved.
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() =>
              void act("Removing the token", async () => {
                await window.latexdo.saveHotcrpToken(form.site, null);
                setSaved(false);
                setChecked(null);
              })
            }
          >
            Remove
          </button>
        </p>
      ) : (
        <>
          <label htmlFor="paper-agents-token">API token</label>
          <input
            id="paper-agents-token"
            type="password"
            autoComplete="off"
            value={token}
            disabled={Boolean(busy)}
            onChange={(event) => setToken(event.target.value)}
          />
          <small>
            On the conference site, open Account settings, then Developer, and create a
            token that may read and write submissions. LatexDo keeps it encrypted on
            this computer.
          </small>
        </>
      )}
      <div className="paper-agents-actions">
        <button
          type="button"
          className={checked?.answer.accepted ? undefined : "paper-agents-primary"}
          disabled={
            Boolean(busy) ||
            !form.site.trim() ||
            !form.pid.trim() ||
            (!saved && !token.trim())
          }
          onClick={() => void check()}
        >
          Check Without Uploading
        </button>
        {checked?.answer.accepted ? (
          <button
            type="button"
            className="paper-agents-primary"
            disabled={Boolean(busy)}
            onClick={() => void upload(checked.pdf)}
          >
            Upload…
          </button>
        ) : null}
      </div>
      {busy ? <p role="status">{busy}…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {done ? <p role="status">{done}</p> : null}
      {checked ? (
        <>
          <p role="status">
            <strong>
              #{checked.answer.paper.pid} {checked.answer.paper.title}
            </strong>
            <br />
            {checked.answer.accepted
              ? "The site would accept this PDF. Nothing was changed yet."
              : "The site would not accept this PDF. Nothing was changed."}
          </p>
          <ul className="paper-agents-list">
            {checked.answer.messages.map((message, index) => (
              <li key={index}>
                <div className="paper-agents-row">
                  <Badge tone={tones[message.level].tone}>
                    {tones[message.level].label}
                  </Badge>
                  <span>{message.text}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}
