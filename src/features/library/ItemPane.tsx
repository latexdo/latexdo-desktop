import { useState } from "react";
import {
  ArchiveRestore,
  BookOpen,
  BookOpenCheck,
  FileSignature,
  Globe,
  Copy,
  ExternalLink,
  FileSearch,
  FileText,
  FolderOpen,
  HardDriveDownload,
  Link2,
  Quote,
  Paperclip,
  Plus,
  RefreshCw,
  Trash2,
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
import { errorText, LoadingLine } from "./ui";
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
  wide?: boolean;
  multiline?: boolean;
  code?: boolean;
};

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
  if (container[type])
    list.push({ field: "containerTitle", label: container[type]!, wide: true });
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
    { field: "url", label: "Address (URL)", wide: true, code: true },
    { field: "language", label: "Language" },
    { field: "abstract", label: "Abstract", wide: true, multiline: true },
    { field: "note", label: "Notes", wide: true, multiline: true },
  );
  return list;
}

export function ItemPane({
  item,
  collections,
  libraries,
  inTrash,
  onRead,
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

      <div className="reflib-detail-top">
        <select
          className="reflib-input reflib-type-select"
          aria-label="Item type"
          value={item.type}
          disabled={inTrash}
          onChange={(event) => void save({ type: event.target.value as Item["type"] })}
        >
          {itemTypes.map((type) => (
            <option key={type} value={type}>
              {typeLabels[type]}
            </option>
          ))}
        </select>
        {inTrash ? (
          <button
            type="button"
            className="reflib-button"
            onClick={() =>
              void run("Restoring…", () =>
                window.latexdo.library.trash([item.id], false),
              )
            }
          >
            <ArchiveRestore size={14} aria-hidden="true" /> Restore
          </button>
        ) : (
          <button
            type="button"
            className="reflib-icon-button"
            aria-label="Move to trash"
            title="Move to trash"
            onClick={() =>
              void run("Moving to trash…", () =>
                window.latexdo.library.trash([item.id]),
              )
            }
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <TextField
        label="Title"
        value={item.title}
        className="reflib-title-field"
        multiline
        disabled={inTrash}
        onSave={(title) => void save({ title })}
      />

      {inTrash ? null : (
        <section className="reflib-read-box" aria-label="Reading">
          {readable ? (
            <button
              type="button"
              className="reflib-button reflib-primary"
              title={
                readable.kind === "link"
                  ? "Downloads a copy into the library, then opens it"
                  : undefined
              }
              onClick={() => onRead(item)}
            >
              <BookOpen size={14} aria-hidden="true" />
              {progress.status === "reading"
                ? `Continue at page ${progress.page}`
                : "Read"}
            </button>
          ) : null}
          <ProgressRing progress={progress} size={26} />
          {progress.status === "reading" ? (
            <span className="reflib-muted">{progress.percent}%</span>
          ) : null}
          <button
            type="button"
            className="reflib-button"
            aria-pressed={progress.status === "finished"}
            onClick={() =>
              void run("", () =>
                window.latexdo.library.setFinished(
                  [item.id],
                  progress.status !== "finished",
                ),
              )
            }
          >
            <BookOpenCheck size={14} aria-hidden="true" />
            {progress.status === "finished" ? "Mark as not read" : "Mark as read"}
          </button>
          <button
            type="button"
            className="reflib-button"
            title="Looks for the published paper and proposes its details; nothing changes until you accept"
            onClick={() => void onCheck(item, localPdf?.id)}
          >
            <Globe size={14} aria-hidden="true" /> Check online
          </button>
        </section>
      )}

      <section className="reflib-detail-section" aria-label="Creators">
        {item.creators.map((creator, index) => (
          <div
            className="reflib-creator-row"
            key={`${index}-${creator.family}-${creator.given}-${creator.literal ?? ""}`}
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
              onClick={() =>
                setCreators([
                  ...item.creators,
                  { role: "author", family: "Family", given: "Given" },
                ])
              }
            >
              Add a person
            </button>
            <button
              type="button"
              className="reflib-link-button"
              onClick={() =>
                setCreators([
                  ...item.creators,
                  { role: "author", family: "", given: "", literal: "Organisation" },
                ])
              }
            >
              Add an organisation
            </button>
          </div>
        ) : null}
      </section>

      <section className="reflib-detail-section reflib-cite-box" aria-label="Citation">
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
        <div className="reflib-cite-actions">
          {onCite && !inTrash ? (
            <button
              type="button"
              className="reflib-button reflib-primary"
              title="Adds it to the paper's .bib if it is not there yet, and cites it at the cursor"
              onClick={() => void run("Citing…", () => onCite([item]))}
            >
              <Quote size={13} aria-hidden="true" /> Cite in paper
            </button>
          ) : null}
          <button
            type="button"
            className="reflib-button"
            onClick={() =>
              copy(`\\cite{${item.citationKey}}`, `\\cite{${item.citationKey}}`)
            }
          >
            <Copy size={13} aria-hidden="true" /> \cite
          </button>
          <button
            type="button"
            className="reflib-button"
            onClick={() =>
              void window.latexdo.library
                .exportText([item.id], "bibtex")
                .then((text) => copy(text, "the BibTeX entry"))
            }
          >
            <Copy size={13} aria-hidden="true" /> BibTeX
          </button>
          <button
            type="button"
            className="reflib-button"
            onClick={() => copy(shortReference(item), "the reference")}
          >
            <Copy size={13} aria-hidden="true" /> Reference
          </button>
        </div>
      </section>

      <section className="reflib-detail-section" aria-label="PDF and files">
        <h3>PDF and files</h3>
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
          <p className="reflib-muted">No PDF yet.</p>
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
              <button
                type="button"
                className="reflib-button"
                onClick={() => void findPdf()}
                disabled={Boolean(busy)}
              >
                <FileSearch size={14} aria-hidden="true" /> Find PDF
              </button>
              <button
                type="button"
                className="reflib-button"
                onClick={() => setLinkDraft(linkDraft === null ? "" : null)}
              >
                <Link2 size={14} aria-hidden="true" /> Add a link
              </button>
              <button
                type="button"
                className="reflib-button"
                title="Copy a PDF from this computer into the library"
                onClick={() =>
                  void run("Adding the file…", () =>
                    window.latexdo.library.attachFiles(item.id, "stored"),
                  )
                }
              >
                <Plus size={14} aria-hidden="true" /> Save my PDF here
              </button>
              <button
                type="button"
                className="reflib-button"
                title="Point to a file on this computer without copying it"
                onClick={() =>
                  void run("Linking the file…", () =>
                    window.latexdo.library.attachFiles(item.id, "file"),
                  )
                }
              >
                <Paperclip size={14} aria-hidden="true" /> Link a file
              </button>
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
            <p className="reflib-drop-hint reflib-muted">
              Or drop a PDF here to keep a copy in the library.
            </p>
          </>
        ) : null}
      </section>

      {item.annotations.length ? (
        <section className="reflib-detail-section" aria-label="Comments">
          <h3>
            {item.annotations.length}{" "}
            {item.annotations.length === 1 ? "comment" : "comments"} and highlights
          </h3>
          <CommentsRows
            items={[item]}
            name={item.title}
            onToast={onToast}
            onDone={() => undefined}
          />
        </section>
      ) : null}

      <section className="reflib-detail-section" aria-label="Details">
        <div className="reflib-field-grid">
          {fieldsFor(item.type).map((spec) => (
            <TextField
              key={spec.field}
              label={spec.label}
              value={item[spec.field]}
              wide={spec.wide}
              multiline={spec.multiline}
              code={spec.code}
              disabled={inTrash}
              onSave={(value) => void save({ [spec.field]: value })}
            />
          ))}
        </div>
        {item.doi ? (
          <button
            type="button"
            className="reflib-link-button"
            onClick={() =>
              void window.latexdo.openExternalUrl(`https://doi.org/${item.doi}`)
            }
          >
            Open the publisher's page <ExternalLink size={11} aria-hidden="true" />
          </button>
        ) : null}
      </section>

      <section className="reflib-detail-section" aria-label="Tags">
        <h3>Tags</h3>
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
      </section>

      {memberOf.length || others.length || libraries.length > 1 ? (
        <section className="reflib-detail-section" aria-label="Collections">
          <h3>Collections</h3>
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
        </section>
      ) : null}

      <p className="reflib-muted reflib-detail-footer">
        Added {dateTime(item.addedAt)}
        {item.source ? ` from ${item.source}` : ""} · changed{" "}
        {dateTime(item.modifiedAt)}
      </p>
    </div>
  );
}

/** A field that saves when it loses focus (or on Enter for one-liners). */
function TextField({
  label,
  value,
  onSave,
  wide,
  multiline,
  code,
  disabled,
  className,
}: {
  label: string;
  value: string;
  onSave: (value: string) => void;
  wide?: boolean;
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
      className={`reflib-text-field ${wide ? "reflib-wide" : ""} ${className ?? ""}`}
    >
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea
          id={id}
          className={`reflib-input ${code ? "reflib-code" : ""}`}
          rows={label === "Title" ? 2 : 4}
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
