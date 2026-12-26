import { useState, type InputHTMLAttributes } from "react";

type NumberFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "min" | "max" | "onChange"
> & {
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
  /** Wait for Enter or leaving the field, when a half-typed number does harm. */
  commitOnLeave?: boolean;
};

/**
 * A whole-number input that can be cleared and retyped: what is typed stays as
 * it is until the field is left, and only numbers within the limits are used.
 */
export function NumberField({
  value,
  min,
  max,
  onCommit,
  commitOnLeave = false,
  onBlur,
  onKeyDown,
  ...props
}: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [knownValue, setKnownValue] = useState(value);
  // A value changed from elsewhere, such as by undo, replaces a half-typed one.
  if (value !== knownValue) {
    setKnownValue(value);
    if (draft !== null && Number(draft) !== value) setDraft(null);
  }

  const commit = (number: number) => {
    if (number !== value) onCommit(number);
  };
  const finish = () => {
    if (draft === null) return;
    setDraft(null);
    const number = Math.round(Number(draft));
    if (draft.trim() && Number.isFinite(number))
      commit(Math.min(max, Math.max(min, number)));
  };

  return (
    <input
      {...props}
      type="number"
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(event) => {
        const text = event.target.value;
        setDraft(text);
        // The arrows of the field report no input type: a step is a whole choice.
        const typed = Boolean((event.nativeEvent as InputEvent).inputType);
        const number = Number(text);
        if (
          text.trim() &&
          Number.isInteger(number) &&
          number >= min &&
          number <= max &&
          !(typed && commitOnLeave)
        )
          commit(number);
      }}
      onBlur={(event) => {
        finish();
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") finish();
        onKeyDown?.(event);
      }}
    />
  );
}
