import { Component, type ErrorInfo, type ReactNode } from "react";
import { RotateCw, Unplug } from "lucide-react";
import { ProblemScreen } from "./ProblemScreen";
import { reportRendererIssue } from "./rendererDiagnostics";

/**
 * Keeps a bug in one part of the window (a panel, a tool tab, the chat) from
 * taking the editor and unsaved text down with it.
 */
export class PanelErrorBoundary extends Component<
  { name: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportRendererIssue("renderer-react-error", error, {
      componentStack: info.componentStack,
      source: `panel: ${this.props.name}`,
    });
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <ProblemScreen
        picture={<Unplug size={22} strokeWidth={1.75} />}
        title={`${this.props.name} stopped working`}
        text="The rest of LatexDo still works."
        error={this.state.error}
      >
        <button
          type="button"
          className="problem-action"
          onClick={() => this.setState({ error: null })}
        >
          <RotateCw size={14} aria-hidden="true" />
          Try again
        </button>
      </ProblemScreen>
    );
  }
}
