import App from "./App";
import { CollaborationProvider } from "./collaboration/CollaborationProvider";
import { installTitleTips } from "./components/titleTips";
import "./styles/tokens.css";
import "./styles.css";
import "./styles/hover.css";

installTitleTips();

export default function FullApp() {
  return (
    <CollaborationProvider>
      <App />
    </CollaborationProvider>
  );
}
