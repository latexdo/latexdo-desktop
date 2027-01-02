import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import appIconUrl from "../build/icon.svg";
import { installBrowserApis } from "./browserApi";
import { RendererErrorBoundary } from "./RendererErrorBoundary";
import { liteIsOn } from "./lite/lite";
import { installRendererDiagnostics } from "./rendererDiagnostics";
import "./silentIcons";

const favicon =
  document.querySelector<HTMLLinkElement>("link[rel='icon']") ??
  document.createElement("link");
favicon.rel = "icon";
favicon.type = "image/svg+xml";
favicon.href = appIconUrl;

if (!favicon.parentElement) {
  document.head.appendChild(favicon);
}

installBrowserApis();
installRendererDiagnostics();

// The window never scrolls; panels scroll inside it. Should anything scroll
// it anyway, snap back so the title bar cannot slide out of view.
window.addEventListener(
  "scroll",
  () => {
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
  },
  { passive: true },
);

// Only one of the two is ever loaded: that is what makes Lite light.
const loaded = liteIsOn() ? import("./lite/LiteApp") : import("./FullApp");

void loaded.then(({ default: Root }) =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <RendererErrorBoundary>
        <Root />
      </RendererErrorBoundary>
    </StrictMode>,
  ),
);
