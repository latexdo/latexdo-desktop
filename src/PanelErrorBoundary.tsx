import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportRendererIssue } from "./rendererDiagnostics";

/**
 * Keeps a bug in one part of the window (a panel, a tool tab, the chat) from
 * taking the editor and unsaved text down with it.
 */
export class PanelErrorBoundary extends Component<
  { name: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportRendererIssue("renderer-react-error", error, {
      componentStack: info.componentStack,
      source: `panel: ${this.props.name}`,
    });
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="panel-error" role="alert">
        <strong>{this.props.name} stopped working</strong>
        <p>Your document is safe, and the rest of LatexDo still works.</p>
        <button type="button" onClick={() => this.setState({ failed: false })}>
          Try again
        </button>
      </div>
    );
  }
}
