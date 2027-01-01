import { useEffect, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import { pickVoice } from "../readAloud/voices";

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

  return (
    <button type="button" className="read-page" onClick={toggle}>
      {speaking ? (
        <Square size={16} aria-hidden="true" />
      ) : (
        <Volume2 size={18} aria-hidden="true" />
      )}
      {speaking ? "Stop reading" : "Read this page to me"}
    </button>
  );
}
