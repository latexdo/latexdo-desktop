import React from "react";
import { ExternalLink } from "lucide-react";
import { legalPrivacyUrl, legalTermsUrl } from "../features/settings/settings";
import { Sheet } from "./Sheet";

interface LegalAcceptanceGateProps {
  onAccept: () => void;
  onOpenExternal: (url: string) => void;
  productName?: string;
}

export const LegalAcceptanceGate: React.FC<LegalAcceptanceGateProps> = ({
  onAccept,
  onOpenExternal,
  productName = "LatexDo",
}) => {
  const [termsAccepted, setTermsAccepted] = React.useState(false);
  const [privacyAccepted, setPrivacyAccepted] = React.useState(false);
  const canContinue = termsAccepted && privacyAccepted;

  const openPolicy = (event: React.MouseEvent<HTMLAnchorElement>, url: string) => {
    event.preventDefault();
    onOpenExternal(url);
  };

  return (
    <Sheet
      title="Terms and Privacy"
      subtitle={`Accept both policies before using ${productName}.`}
      className="legal-acceptance"
      footer={
        <button
          type="submit"
          form="legal-acceptance-form"
          className="sheet-main"
          disabled={!canContinue}
        >
          Continue
        </button>
      }
    >
      <form
        id="legal-acceptance-form"
        className="sheet-rows"
        onSubmit={(event) => {
          event.preventDefault();
          if (canContinue) onAccept();
        }}
      >
        <label className="sheet-row">
          <input
            type="checkbox"
            aria-label="Accept Terms of Use"
            checked={termsAccepted}
            onChange={(event) => setTermsAccepted(event.target.checked)}
          />
          <span>
            I accept the{" "}
            <a
              href={legalTermsUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => openPolicy(event, legalTermsUrl)}
            >
              Terms of Use <ExternalLink size={12} />
            </a>
            .
          </span>
        </label>

        <label className="sheet-row">
          <input
            type="checkbox"
            aria-label="Accept Privacy Policy"
            checked={privacyAccepted}
            onChange={(event) => setPrivacyAccepted(event.target.checked)}
          />
          <span>
            I accept the{" "}
            <a
              href={legalPrivacyUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => openPolicy(event, legalPrivacyUrl)}
            >
              Privacy Policy <ExternalLink size={12} />
            </a>
            .
          </span>
        </label>
      </form>
    </Sheet>
  );
};
