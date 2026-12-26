import { useId, useMemo, useRef, useState } from "react";
import {
  Check,
  ClipboardList,
  Copy,
  Download,
  FileUp,
  ListPlus,
  Pencil,
  Plus,
  Square,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { AiConfig } from "../../ai/aiConfig";
import { textLimit, useAgentTask } from "../../paperAgents/useAgentTask";
import type { PdfAnnotation } from "../domain/PdfAnnotation";
import type { ResearchDocument } from "../domain/ResearchDocument";
import type { NotePlace } from "../reader/notePlaces";
import { downloadTextFile, pdfReviewFileName } from "../reader/ResearchReviewExport";
import {
  inGroups,
  mergeMessages,
  readPlacements,
  withoutAi,
  type ReviewerNote,
} from "./mergeNotes";
import {
  changed,
  emptyForm,
  formText,
  loadForm,
  moved,
  newNotes,
  onTemplate,
  openSections,
  saveForm,
  stillOpen,
  without,
  withPlaced,
  type FilledForm,
  type FormItem,
} from "./reviewForm";
import {
  commonForm,
  deleteTemplate,
  lastTemplate,
  readForm,
  reviewTemplates,
  saveTemplate,
  type FormSection,
  type ReviewTemplate,
} from "./reviewTemplate";
import "./reviewForm.css";

const nameOf = (text: string) => readForm(text)[0]?.heading.slice(0, 40) ?? "My form";

/** Paste the form, or open it: that is all there is to set up. */
function TemplateEditor({
  template,
  onDone,
  onCancel,
}: {
  template: ReviewTemplate | null;
  onDone: (template: ReviewTemplate) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(template?.name ?? "");
  const [text, setText] = useState(template?.text ?? "");
  const file = useRef<HTMLInputElement>(null);
  const found = useMemo(() => readForm(text), [text]);
  return (
    <div className="review-template">
      {template ? null : (
        <>
          <ClipboardList size={38} strokeWidth={1.4} aria-hidden="true" />
          <strong>Your review form</strong>
          <p>Paste it once. Your notes go in.</p>
        </>
      )}
      <textarea
        aria-label="Review form"
        placeholder={"Summary:\nStrengths:\nWeaknesses:\n…"}
        value={text}
        rows={9}
        onChange={(event) => setText(event.target.value)}
      />
      {found.length ? (
        <ul className="review-template-found" aria-label="Sections found">
          {found.map(({ id, heading }) => (
            <li key={id}>{heading}</li>
          ))}
        </ul>
      ) : (
        <div className="review-template-start">
          <button type="button" onClick={() => file.current?.click()}>
            <FileUp size={14} aria-hidden="true" />
            Open a file
          </button>
          <button type="button" onClick={() => setText(commonForm)}>
            <ListPlus size={14} aria-hidden="true" />
            Usual form
          </button>
          <input
            ref={file}
            type="file"
            accept=".txt,.md,text/plain,text/markdown"
            hidden
            onChange={(event) => {
              const [chosen] = event.target.files ?? [];
              event.target.value = "";
              if (!chosen) return;
              void chosen.text().then((content) => {
                setText(content);
                setName((current) => current || chosen.name.replace(/\.\w+$/, ""));
              });
            }}
          />
        </div>
      )}
      {found.length ? (
        <>
          <input
            aria-label="Name of the form"
            placeholder="Name"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
          <div className="pdf-review-actions">
            {onCancel ? (
              <button type="button" onClick={onCancel}>
                Cancel
              </button>
            ) : null}
            <button
              type="button"
              className="primary"
              onClick={() =>
                onDone({
                  id: template?.id ?? `form-${Date.now().toString(36)}`,
                  name: name.trim() || nameOf(text),
                  text,
                })
              }
            >
              Use this form
            </button>
          </div>
        </>
      ) : onCancel ? (
        <div className="pdf-review-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Item({
  item,
  place,
  sections,
  onShow,
  onChange,
  onMove,
  onRemove,
}: {
  item: FormItem;
  place: string | null;
  sections: readonly FormSection[];
  onShow?: () => void;
  onChange: (part: Partial<FormItem>) => void;
  onMove: (section: string | null) => void;
  onRemove: () => void;
}) {
  const tidied = !item.edited && item.text !== item.original;
  return (
    <li className="review-item">
      <textarea
        aria-label={item.page ? `Note from page ${item.page}` : "Note"}
        value={item.text}
        rows={1}
        onChange={(event) => onChange({ text: event.target.value, edited: true })}
      />
      <div className="review-item-tools">
        {item.page ? (
          <button
            type="button"
            className="review-item-page"
            title="Show in the paper"
            onClick={onShow}
          >
            p. {item.page}
          </button>
        ) : null}
        {tidied ? (
          <button
            type="button"
            title={`Use my exact words: ${item.original}`}
            aria-label="Use my exact words"
            onClick={() => onChange({ text: item.original, edited: true })}
          >
            <Undo2 size={13} aria-hidden="true" />
          </button>
        ) : null}
        <select
          aria-label="Move to"
          title="Move to"
          value={place ?? ""}
          onChange={(event) => onMove(event.target.value || null)}
        >
          {place ? null : <option value="">Choose a place</option>}
          {sections.map(({ id, heading }) => (
            <option key={id} value={id}>
              {heading}
            </option>
          ))}
        </select>
        <button
          type="button"
          title="Leave out"
          aria-label="Leave out"
          onClick={onRemove}
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/** The reviewer's form, filled in with the reviewer's notes. */
export function ReviewFormPane({
  document,
  annotations,
  places,
  config,
  ready,
  onShowNote,
}: {
  document: ResearchDocument;
  annotations: readonly PdfAnnotation[];
  places?: Readonly<Record<string, NotePlace>>;
  config: AiConfig;
  ready: boolean;
  onShowNote?: (id: string) => void;
}) {
  const task = useAgentTask(config);
  const labels = useId();
  const templates = reviewTemplates.use();
  const [form, setForm] = useState<FilledForm | null>(() => {
    const kept = loadForm(document.id);
    if (kept) return kept;
    const all = reviewTemplates.get();
    const template = all.find(({ id }) => id === lastTemplate.get()) ?? all[0];
    return template ? emptyForm(template) : null;
  });
  const latest = useRef(form);
  const [editing, setEditing] = useState<"no" | "this" | "new">("no");
  const [copied, setCopied] = useState(false);
  const [said, setSaid] = useState("");
  const change = (next: FilledForm) => {
    latest.current = next;
    setForm(next);
    if (!saveForm(document.id, next))
      setSaid("This computer has no room to keep the form. Copy it before you leave.");
  };
  const templateText = form?.template.text ?? "";
  const sections = useMemo(() => readForm(templateText), [templateText]);

  const use = (template: ReviewTemplate) => {
    const current = latest.current;
    change(current ? onTemplate(current, template) : emptyForm(template));
    lastTemplate.set(template.id);
    setEditing("no");
  };

  if (!form || editing !== "no")
    return (
      <div className="pdf-review-pane">
        <TemplateEditor
          template={editing === "this" ? (form?.template ?? null) : null}
          onDone={(template) => {
            saveTemplate(template);
            use(template);
          }}
          onCancel={form ? () => setEditing("no") : undefined}
        />
      </div>
    );

  const notes: ReviewerNote[] = annotations.flatMap(({ id, pageNumber, comment }) =>
    comment?.trim() ? [{ id, page: pageNumber, text: comment.trim() }] : [],
  );
  const fresh = newNotes(form, notes);
  const waiting = openSections(form, sections);
  const started =
    form.loose.length > 0 ||
    Object.values(form.items).some((items) => items.length > 0) ||
    Object.values(form.own).some((text) => text.trim());

  const fill = () => {
    setSaid("");
    // What is plain to see is there at once; the AI then does the rest.
    change(withPlaced(form, withoutAi(fresh, sections)));
    if (!ready) return;
    void task.start(async (run, note) => {
      note("Tidying your notes");
      let alone = false;
      for (const group of inGroups(fresh, textLimit(config) / 3)) {
        const messages = mergeMessages(group, sections);
        const ask = () => run.ask(messages, { quick: true });
        let placed = readPlacements(await ask(), group, sections);
        if (run.isStopped()) return;
        placed ??= readPlacements(await ask(), group, sections);
        if (run.isStopped()) return;
        alone ||= !placed;
        // What the reviewer touched meanwhile is theirs.
        if (placed)
          change(withPlaced(latest.current!, stillOpen(latest.current!, placed)));
      }
      if (alone)
        setSaid("The AI gave no usable answer. Your notes were sorted by their words.");
    });
  };

  const items = (list: readonly FormItem[], place: string | null) =>
    list.length ? (
      <ul className="review-items">
        {list.map((item) => (
          <Item
            key={item.note}
            item={item}
            place={place}
            sections={sections}
            onShow={() => onShowNote?.(item.note)}
            onChange={(part) => change(changed(form, item.note, part))}
            onMove={(section) =>
              change(moved(form, { ...item, edited: true }, section))
            }
            onRemove={() =>
              change({ ...without(form, item.note), left: [...form.left, item.note] })
            }
          />
        ))}
      </ul>
    ) : null;

  const known = templates.some(({ id }) => id === form.template.id);
  return (
    <div className="pdf-review-pane">
      <div className="pdf-review-head">
        <select
          aria-label="Form"
          value={form.template.id}
          onChange={(event) => {
            const next = templates.find(({ id }) => id === event.target.value);
            if (next) use(next);
          }}
        >
          {known ? null : (
            <option value={form.template.id}>{form.template.name}</option>
          )}
          {templates.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button
          type="button"
          title="Change this form"
          aria-label="Change this form"
          onClick={() => setEditing("this")}
        >
          <Pencil size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          title="Another form"
          aria-label="Another form"
          onClick={() => setEditing("new")}
        >
          <Plus size={14} aria-hidden="true" />
        </button>
        {known && templates.length > 1 ? (
          <button
            type="button"
            title="Delete this form"
            aria-label="Delete this form"
            onClick={() => {
              if (!window.confirm(`Delete the form “${form.template.name}”?`)) return;
              // The review that is open keeps the form it was written on.
              deleteTemplate(form.template.id);
            }}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          title={copied ? "Copied" : "Copy the review"}
          aria-label="Copy my review"
          disabled={!started}
          onClick={() => {
            void navigator.clipboard
              ?.writeText(formText(form, sections, places))
              .then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              });
          }}
        >
          {copied ? (
            <Check size={14} aria-hidden="true" />
          ) : (
            <Copy size={14} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          title="Save as text"
          aria-label="Save my review as text"
          disabled={!started}
          onClick={() =>
            downloadTextFile(
              pdfReviewFileName(document),
              `${formText(form, sections, places)}\n`,
            )
          }
        >
          <Download size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="review-form">
        {form.loose.length ? (
          <section className="review-loose">
            <h4>Where do these go?</h4>
            {items(form.loose, null)}
          </section>
        ) : null}
        {sections.map(({ id, heading, guide, rating }) => (
          <section key={id}>
            <h4 id={`${labels}-${id}`} title={guide || undefined}>
              {heading}
            </h4>
            {items(form.items[id] ?? [], id)}
            <textarea
              className="review-own"
              aria-labelledby={`${labels}-${id}`}
              placeholder={rating ? "Yours to give" : "Write here"}
              value={form.own[id] ?? ""}
              rows={1}
              onChange={(event) =>
                change({ ...form, own: { ...form.own, [id]: event.target.value } })
              }
            />
          </section>
        ))}
      </div>

      {task.error ? <p role="alert">{task.error}</p> : null}
      {said ? (
        <p className="review-said" role="status">
          {said}
        </p>
      ) : null}
      <div className="pdf-review-actions">
        {task.running ? (
          <>
            <span role="status">{task.note || "Working"}…</span>
            <button type="button" onClick={task.stop}>
              <Square size={12} aria-hidden="true" />
              Stop
            </button>
          </>
        ) : fresh.length ? (
          <button type="button" className="primary" onClick={fill}>
            <ListPlus size={14} aria-hidden="true" />
            {started ? "Add" : "Put in"} my {fresh.length} {started ? "new " : ""}
            {fresh.length === 1 ? "note" : "notes"}
          </button>
        ) : (
          <span>
            {notes.length || started
              ? waiting.length
                ? `${waiting.length} still open`
                : "Every section is filled in"
              : "Select text in the paper to write a note."}
          </span>
        )}
      </div>
      <small>
        {!ready
          ? "Sorted on this computer, without AI."
          : config.provider === "cloud"
            ? "The AI only sorts your notes. It gets them and your form, not the paper."
            : "The AI only sorts your notes. It adds nothing."}
      </small>
    </div>
  );
}
