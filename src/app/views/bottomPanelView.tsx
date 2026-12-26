import { CircleAlert, Command, LoaderCircle, TerminalSquare, X } from "lucide-react";
import { Suspense } from "react";
import { TerminalPanel, ToolchainSetupCard } from "../appShared";
import { ProblemsPanel } from "../../components/ProblemsPanel";
import { checkFor, findingKey, toFinding } from "../../features/checks/checkProblems";
import { dismissFinding } from "../../features/checks/checksStore";
import { WarningsPanel } from "../../features/checks/WarningsPanel";
import type { Diagnostic, DiagnosticFix } from "../../types";
import type { AppCtx } from "../appContext";

export function renderPanelTabs(ctx: AppCtx) {
  const { activePanel, diagnostics, openPanel, setPanelVisible } = ctx;
  return (
    <div className="panel-tabs">
      <button
        className={activePanel === "problems" ? "active" : ""}
        onClick={() => openPanel("problems")}
        data-tour-id="problems"
      >
        <CircleAlert size={13} />
        Problems
        {diagnostics.length ? (
          <span className="count-badge">{diagnostics.length}</span>
        ) : null}
      </button>
      <button
        className={activePanel === "output" ? "active" : ""}
        onClick={() => openPanel("output")}
      >
        <Command size={13} />
        Output
      </button>
      {ctx.terminalAllowed ? (
        <button
          className={activePanel === "terminal" ? "active" : ""}
          onClick={() => openPanel("terminal")}
        >
          <TerminalSquare size={13} />
          Terminal
        </button>
      ) : null}
      <div />
      <button
        className="panel-close"
        onClick={() => setPanelVisible(false)}
        aria-label="Close bottom panel"
      >
        <X size={15} />
      </button>
    </div>
  );
}

/** What can be done with a problem, the same in Problems and in Warnings. */
function problemActions(ctx: AppCtx) {
  const { projectId } = ctx;
  return {
    rootFile: ctx.rootFile,
    onOpen: (diagnostic: Diagnostic) => void ctx.openDiagnostic(diagnostic),
    onApplyFix: (diagnostic: Diagnostic, fix: DiagnosticFix) =>
      void ctx.applyLatexDiagnosticFix(diagnostic, fix),
    onApplyReplacement: ctx.applyDiagnosticReplacement,
    onDismiss: projectId
      ? (diagnostic: Diagnostic) => {
          const finding = toFinding(diagnostic);
          dismissFinding(projectId, {
            check: checkFor(diagnostic),
            key: findingKey(finding),
            finding,
          });
        }
      : undefined,
  };
}

/** The Warnings side panel. */
export function renderWarnings(ctx: AppCtx) {
  // Outside Developer Mode this is also where a failed PDF is explained.
  const plain = !ctx.terminalAllowed;
  const setup = plain ? ctx.activeCompilerSetupIssue : null;
  return (
    <WarningsPanel
      projectId={ctx.projectId}
      checks={ctx.projectChecks}
      onOpenChecks={() => ctx.openSidebar("checks")}
    >
      {setup ? (
        <ToolchainSetupCard
          issue={setup}
          onOpenExternal={ctx.openExternalLink}
          onInstalled={() => void ctx.compile()}
        />
      ) : (
        <ProblemsPanel
          {...problemActions(ctx)}
          name={plain ? "Problems" : "Warnings"}
          plain={plain}
          diagnostics={
            plain
              ? ctx.diagnostics
              : ctx.diagnostics.filter(({ severity }) => severity === "warning")
          }
        />
      )}
    </WarningsPanel>
  );
}

export function renderPanelPane(ctx: AppCtx) {
  const { activePanel, compile, diagnostics, openExternalLink } = ctx;
  const activeCompilerSetupIssue = ctx.activeCompilerSetupIssue!;
  return (
    <section
      id="problems-panel"
      aria-label="Problems"
      className={`panel-pane panel-pane-problems ${
        activePanel === "problems" ? "" : "hidden"
      }`}
    >
      {activeCompilerSetupIssue ? (
        <ToolchainSetupCard
          issue={activeCompilerSetupIssue}
          onOpenExternal={openExternalLink}
          onInstalled={() => void compile()}
        />
      ) : (
        <ProblemsPanel
          {...problemActions(ctx)}
          diagnostics={diagnostics}
          dismissed={ctx.dismissedProblems}
          onShowDismissed={() => ctx.openSidebar("warnings")}
        />
      )}
    </section>
  );
}

export function renderPanelContent(ctx: AppCtx) {
  const {
    refreshAfterTerminalCommand,
    activePanel,
    compileResult,
    latexDoCommandService,
    projectId,
    projectPath,
    statusMessage,
    terminalStarted,
  } = ctx;
  return (
    <div className="panel-content">
      {renderPanelPane(ctx)}
      <section
        aria-label="Output"
        className={`panel-pane ${activePanel === "output" ? "" : "hidden"}`}
      >
        <p className="status-message" role="status">
          {statusMessage}
        </p>
        <pre className="build-output">
          {compileResult?.output || "Compile the project to see build output."}
        </pre>
      </section>
      {ctx.terminalAllowed && terminalStarted ? (
        <section
          className={`panel-pane panel-pane-terminal ${
            activePanel === "terminal" ? "" : "hidden"
          }`}
        >
          <Suspense
            fallback={
              <div className="panel-empty" aria-label="Loading terminal">
                <LoaderCircle className="spin" size={16} />
              </div>
            }
          >
            <TerminalPanel
              projectId={projectId}
              workspacePath={projectPath}
              active={activePanel === "terminal"}
              commandService={latexDoCommandService}
              onCommandSettled={() => void refreshAfterTerminalCommand()}
            />
          </Suspense>
        </section>
      ) : null}
    </div>
  );
}
