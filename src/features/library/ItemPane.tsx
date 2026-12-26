import { useState, type ReactNode } from "react";
import {
  ArchiveRestore,
  BookOpen,
  BookOpenCheck,
  ChevronDown,
  ExternalLink,
  FileSearch,
  FileSignature,
  FileText,
  FileUp,
  FolderOpen,
  Globe,
  HardDriveDownload,
  Link2,
  Paperclip,
  Plus,
  Quote,
  RefreshCw,
  Trash2,
  Waypoints,
  X,
} from "lucide-react";
import {
  creatorRoles,
  itemTypes,
  type Attachment,
  type Collection,
  type Creator,
  type EditableField,
  type Item,
  type ItemChanges,
  type LibraryInfo,
} from "../../../electron/library/types";
import { errorText, IconButton, LoadingLine } from "./ui";
import { CommentsRows } from "./CommentsMenu";
import { ProgressRing } from "./ReadingProgress";
import {
  bytes,
  dateTime,
  folderPath,
  progressOf,
  readableAttachment,
  shortReference,
  typeLabels,
} from "./view";

const sourceLabels: Record<Attachment["source"], string> = {
  doi: "publisher",
  url: "the item's page",
  oa: "open-access copy",
  arxiv: "arXiv",
  pmc: "PubMed Central",
  user: "added by you",
};

const versionLabels: Record<NonNullable<Attachment["version"]>, string> = {
  submittedVersion: "submitted version (preprint)",
  acceptedVersion: "accepted manuscript",
  publishedVersion: "published version",
};

type FieldSpec = {
  field: EditableField;
  label: string;
  code?: boolean;
};

const closedKey = "latexdo.library.closedSections";

function closedSections(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(closedKey) ?? "[]");
    return Array.isArray(saved) ? saved.map(String) : [];
  } catch {
    return [];
  }
}

/** A part of the details that folds away, and stays folded for every item. */
function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => !closedSections().includes(id));
  return (
    <details
      className="reflib-section"
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (next === open) return;
        setOpen(next);
        const others = closedSections().filter((entry) => entry !== id);
        localStorage.setItem(
          closedKey,
          JSON.stringify(next ? others : [...others, id]),
        );
      }}
    >
      <summary>
        <h3>{title}</h3>
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      {children}
    </details>
  );
}

/** Which fields an item type shows, in reading order. */
function fieldsFor(type: Item["type"]): FieldSpec[] {
  const container: Partial<Record<Item["type"], string>> = {
    "article-journal": "Journal",
    "paper-conference": "Proceedings",
    chapter: "Book title",
    book: "Series",
    report: "Series",
  };
  const publisher: Partial<Record<Item["type"], string>> = {
    thesis: "University",
    report: "Institution",
    preprint: "Repository",
    webpage: "Website",
  };
  const list: FieldSpec[] = [];
  if (container[type]) list.push({ field: "containerTitle", label: container[type]! });
  list.push({ field: "date", label: "Date" });
  if (
    ["article-journal", "paper-conference", "chapter", "book", "report"].includes(type)
  ) {
    list.push({ field: "volume", label: "Volume" });
  }
  if (type === "article-journal" || type === "report")
    list.push({ field: "issue", label: type === "report" ? "Number" : "Issue" });
  if (["article-journal", "paper-conference", "chapter"].includes(type))
    list.push({ field: "pages", label: "Pages" });
  if (type === "book" || type === "chapter")
    list.push({ field: "edition", label: "Edition" });
  list.push({ field: "publisher", label: publisher[type] ?? "Publisher" });
  if (["book", "chapter", "thesis", "report", "paper-conference"].includes(type))
    list.push({ field: "place", label: "Place" });
  list.push(
    { field: "doi", label: "DOI", code: true },
    { field: "arxiv", label: "arXiv ID", code: true },
  );
  if (type === "book" || type === "chapter")
    list.push({ field: "isbn", label: "ISBN", code: true });
  if (type === "article-journal")
    list.push({ field: "issn", label: "ISSN", code: true });
  list.push(
    { field: "pmid", label: "PubMed ID", code: true },
    { field: "url", label: "Address (URL)", code: true },
    { field: "language", label: "Language" },
  );
  return list;
}

