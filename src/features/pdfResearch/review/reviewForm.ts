/* A form being filled in for one paper. Kept with the paper on this computer. */
import { placeText, type NotePlace } from "../reader/notePlaces";
import type { Followed, ReviewPoint, Understood } from "./deepReview";
import type { PlacedNote, ReviewerNote } from "./mergeNotes";
import { readForm, type FormSection, type ReviewTemplate } from "./reviewTemplate";

export interface FormItem {
  /** The note it comes from. */
  note: string;
  page: number;
  /** The words of the note. */
  original: string;
  text: string;
  /** Written by the reviewer in the form: nothing changes it any more. */
  edited?: boolean;
  /** Written by the AI, from this passage of the paper. */
  ai?: { quote: string };
}

/** What the AI read before it wrote. */
export interface PaperReading {
  at: number;
  read: number;
  pages: number;
  understood: Understood[];
  followed?: Followed[];
}

export interface FilledForm {
  template: ReviewTemplate;
  /** What the reviewer writes in a section themselves. */
  own: Record<string, string>;
  items: Record<string, FormItem[]>;
  /** Notes without a place yet. */
  loose: FormItem[];
  /** Notes the reviewer took out. */
  left: string[];
  /** The paper, to find this review again from a newer version of its PDF. */
  title?: string;
  reading?: PaperReading;
  /** The review of an earlier version of this paper. */
  previous?: { title: string; text: string };
}

const keyFor = (documentId: string) => `latexdo.review-form.v1.${documentId}`;

export const emptyForm = (template: ReviewTemplate): FilledForm => ({
  template,
  own: {},
  items: {},
  loose: [],
  left: [],
});

const isItem = (item: unknown): item is FormItem => {
  const value = item as FormItem | null;
  return (
    typeof value?.note === "string" &&
    typeof value.page === "number" &&
    typeof value.original === "string" &&
    typeof value.text === "string"
  );
};
const record = (value: unknown) =>
  Object.entries(value && typeof value === "object" ? value : {});

export function loadForm(documentId: string): FilledForm | null {
  try {
    const stored = JSON.parse(
      localStorage.getItem(keyFor(documentId)) ?? "null",
    ) as Partial<FilledForm> | null;
    if (typeof stored?.template?.text !== "string") return null;
    return {
      template: {
        id: String(stored.template.id),
        name: String(stored.template.name),
        text: stored.template.text,
      },
      own: Object.fromEntries(
        record(stored.own).filter(([, text]) => typeof text === "string"),
      ),
      items: Object.fromEntries(
        record(stored.items).map(([id, items]) => [
          id,
          Array.isArray(items) ? items.filter(isItem) : [],
        ]),
      ),
      loose: Array.isArray(stored.loose) ? stored.loose.filter(isItem) : [],
      left: Array.isArray(stored.left)
        ? stored.left.filter((id): id is string => typeof id === "string")
        : [],
      ...(typeof stored.title === "string" ? { title: stored.title } : {}),
      ...(Array.isArray(stored.reading?.understood) ? { reading: stored.reading } : {}),
      ...(typeof stored.previous?.text === "string"
        ? { previous: stored.previous }
        : {}),
    };
  } catch {
    return null;
  }
}

/** False when it could not be kept. */
export function saveForm(documentId: string, form: FilledForm): boolean {
  try {
    localStorage.setItem(keyFor(documentId), JSON.stringify(form));
    return true;
  } catch {
    return false;
  }
}

const everyItem = (form: FilledForm) => [
  ...Object.values(form.items).flat(),
  ...form.loose,
];

/** Notes that are not in the form yet, or were changed since. */
export function newNotes(
  form: FilledForm,
  notes: readonly ReviewerNote[],
): ReviewerNote[] {
  const known = new Map(everyItem(form).map((item) => [item.note, item]));
  return notes.filter((note) => {
    if (form.left.includes(note.id)) return false;
    const item = known.get(note.id);
    return !item || (item.original !== note.text && !item.edited);
  });
}

export function without(form: FilledForm, note: string): FilledForm {
  const keep = (items: FormItem[]) => items.filter((item) => item.note !== note);
  return {
    ...form,
    items: Object.fromEntries(
      Object.entries(form.items).map(([id, items]) => [id, keep(items)]),
    ),
    loose: keep(form.loose),
  };
}

