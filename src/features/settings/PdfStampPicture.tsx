import logoUrl from "../../../build/icon.svg";
import "./pdfStampPicture.css";

/** The stamp itself, at the foot of a page: says it without words. */
export function PdfStampPicture() {
  return (
    <span className="pdf-stamp-picture" aria-hidden="true">
      <i />
      <i />
      <span>
        <img src={logoUrl} alt="" />
        Done in <b>LatexDo</b>
      </span>
    </span>
  );
}
