import { Palette } from "lucide-react";
import { pdfReadingThemes, type PdfReadingTheme } from "../features/pdf/readingThemes";

export function PdfThemePicker({
  value,
  onChange,
}: {
  value: PdfReadingTheme;
  onChange: (theme: PdfReadingTheme) => void;
}) {
  return (
    <label className="pdf-theme-picker" title="Paper color, for reading only">
      <Palette size={16} aria-hidden="true" />
      <select
        aria-label="PDF reading theme"
        value={value}
        onChange={(event) => onChange(event.target.value as PdfReadingTheme)}
      >
        {pdfReadingThemes.map((theme) => (
          <option key={theme.id} value={theme.id}>
            {theme.label}
          </option>
        ))}
      </select>
    </label>
  );
}
