/*
 * PDFs added from the computer: each becomes an item at once, then its paper
 * is looked for online. What is found is only a proposal: nothing is written
 * to the item, or into the PDF, until the person accepts it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Item, PaperMatch, PdfImport } from "../../../electron/library/types";
import { pdfFacts } from "./pdfFacts";
import { errorText } from "./ui";

export interface PaperCheck {
  itemId: string;
  /** Just added from a PDF: its key is a placeholder that no paper cites yet. */
  imported?: boolean;
  state: "waiting" | "checking" | "match" | "none" | "failed";
  /** The title printed in the PDF, when no record was found. */
  title?: string;
  match?: PaperMatch;
  error?: string;
}

export function usePaperChecks() {
  const [checks, setChecks] = useState<PaperCheck[]>([]);
  /** Looked for since the app started: not proposed again by itself. */
  const [tried, setTried] = useState<ReadonlySet<string>>(new Set());
  // One at a time: the services ask for a gentle pace.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const set = useCallback((check: PaperCheck) => {
    if (alive.current)
      setChecks((current) =>
        current.map((entry) => (entry.itemId === check.itemId ? check : entry)),
      );
  }, []);
  const dismiss = useCallback(
    (itemId: string) =>
      setChecks((current) => current.filter((entry) => entry.itemId !== itemId)),
    [],
  );

  const check = useCallback(
    (item: Pick<Item, "id" | "title">, attachmentId?: string, isNew = false) => {
      const itemId = item.id;
      const imported = isNew ? { imported: true } : {};
      setTried((current) => new Set(current).add(itemId));
      setChecks((current) => [
        ...current.filter((entry) => entry.itemId !== itemId),
        { itemId, ...imported, state: "waiting" },
      ]);
      queue.current = queue.current.then(async () => {
        if (!alive.current) return;
        set({ itemId, ...imported, state: "checking" });
        try {
          // A PDF that cannot be read still has a title to look for.
          const facts = attachmentId
            ? await window.latexdo.library
                .readPdf(itemId, attachmentId)
                .then(pdfFacts)
                .catch(() => ({ titles: [], text: "" }))
            : { titles: [], text: "" };
          const match = await window.latexdo.library.matchOnline(itemId, facts);
          if (match) set({ itemId, ...imported, state: "match", match });
          else {
            const title = facts.titles[0];
            set({
              itemId,
              ...imported,
              state: "none",
              title: title && title !== item.title ? title : undefined,
            });
          }
        } catch (reason) {
          set({ itemId, ...imported, state: "failed", error: errorText(reason) });
        }
      });
      return queue.current;
    },
    [set],
  );

  const checkImports = useCallback(
    (imports: PdfImport[]) => {
      for (const entry of imports)
        if (entry.status === "added" && entry.itemId)
          void check(
            { id: entry.itemId, title: entry.file.replace(/\.pdf$/i, "") },
            entry.attachmentId,
            true,
          );
    },
    [check],
  );

  return { checks, tried, check, checkImports, dismiss };
}

export type PaperChecks = ReturnType<typeof usePaperChecks>;
