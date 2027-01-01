import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ChatModelOption } from "../features/ai/chatModelOptions";

/** A stop that is only passed on the way to another is not chosen. */
const settleMs = 250;

/** LatexDo's own models on one line, from the quickest to the most able. */
export function ModelDial({
  models,
  onSelect,
  onDownload,
}: {
  models: readonly ChatModelOption[];
  onSelect: (id: string) => void;
  onDownload: () => void;
}) {
  const active = models.findIndex((model) => model.active);
  const [at, setAt] = useState(Math.max(0, active));
  const waiting = useRef<{ timer: number; choose: () => void } | null>(null);
  const model = models[Math.min(at, models.length - 1)]!;

  // Closed right after: what was chosen still counts.
  useEffect(
    () => () => {
      if (!waiting.current) return;
      window.clearTimeout(waiting.current.timer);
      waiting.current.choose();
    },
    [],
  );

  const move = (next: number) => {
    setAt(next);
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = null;
    const wanted = models[next]!;
    if (!wanted.available || wanted.active) return;
    const choose = () => {
      waiting.current = null;
      onSelect(wanted.id);
    };
    waiting.current = { timer: window.setTimeout(choose, settleMs), choose };
  };

  const state = model.reason ?? "On this computer";
  return (
    <div className="model-dial">
      <strong data-on={model.active || undefined}>{model.label}</strong>
      <small>{state}</small>
      <div
        className="model-dial-line"
        data-off={!model.available || undefined}
        style={
          { "--at": models.length > 1 ? at / (models.length - 1) : 0 } as CSSProperties
        }
      >
        <div className="model-dial-stops" aria-hidden="true">
          {models.map(({ id }) => (
            <i key={id} />
          ))}
        </div>
        <span aria-hidden="true" />
        <input
          type="range"
          min={0}
          max={models.length - 1}
          step={1}
          value={at}
          aria-label="LatexDo model"
          aria-valuetext={`${model.label}, ${state}`}
          onChange={(event) => move(Number(event.target.value))}
        />
      </div>
      {/* Kept in its place, so that the line does not move under the hand. */}
      <div className="model-dial-do">
        {model.download ? (
          <button type="button" onClick={onDownload}>
            Download…
          </button>
        ) : model.available && !model.active ? (
          <button type="button" onClick={() => onSelect(model.id)}>
            Use
          </button>
        ) : null}
      </div>
    </div>
  );
}
