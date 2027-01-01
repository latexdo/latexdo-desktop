import { uiLocale } from "../../uiLocale";

/** A few sensible numbers, and the one that is set, whatever it is. */
export function NumberChoice({
  choices,
  value,
  onChange,
}: {
  choices: readonly number[];
  value: number;
  onChange: (value: number) => void;
}) {
  const all = [...new Set([...choices, value])].sort((a, b) => a - b);
  return (
    <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
      {all.map((choice) => (
        <option key={choice} value={choice}>
          {choice.toLocaleString(uiLocale())}
        </option>
      ))}
    </select>
  );
}