export function ItemPane({
  item,
  collections,
  libraries,
  inTrash,
  onRead,
  onShowInGraph,
  onCheck,
  onMoveTo,
  onCite,
  onProblem,
  onToast,
}: {
  item: Item;
  collections: Collection[];
  libraries: LibraryInfo[];
  inTrash: boolean;
  onRead: (item: Item, attachmentId?: string) => void;
  /** Shows what this paper is connected to. */
  onShowInGraph?: () => void;
  /** Looks for the paper online and proposes its details. */
  onCheck: (item: Item, attachmentId?: string) => Promise<void>;
  onMoveTo: (libraryId: string) => void;
  onCite?: (items: Item[]) => Promise<void>;
  onProblem: (message: string) => void;
  onToast: (message: string) => void;
}) {
  const [busy, setBusy] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pdfReport, setPdfReport] = useState<string[] | null>(null);

  const run = async (label: string, work: () => Promise<unknown>) => {
    setBusy(label);
    onProblem("");
    try {
      await work();
    } catch (reason) {
      onProblem(errorText(reason));
    } finally {
      setBusy("");
    }
  };

  const save = (changes: ItemChanges) =>
    run("", () => window.latexdo.library.update(item.id, changes));

  const copy = (text: string, what: string) =>
    void navigator.clipboard.writeText(text).then(() => onToast(`Copied ${what}.`));

  const findPdf = () =>
    run("Looking for a PDF…", async () => {
      setPdfReport(null);
      const result = await window.latexdo.library.findPdf(item.id);
      if (result.found) onToast("PDF found and attached.");
      else setPdfReport(result.tried);
    });

  const setCreators = (creators: Creator[]) => void save({ creators });

  const memberOf = collections.filter((collection) =>
    item.collections.includes(collection.id),
  );
  const others = collections.filter(
    (collection) =>
      collection.libraryId === item.libraryId &&
      !item.collections.includes(collection.id),
  );
  const progress = progressOf(item);
  const readable = readableAttachment(item);
  const localPdf = item.attachments.find(
    (entry) => entry.kind !== "link" && entry.contentType === "application/pdf",
  );

  return (
    <div
      className={`reflib-item-detail ${dragging ? "reflib-dragging" : ""}`}
      onDragOver={(event) => {
        if (inTrash || !event.dataTransfer.types.includes("Files")) return;
        // For this item, not for the library around it.
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDragging(false);
      }}
      onDrop={(event) => {
        if (inTrash) return;
        event.preventDefault();
        event.stopPropagation();
        setDragging(false);
        const files = [...event.dataTransfer.files];
        if (files.length)
          void run("Adding the file…", async () => {
            const count = await window.latexdo.library.attachFiles(
              item.id,
              "stored",
              files,
            );
            onToast(`Kept ${count} ${count === 1 ? "file" : "files"} in the library.`);
          });
      }}
    >
      <LoadingLine active={Boolean(busy)} />
      {busy ? (
        <p className="reflib-muted reflib-busy-label" role="status">
          {busy}
        </p>
      ) : null}

      <TextField
        label="Title"
        value={item.title}
        className="reflib-title-field"
        multiline
        disabled={inTrash}
        onSave={(title) => void save({ title })}
      />

      <div className="reflib-detail-actions">
        {inTrash ? null : (
          <>
            {readable ? (
              <IconButton
                icon={BookOpen}
                tone="primary"
                label={
                  progress.status === "reading"
                    ? `Continue at page ${progress.page}`
                    : "Read"
                }
                hint={
                  readable.kind === "link"
                    ? "Downloads a copy into the library, then opens it"
                    : undefined
                }
                onClick={() => onRead(item)}
              />
            ) : null}
            <ProgressRing progress={progress} size={26} />
            {progress.status === "reading" ? (
              <span className="reflib-muted">
                Page {progress.page} · {progress.percent}%
              </span>
            ) : null}
            <IconButton
              icon={BookOpenCheck}
              label={
                progress.status === "finished" ? "Mark as not read" : "Mark as read"
              }
              aria-pressed={progress.status === "finished"}
              onClick={() =>
                void run("", () =>
                  window.latexdo.library.setFinished(
                    [item.id],
                    progress.status !== "finished",
                  ),
                )
              }
            />
            <IconButton
              icon={Globe}
              label="Check online"
              hint="Finds the published paper and proposes its details; nothing changes until you accept"
              onClick={() => void onCheck(item, localPdf?.id)}
            />
            {onShowInGraph ? (
              <IconButton
                icon={Waypoints}
                label="Show in graph"
                hint="The papers this one is connected to"
                onClick={onShowInGraph}
              />
            ) : null}
            {onCite ? (
              <IconButton
                icon={Quote}
                tone="primary"
                label="Cite in paper"
                hint="At the cursor; adds it to the paper's .bib when needed"
                onClick={() => void run("Citing…", () => onCite([item]))}
              />
            ) : null}
          </>
        )}
        {inTrash ? (
          <IconButton
            icon={ArchiveRestore}
            label="Restore"
            hint="Takes it out of the trash"
            onClick={() =>
              void run("Restoring…", () =>
                window.latexdo.library.trash([item.id], false),
              )
            }
          />
        ) : (
          <IconButton
            icon={Trash2}
            label="Move to trash"
            hint="You can restore it from there"
            onClick={() =>
              void run("Moving to trash…", () =>
                window.latexdo.library.trash([item.id]),
              )
            }
          />
        )}
      </div>

      <section className="reflib-rows" aria-label="Details">
        <div className="reflib-row">
          <span>Type</span>
          <select
            className="reflib-input"
            aria-label="Item type"
            value={item.type}
            disabled={inTrash}
            onChange={(event) =>
              void save({ type: event.target.value as Item["type"] })
            }
          >
            {itemTypes.map((type) => (
              <option key={type} value={type}>
                {typeLabels[type]}
              </option>
            ))}
          </select>
        </div>
        {item.creators.map((creator, index) => (
          <div
            className="reflib-creator-row"
            // Not the name: saving it would rebuild the row being typed in.
            key={index}
          >
            <select
              className="reflib-input reflib-creator-role"
              aria-label="Role"
              value={creator.role}
              disabled={inTrash}
              onChange={(event) =>
                setCreators(
                  item.creators.map((entry, at) =>
                    at === index
                      ? { ...entry, role: event.target.value as Creator["role"] }
                      : entry,
                  ),
                )
              }
            >
              {creatorRoles.map((role) => (
                <option key={role} value={role}>
                  {role[0].toUpperCase() + role.slice(1)}
                </option>
              ))}
            </select>
            {creator.literal !== undefined ? (
              <InlineInput
                label="Name"
                value={creator.literal}
                disabled={inTrash}
                onSave={(literal) =>
                  setCreators(
                    item.creators.map((entry, at) =>
                      at === index ? { ...entry, literal } : entry,
                    ),
                  )
                }
              />
            ) : (
              <>
                <InlineInput
                  label="Family name"
                  value={creator.family}
                  disabled={inTrash}
                  onSave={(family) =>
                    setCreators(
                      item.creators.map((entry, at) =>
                        at === index ? { ...entry, family } : entry,
                      ),
                    )
                  }
                />
                <InlineInput
                  label="Given name"
                  value={creator.given}
                  disabled={inTrash}
                  onSave={(given) =>
                    setCreators(
                      item.creators.map((entry, at) =>
                        at === index ? { ...entry, given } : entry,
                      ),
                    )
                  }
                />
              </>
            )}
            {!inTrash ? (
              <button
                type="button"
                className="reflib-icon-button reflib-small"
                aria-label={`Remove ${creator.literal ?? `${creator.given} ${creator.family}`}`}
                onClick={() =>
                  setCreators(item.creators.filter((_entry, at) => at !== index))
                }
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ))}
        {!inTrash ? (
          <div className="reflib-creator-add">
            <button
              type="button"
              className="reflib-link-button"
              aria-label="Add a person"
              onClick={() =>
                setCreators([
                  ...item.creators,
                  { role: "author", family: "Family", given: "Given" },
                ])
              }
            >
              <Plus size={12} aria-hidden="true" /> Person
            </button>
            <button
              type="button"
              className="reflib-link-button"
              aria-label="Add an organisation"
              onClick={() =>
                setCreators([
                  ...item.creators,
                  { role: "author", family: "", given: "", literal: "Organisation" },
                ])
              }
            >
              <Plus size={12} aria-hidden="true" /> Organisation
            </button>
          </div>
        ) : null}
        {fieldsFor(item.type).map((spec) => (
          <TextField
            key={spec.field}
            label={spec.label}
            value={item[spec.field]}
            code={spec.code}
            disabled={inTrash}
            onSave={(value) => void save({ [spec.field]: value })}
          />
        ))}
        <div className="reflib-row">
          <span>Citation key</span>
          <div className="reflib-cite-key">
            <InlineInput
              label="Citation key"
              value={item.citationKey}
              code
              disabled={inTrash}
              onSave={(citationKey) => void save({ citationKey })}
            />
            <button
              type="button"
              className="reflib-icon-button reflib-small"
              title="Make a new key from the author, year and title"
              aria-label="Regenerate the citation key"
              disabled={inTrash}
              onClick={() =>
                void run("", () => window.latexdo.library.regenerateKey(item.id))
              }
            >
              <RefreshCw size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="reflib-row">
          <span>Copy as</span>
          <div className="reflib-cite-actions">
            <button
              type="button"
              className="reflib-link-button"
              onClick={() =>
                copy(`\\cite{${item.citationKey}}`, `\\cite{${item.citationKey}}`)
              }
            >
              \cite
            </button>
            <button
              type="button"
              className="reflib-link-button"
              onClick={() =>
                void window.latexdo.library
                  .exportText([item.id], "bibtex")
                  .then((text) => copy(text, "the BibTeX entry"))
              }
            >
              BibTeX
            </button>
            <button
              type="button"
              className="reflib-link-button"
              onClick={() => copy(shortReference(item), "the reference")}
            >
              Reference
            </button>
          </div>
        </div>
        <div className="reflib-row">
          <span>Added</span>
          <span>
            {dateTime(item.addedAt)}
            {item.source ? ` from ${item.source}` : ""}
          </span>
        </div>
        <div className="reflib-row">
          <span>Changed</span>
          <span>{dateTime(item.modifiedAt)}</span>
        </div>
        {item.doi ? (
          <div className="reflib-row">
            <span />
            <button
              type="button"
              className="reflib-link-button"
              onClick={() =>
                void window.latexdo.openExternalUrl(`https://doi.org/${item.doi}`)
              }
            >
              Publisher's page <ExternalLink size={11} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </section>

      <Section id="abstract" title="Abstract">
        <TextField
          label="Abstract"
          value={item.abstract}
          multiline
          disabled={inTrash}
          onSave={(abstract) => void save({ abstract })}
        />
      </Section>

      <Section id="files" title="PDF and files">
        {item.attachments.length ? (
          <ul className="reflib-attachments">
            {item.attachments.map((attachment) => (
              <li key={attachment.id} className="reflib-attachment">
                {attachment.kind === "link" ? (
                  <Link2 size={15} aria-hidden="true" />
                ) : (
                  <FileText size={15} aria-hidden="true" />
                )}
                <div className="reflib-attachment-main">
                  <button
                    type="button"
                    className="reflib-link-button reflib-attachment-title"
                    title={attachment.url ?? attachment.path}
                    onClick={() =>
                      void run("", () =>
                        window.latexdo.library.openAttachment(item.id, attachment.id),
                      )
                    }
                  >
                    {attachment.title}
                    {attachment.kind === "link" ? (
                      <ExternalLink size={12} aria-hidden="true" />
                    ) : null}
                  </button>
                  <span className="reflib-muted reflib-attachment-meta">
                    {attachment.kind === "link"
                      ? "Link only"
                      : attachment.kind === "stored"
                        ? `Kept in the library${attachment.size ? ` · ${bytes(attachment.size)}` : ""}`
                        : "File on this computer"}
                    {" · "}
                    {sourceLabels[attachment.source]}
                    {attachment.version
                      ? ` · ${versionLabels[attachment.version]}`
                      : ""}
                    {" · "}
                    {dateTime(attachment.addedAt)}
                  </span>
                </div>
                <span className="reflib-attachment-actions">
                  {attachment.kind !== "link" &&
                  attachment.contentType === "application/pdf" &&
                  !inTrash ? (
                    <button
                      type="button"
                      className="reflib-icon-button reflib-small"
                      title="Read it here"
                      aria-label={`Read ${attachment.title}`}
                      onClick={() => onRead(item, attachment.id)}
                    >
                      <BookOpen size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                  {attachment.kind === "stored" &&
                  attachment.contentType === "application/pdf" &&
                  !inTrash ? (
                    <button
                      type="button"
                      className="reflib-icon-button reflib-small"
                      title="Write the title, authors and identifiers into this copy of the PDF"
                      aria-label="Write the details into the PDF"
                      onClick={() =>
                        void run("Writing the details into the PDF…", async () => {
                          await window.latexdo.library.writePdfInfo(
                            item.id,
                            attachment.id,
                          );
                          onToast("The PDF now carries the title and authors.");
                        })
                      }
                    >
                      <FileSignature size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                  {attachment.kind === "link" && !inTrash ? (
                    <button
                      type="button"
                      className="reflib-icon-button reflib-small"
                      title="Download a copy into the library"
                      aria-label="Download a copy into the library"
                      onClick={() =>
                        void run("Downloading the PDF…", async () => {
                          await window.latexdo.library.keepPdfCopy(
                            item.id,
                            attachment.id,
                          );
                          onToast("The PDF is now kept in the library.");
                        })
                      }
                    >
                      <HardDriveDownload size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                  {attachment.kind !== "link" ? (
                    <button
                      type="button"
                      className="reflib-icon-button reflib-small"
                      title="Show the file"
                      aria-label="Show the file in its folder"
                      onClick={() =>
                        void window.latexdo.library.revealAttachment(
                          item.id,
                          attachment.id,
                        )
                      }
                    >
                      <FolderOpen size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                  {!inTrash ? (
                    <button
                      type="button"
                      className="reflib-icon-button reflib-small"
                      title={
                        attachment.kind === "stored"
                          ? "Remove (deletes the copy kept in the library)"
                          : "Remove"
                      }
                      aria-label={`Remove ${attachment.title}`}
                      onClick={() => {
                        const comments = item.annotations.filter(
                          (entry) => entry.attachmentId === attachment.id,
                        ).length;
                        if (
                          (attachment.kind !== "stored" && !comments) ||
                          window.confirm(
                            [
                              "Remove this PDF?",
                              attachment.kind === "stored"
                                ? "The copy kept in the library is deleted."
                                : "",
                              comments
                                ? `Your ${comments} ${comments === 1 ? "comment" : "comments"} on it ${comments === 1 ? "is" : "are"} deleted too.`
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" "),
                          )
                        )
                          void run("", () =>
                            window.latexdo.library.removeAttachment(
                              item.id,
                              attachment.id,
                            ),
                          );
                      }}
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="reflib-muted">No PDF yet. Drop one here, or:</p>
        )}
        {pdfReport ? (
          <div className="reflib-pdf-report reflib-muted">
            No free PDF was found.{" "}
            {pdfReport.length ? (
              <details>
                <summary>
                  Tried {pdfReport.length} {pdfReport.length === 1 ? "place" : "places"}
                </summary>
                <ul>
                  {pdfReport.map((url) => (
                    <li key={url} className="reflib-code">
                      {url}
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              "The item has no DOI, arXiv ID or address to start from."
            )}
          </div>
        ) : null}
        {!inTrash ? (
          <>
            <div className="reflib-attach-actions">
              <IconButton
                icon={FileSearch}
                label="Find PDF"
                hint="Looks for a free copy online"
                onClick={() => void findPdf()}
                disabled={Boolean(busy)}
              />
              <IconButton
                icon={Link2}
                label="Add a link"
                hint="The web address of the PDF"
                aria-expanded={linkDraft !== null}
                onClick={() => setLinkDraft(linkDraft === null ? "" : null)}
              />
              <IconButton
                icon={FileUp}
                label="Save my PDF here"
                hint="Copies a PDF from this computer into the library"
                onClick={() =>
                  void run("Adding the file…", () =>
                    window.latexdo.library.attachFiles(item.id, "stored"),
                  )
                }
              />
              <IconButton
                icon={Paperclip}
                label="Link a file"
                hint="Points to a file on this computer without copying it"
                onClick={() =>
                  void run("Linking the file…", () =>
                    window.latexdo.library.attachFiles(item.id, "file"),
                  )
                }
              />
            </div>
            {linkDraft !== null ? (
              <form
                className="reflib-link-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run("", async () => {
                    await window.latexdo.library.addPdfLink(item.id, linkDraft);
                    setLinkDraft(null);
                  });
                }}
              >
                <input
                  className="reflib-input reflib-code"
                  aria-label="Address of the PDF"
                  placeholder="https://…/paper.pdf"
                  autoFocus
                  value={linkDraft}
                  onChange={(event) => setLinkDraft(event.target.value)}
                />
                <button
                  type="submit"
                  className="reflib-button reflib-primary"
                  disabled={!/^https?:\/\//i.test(linkDraft.trim())}
                >
                  Add
                </button>
              </form>
            ) : null}
          </>
        ) : null}
      </Section>

      {item.annotations.length ? (
        <Section
          id="comments"
          title={`${item.annotations.length} ${
            item.annotations.length === 1 ? "comment" : "comments"
          } and highlights`}
        >
          <CommentsRows
            items={[item]}
            name={item.title}
            onToast={onToast}
            onDone={() => undefined}
          />
        </Section>
      ) : null}

      <Section id="notes" title="Notes">
        <TextField
          label="Notes"
          value={item.note}
          multiline
          disabled={inTrash}
          onSave={(note) => void save({ note })}
        />
      </Section>

      <Section id="tags" title="Tags">
        <div className="reflib-chips">
          {item.tags.map((tag) => (
            <span className="reflib-chip" key={tag}>
              {tag}
              {!inTrash ? (
                <button
                  type="button"
                  aria-label={`Remove the tag ${tag}`}
                  onClick={() =>
                    void save({ tags: item.tags.filter((entry) => entry !== tag) })
                  }
                >
                  <X size={11} aria-hidden="true" />
                </button>
              ) : null}
            </span>
          ))}
          {!inTrash ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const tags = tagDraft
                  .split(",")
                  .map((tag) => tag.trim())
                  .filter(Boolean);
                if (tags.length) void save({ tags: [...item.tags, ...tags] });
                setTagDraft("");
              }}
            >
              <input
                className="reflib-input reflib-chip-input"
                aria-label="Add a tag"
                placeholder="Add a tag"
                value={tagDraft}
                onChange={(event) => setTagDraft(event.target.value)}
              />
            </form>
          ) : null}
        </div>
      </Section>

      {memberOf.length || others.length || libraries.length > 1 ? (
        <Section id="collections" title="Collections">
          <div className="reflib-chips">
            {memberOf.map((collection) => (
              <span className="reflib-chip" key={collection.id}>
                {folderPath(collections, collection.id)}
                {!inTrash ? (
                  <button
                    type="button"
                    aria-label={`Remove from ${collection.name}`}
                    onClick={() =>
                      void save({
                        collections: item.collections.filter(
                          (id) => id !== collection.id,
                        ),
                      })
                    }
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            ))}
            {!inTrash && others.length ? (
              <select
                className="reflib-input reflib-chip-input"
                aria-label="Add to a collection"
                value=""
                onChange={(event) => {
                  if (event.target.value)
                    void save({
                      collections: [...item.collections, event.target.value],
                    });
                }}
              >
                <option value="">Add to…</option>
                {others.map((collection) => (
                  <option key={collection.id} value={collection.id}>
                    {folderPath(collections, collection.id)}
                  </option>
                ))}
              </select>
            ) : null}
            {!inTrash && libraries.length > 1 ? (
              <select
                className="reflib-input reflib-chip-input"
                aria-label="Move to another library"
                value=""
                onChange={(event) => onMoveTo(event.target.value)}
              >
                <option value="">Move to library…</option>
                {libraries
                  .filter((entry) => entry.id !== item.libraryId)
                  .map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
              </select>
            ) : null}
          </div>
        </Section>
      ) : null}
    </div>
  );
}

/** A field that saves when it loses focus (or on Enter for one-liners). */
function TextField({
  label,
  value,
  onSave,
  multiline,
  code,
  disabled,
  className,
}: {
  label: string;
  value: string;
  onSave: (value: string) => void;
  multiline?: boolean;
  code?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  // The stored value changed elsewhere (a lookup, another field): show it.
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  const commit = () => {
    if (draft !== value) onSave(draft);
  };
  const id = `reflib-field-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <div
      className={`reflib-text-field ${multiline ? "" : "reflib-row"} ${className ?? ""}`.trim()}
    >
      <label htmlFor={id} className={multiline ? "reflib-sr-only" : undefined}>
        {label}
      </label>
      {multiline ? (
        <textarea
          id={id}
          className={`reflib-input ${code ? "reflib-code" : ""}`}
          rows={label === "Title" ? 1 : 2}
          placeholder={label === "Title" ? "Untitled" : `Add ${label.toLowerCase()}…`}
          value={draft}
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (label === "Title" && event.key === "Enter") {
              event.preventDefault();
              commit();
            }
          }}
        />
      ) : (
        <input
          id={id}
          className={`reflib-input ${code ? "reflib-code" : ""}`}
          value={draft}
          disabled={disabled}
          spellCheck={!code}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
            if (event.key === "Escape") setDraft(value);
          }}
        />
      )}
    </div>
  );
}

function InlineInput({
  label,
  value,
  onSave,
  code,
  disabled,
}: {
  label: string;
  value: string;
  onSave: (value: string) => void;
  code?: boolean;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  return (
    <input
      className={`reflib-input reflib-inline-input ${code ? "reflib-code" : ""}`}
      aria-label={label}
      placeholder={label}
      value={draft}
      disabled={disabled}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== value) onSave(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        if (event.key === "Escape") setDraft(value);
      }}
    />
  );
}
