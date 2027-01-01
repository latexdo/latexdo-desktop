import { Component, type ErrorInfo, type ReactNode } from "react";
import { RotateCw } from "lucide-react";
import appIconUrl from "../build/icon.svg";
import { ProblemScreen } from "./ProblemScreen";
import { WritersQuote } from "./WritersQuote";
import { reportRendererIssue } from "./rendererDiagnostics";

interface RendererErrorBoundaryProps {
  children: ReactNode;
}

interface RendererErrorBoundaryState {
  error: Error | null;
  reloading: boolean;
}

/** Light or dark as chosen in the app: what knew it is gone by now. */
function savedLook(): string {
  try {
    const { appearanceMode } = JSON.parse(
      window.localStorage.getItem("latexdo.settings") ?? "{}",
    );
    if (appearanceMode === "light" || appearanceMode === "dark") return appearanceMode;
  } catch {
    // As the system, then.
  }
  return "light dark";
}

export class RendererErrorBoundary extends Component<
  RendererErrorBoundaryProps,
  RendererErrorBoundaryState
> {
  state: RendererErrorBoundaryState = { error: null, reloading: false };

  static getDerivedStateFromError(error: Error): RendererErrorBoundaryState {
    return { error, reloading: false };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportRendererIssue("renderer-react-error", error, {
      componentStack: info.componentStack,
      source: "react-error-boundary",
    });
  }

  private reload = () => {
    this.setState({ reloading: true });
    window.latexdo.reloadWindow().catch(() => this.setState({ reloading: false }));
  };

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <main className="problem-window" style={{ colorScheme: savedLook() }}>
        <ProblemScreen
          whole
          picture={<img src={appIconUrl} alt="" />}
          lead={<WritersQuote />}
          title="LatexDo needs a fresh start"
          text="Your saved files are safe."
          error={this.state.error}
        >
          <button
            type="button"
            className="problem-action"
            autoFocus
            aria-busy={this.state.reloading}
            onClick={this.reload}
          >
            <RotateCw size={16} aria-hidden="true" />
            Reload LatexDo
          </button>
        </ProblemScreen>
      </main>
    );
  }
}
