import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { LoaderCircle, Mic, Square } from "lucide-react";
import type { editor } from "monaco-editor";
import { LocalSpeechInstallCard } from "../../components/LocalSpeechInstallCard";
import type { AiConfig } from "../ai/aiConfig";
import { createTranscriptionProvider, openAiSpeechCredentialId } from "./transcription";
import { fitted, placeOf, safePlace, spokenLatex } from "./spokenLatex";
import { useLocalSpeechInstall } from "./useLocalSpeechInstall";
import { useVoiceDictation } from "./useVoiceDictation";
import { useVoiceSettings } from "./useVoiceSettings";
import {
  defaultLocalTranscriptionBaseUrl,
  defaultMaxVoiceDurationMs,
  voiceSttCredentialId,
} from "./voiceSettings";
import "./PaperDictation.css";

/** So quiet, for so long: the sentence is over. */
const quietMs = 1400;
/** Nobody has spoken for a minute: the microphone goes off. */
const aloneMs = 60_000;

/**
 * Writes what is said into the paper. Pressed once, it goes on by itself,
 * sentence after sentence, for who cannot press it every time.
 */
export function PaperDictation({
  editorRef,
  config,
  isDesktop,
  onMakePdf,
}: {
  editorRef: RefObject<editor.IStandaloneCodeEditor | null>;
  config: AiConfig;
  isDesktop: boolean;
  onMakePdf: () => void;
}) {
  const [settings] = useVoiceSettings();
  const endpoint = settings.sttBaseUrl.trim();
  const openAi = settings.sttMode === "openai";
  const transcriptionProvider = useMemo(
    () =>
      createTranscriptionProvider(
        config,
        openAi
          ? {
              mode: "openai",
              model: settings.cloudTranscriptionModel,
              credentialId: openAiSpeechCredentialId(config),
            }
          : {
              mode: "local",
              model: settings.transcriptionModel,
              baseUrl: endpoint || undefined,
              credentialId: endpoint ? voiceSttCredentialId : undefined,
            },
      ),
    [config, endpoint, openAi, settings],
  );
  const [listening, setListening] = useState(false);
  const [said, setSaid] = useState("");
  const speech = useLocalSpeechInstall();
  const [offer, setOffer] = useState(false);

  const write = (heard: string) => {
    const spoken = spokenLatex(heard);
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (spoken.do === "nothing") return;
    if (spoken.do === "stop") {
      setListening(false);
      return setSaid("Stopped");
    }
    if (spoken.do === "pdf") {
      setSaid("Making the PDF");
      return onMakePdf();
    }
    if (!editor || !model) return;
    if (spoken.do === "undo") {
      editor.trigger("dictation", "undo", null);
      return setSaid("Undone");
    }
    const text = model.getValue();
    const at = (offset: number) => model.getPositionAt(offset);
    if (spoken.do === "go") {
      const place = placeOf(text, spoken.to);
      if (place === null) return setSaid(`There is no section “${spoken.to}”`);
      editor.setPosition(at(place));
      editor.revealPositionInCenterIfOutsideViewport(at(place));
      return setSaid(`At ${spoken.to}`);
    }
    if (spoken.do !== "write") return;
    const selection = editor.getSelection();
    const cursor = selection
      ? ([selection.getStartPosition(), selection.getEndPosition()] as const)
      : ([at(0), at(0)] as const);
    const [from, to] = safePlace(
      text,
      model.getOffsetAt(cursor[0]),
      model.getOffsetAt(cursor[1]),
    );
    const written = fitted(
      spoken.text,
      text.slice(0, from).replaceAll("\r\n", "\n"),
      text.slice(to),
    );
    const [start, end] = [at(from), at(to)];
    const range = {
      startLineNumber: start.lineNumber,
      startColumn: start.column,
      endLineNumber: end.lineNumber,
      endColumn: end.column,
    };
    // Each sentence is one step back for "undo that".
    editor.pushUndoStop();
    editor.executeEdits("dictation", [
      { range, text: written, forceMoveMarkers: true },
    ]);
    editor.pushUndoStop();
    const after = at(from + written.replaceAll("\n", model.getEOL()).length);
    editor.setPosition(after);
    editor.revealPositionInCenterIfOutsideViewport(after);
    setSaid(written.trim() || "New paragraph");
  };

  const voice = useVoiceDictation({
    transcriptMode: "verbatim",
    maxDurationMs: defaultMaxVoiceDurationMs,
    transcriptionProvider,
    cleanup: null,
    onTranscript: write,
  });
  const { cancel, error, levels, start, status, stop } = voice;

  // One sentence is written: on to the next.
  const nothingHeard = error?.code === "empty-recording";
  useEffect(() => {
    if (!listening) return;
    if (status === "idle" || (status === "error" && nothingHeard)) void start();
    else if (status === "error") setListening(false);
  }, [listening, nothingHeard, start, status]);

  // Hears by itself when a sentence is over.
  const heard = useRef({ floor: 1, spokeAt: 0, since: 0 });
  useEffect(() => {
    if (status === "recording")
      heard.current = { floor: 1, spokeAt: 0, since: Date.now() };
  }, [status]);
  useEffect(() => {
    const level = levels.at(-1);
    if (!listening || status !== "recording" || level === undefined) return;
    const now = Date.now();
    const ear = heard.current;
    // The room is never quite silent, and may become louder.
    ear.floor = Math.min(level, ear.floor * 1.01 + 0.0005);
    if (level > Math.max(0.06, ear.floor * 2.5)) ear.spokeAt = now;
    else if (ear.spokeAt && now - ear.spokeAt > quietMs) void stop();
    else if (!ear.spokeAt && now - ear.since > aloneMs) {
      cancel();
      setListening(false);
      setSaid("Stopped: nobody spoke");
    }
  }, [cancel, levels, listening, status, stop]);

  const bundled =
    !openAi &&
    (!endpoint || endpoint.replace(/\/$/, "") === defaultLocalTranscriptionBaseUrl);
  const toggle = async () => {
    if (listening) {
      setListening(false);
      // What was said so far is still written, however softly.
      if (status === "recording") void stop();
      else if (status === "requesting-permission") cancel();
      return;
    }
    if (bundled && isDesktop && (await speech.refresh()).phase === "missing")
      return setOffer(true);
    setSaid("");
    setListening(true);
  };

  const working = status !== "recording" && status !== "idle" && status !== "error";
  const level = Math.min(1, levels.at(-1) ?? 0);
  return (
    <div className="paper-dictation" role="group" aria-label="Speak into the paper">
      {offer ? (
        <LocalSpeechInstallCard
          state={speech.state}
          onInstall={() =>
            void speech.install().then((ready) => {
              if (!ready) return;
              setOffer(false);
              setListening(true);
            })
          }
          onDismiss={() => setOffer(false)}
        />
      ) : null}
      <button
        type="button"
        className="paper-dictation-button"
        aria-pressed={listening}
        // The cursor stays in the paper.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => void toggle()}
      >
        {listening ? (
          <Square size={16} fill="currentColor" aria-hidden="true" />
        ) : (
          <Mic size={20} aria-hidden="true" />
        )}
        {listening ? "Stop listening" : "Speak into the paper"}
      </button>
      <div className="paper-dictation-said">
        <p role="status">
          {error && !nothingHeard ? error.message : working ? "Writing…" : said}
        </p>
        {listening ? (
          <small>
            Say “new paragraph”, “new section …”, “math x squared”, “new equation …”,
            “go to the end”, “undo that”, “make the PDF” or “stop listening”.
          </small>
        ) : null}
      </div>
      {listening ? (
        <span className="paper-dictation-level" aria-hidden="true">
          {working ? (
            <LoaderCircle size={20} className="spin" />
          ) : (
            <i style={{ transform: `scale(${0.35 + level * 0.65})` }} />
          )}
        </span>
      ) : null}
    </div>
  );
}
