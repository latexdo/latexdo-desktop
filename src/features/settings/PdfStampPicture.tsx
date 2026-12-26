import "./pdfStampPicture.css";

/** What the stamp looks like, and where it goes: says it without words. */
export function PdfStampPicture() {
  return (
    <svg
      className="pdf-stamp-picture"
      width="58"
      height="72"
      viewBox="0 0 58 72"
      aria-hidden="true"
    >
      <rect x="0.5" y="0.5" width="57" height="71" rx="4" className="is-page" />
      <path d="M17 9h24" strokeWidth="3" className="is-text" />
      <path
        d="M9 18h40M9 23h40M9 28h40M9 33h40M9 38h40M9 43h40M9 48h26"
        strokeWidth="1.6"
        className="is-text"
      />
      <rect x="27" y="58" width="22" height="7" rx="3.5" className="is-stamp" />
      <rect x="29" y="59.8" width="3.4" height="3.4" rx="1" className="is-mark" />
      <path d="M34.6 61.5h11" strokeWidth="1.6" className="is-word" />
    </svg>
  );
}