function put(form: FilledForm, item: FormItem, section: string | null): FilledForm {
  const rest = without(form, item.note);
  if (!section) return { ...rest, loose: [...rest.loose, item] };
  const items = [...(rest.items[section] ?? []), item];
  // In the order of the paper.
  items.sort((left, right) => left.page - right.page);
  return { ...rest, items: { ...rest.items, [section]: items } };
}

export const withPlaced = (form: FilledForm, placed: readonly PlacedNote[]) =>
  placed.reduce(
    (current, { note, section, text }) =>
      put(
        current,
        { note: note.id, page: note.page, original: note.text, text },
        section,
      ),
    form,
  );

/** What the AI writes takes the place of what it wrote before, unless edited. */
export function withPoints(
  form: FilledForm,
  points: readonly ReviewPoint[],
  at = Date.now(),
): FilledForm {
  const old = everyItem(form).filter((item) => item.ai && !item.edited);
  return points.reduce(
    (current, { section, text, page, quote }, index) =>
      put(
        current,
        {
          note: `ai-${at.toString(36)}-${index}`,
          page,
          original: text,
          text,
          ai: { quote },
        },
        section,
      ),
    old.reduce((current, { note }) => without(current, note), form),
  );
}

/** Forms of other papers: this one may be a new version of one of them. */
export function otherForms(exceptId: string): { id: string; title: string }[] {
  const prefix = keyFor("");
  return Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix) && key !== keyFor(exceptId))
    .flatMap((key) => {
      const id = key.slice(prefix.length);
      const form = loadForm(id);
      return form?.title && isStarted(form) ? [{ id, title: form.title }] : [];
    });
}

export const isStarted = (form: FilledForm) =>
  everyItem(form).length > 0 || Object.values(form.own).some((text) => text.trim());

/** Leaves out what the reviewer changed, moved or took out in the meantime. */
export const stillOpen = (form: FilledForm, placed: readonly PlacedNote[]) =>
  placed.filter(({ note }) => {
    const item = everyItem(form).find((one) => one.note === note.id);
    return item && !item.edited;
  });

export const moved = (form: FilledForm, item: FormItem, section: string | null) =>
  put(form, item, section);

export function changed(form: FilledForm, note: string, part: Partial<FormItem>) {
  const change = (items: FormItem[]) =>
    items.map((item) => (item.note === note ? { ...item, ...part } : item));
  return {
    ...form,
    items: Object.fromEntries(
      Object.entries(form.items).map(([id, items]) => [id, change(items)]),
    ),
    loose: change(form.loose),
  };
}

/** Sections that still wait for the reviewer. */
export const openSections = (form: FilledForm, sections: readonly FormSection[]) =>
  sections.filter(
    ({ id }) =>
      !form.own[id]?.trim() && !form.items[id]?.some(({ text }) => text.trim()),
  );

/** The form as it is handed in: the lines of the form, with what is under them. */
export function formText(
  form: FilledForm,
  sections: readonly FormSection[],
  places: Readonly<Record<string, NotePlace>> = {},
): string {
  return sections
    .map(({ id, line, rating }) => {
      const items = (form.items[id] ?? []).filter(({ text }) => text.trim());
      const own = form.own[id]?.trim() ?? "";
      if (rating && own && !items.length && !own.includes("\n"))
        return `${line} ${own}`;
      const points = items.map(
        ({ note, text, page }) =>
          `- ${text.trim()}${page ? ` (${placeText(page, places[note])})` : ""}`,
      );
      return [line, own, points.join("\n")].filter(Boolean).join("\n");
    })
    .join("\n\n");
}

/** The same work on another form. What has no heading there waits for a place. */
export function onTemplate(form: FilledForm, template: ReviewTemplate): FilledForm {
  const to = readForm(template.text);
  let next = emptyForm(template);
  next.left = form.left;
  next.title = form.title;
  next.reading = form.reading;
  next.previous = form.previous;
  next.loose = form.loose;
  for (const { id, heading } of readForm(form.template.text)) {
    const same = to.find(
      (section) => section.heading.toLowerCase() === heading.toLowerCase(),
    );
    const own = form.own[id];
    if (own?.trim()) {
      if (same) next.own[same.id] = own;
      else
        next.loose = [
          ...next.loose,
          {
            note: `own-${id}-${form.template.id}`,
            page: 0,
            original: own,
            text: own,
            edited: true,
          },
        ];
    }
    for (const item of form.items[id] ?? []) next = put(next, item, same?.id ?? null);
  }
  return next;
}
