import { useEffect, useRef } from "react";
import { recordWords } from "./days";

/** Follows the open file; opening another one writes no words. */
export function WordsRecorder({ file, words }: { file: string; words: number | null }) {
  const last = useRef<{ file: string; words: number } | null>(null);
  useEffect(() => {
    if (words === null) {
      last.current = null;
      return;
    }
    if (last.current?.file === file) recordWords(last.current.words, words);
    last.current = { file, words };
  }, [file, words]);
  return null;
}
