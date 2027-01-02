import { useEffect, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import { pickVoice } from "../readAloud/voices";
import "./accessibility.css";

/** Says what is on a page of the setup, for who cannot read it. */
export function ReadPageButton({ texts }: { texts: readonly string[] }) {
  const speech = window.speechSynthesis;
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => speech?.cancel(), [speech]);
  if (!speech) return null;

  const toggle = () => {
    speech.cancel();
    if (speaking) return setSpeaking(false);
    const voice = pickVoice(speech.getVoices(), "");
    const parts = texts.map((text) => {
      const part = new SpeechSynthesisUtterance(text);
      part.lang = voice?.lang ?? "en-US";
      if (voice) part.voice = voice;
      return part;
    });
    parts[parts.length - 1]!.onend = () => setSpeaking(false);
    for (const part of parts) {
      part.onerror = () => setSpeaking(false);
      speech.speak(part);
    }
    setSpeaking(true);
  };

  const name = speaking ? "Stop reading" : "Read this page to me";
  return (
    <button
      type="button"
      className="read-page"
      aria-label={name}
      title={name}
      onClick={toggle}
    >
      {speaking ? (
        <Square size={15} fill="currentcolor" aria-hidden="true" />
      ) : (
        <Volume2 size={19} aria-hidden="true" />
      )}
    </button>
  );
}
