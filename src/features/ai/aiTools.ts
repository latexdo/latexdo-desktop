// Tool definitions + dispatcher for the AI agent.
//
// Tools are what make this an *integrated* agent rather than a chat box: the
// model reads and edits the LaTeX, compiles, reads diagnostics, and calls the
// existing rule-based checkers. Tool implementations are injected via
// AgentContext so this module stays decoupled from App internals and testable.

import type { AiAccessConfig } from "./aiConfig";
import type { ToolResult, ToolSchema } from "./aiTypes";
import {
  executeLibraryTool,
  isLibraryTool,
  isReadingLibraryTool,
  libraryToolSchemas,
  type LibraryAccess,
} from "../library/libraryTools";
import { isNeedsTool, needsTools } from "../needs/needs";
import {
  researchKinds,
  searchResearch,
  type ResearchOptions,
  type ResearchRequest,
} from "./researchSearch";
import {
  followCitations,
  readPaper,
  type FollowRequest,
  type ReadRequest,
} from "./researchPapers";
import type { StepProgress } from "./agentSteps";
import type { GraphFilterRequest } from "../graph/graphWorkspace";
import {
  containsTikz,
  preambleEditFor,
  prepareTikzSnippet,
  tikzRequirements,
  withPreambleEdit,
} from "../tikz/tikzSnippet";

export interface EditProposal {
  /** File the edit targets (relative path); for the library, what it does. */
  path: string;
  /** Whole-file replacement or a selection replacement. */
  kind: "replace-selection" | "insert-at-cursor" | "replace-file" | "library";
  newText: string;
  /** For diff UI. */
  oldText?: string;
  /** Provenance label shown in the approval UI. */
  source?: "agent" | "reformulate";
  /** Lines a TikZ figure adds to the preamble, shown in the approval UI. */
  preambleLines?: string[];
}

export interface CompileSummary {
  ok: boolean;
  log: string;
  diagnostics: string[];
}

/**
 * The bridge between abstract tools and the concrete editor/project. App wires
 * real implementations; tests can pass fakes.
 */
export interface AgentContext {
  workspaceTab?: () => {
    id: string;
    label: string;
    kind: "document" | "knowledge-graph" | "other";
  } | null;
  getKnowledgeGraph?: (offset: number) => Promise<string>;
  filterKnowledgeGraph?: (request: GraphFilterRequest) => Promise<string>;
  /** The person's reference library; absent in the browser build. */
  library?: LibraryAccess;
  /** What LatexDo shows the person on its own, and changing it. */
  needs?: {
    describe: () => string;
    /** Says what was changed, and what was held back as nobody asked for it. */
    change: (
      args: Record<string, unknown>,
      conversation: string,
    ) => { done: string | null; held: string[] };
  };
  /** Searches open research databases online. */
  searchResearch?: (
    request: ResearchRequest,
    options?: ResearchOptions,
  ) => Promise<string>;
  /** Reads the free full text of one paper, or its abstract. */
  readPaper?: (request: ReadRequest, options?: ResearchOptions) => Promise<string>;
  /** Goes from a paper to the ones that cite it, or that it cites. */
  followCitations?: (
    request: FollowRequest,
    options?: ResearchOptions,
  ) => Promise<string>;
  /** Set where the assistant is there for research, not for the paper. */
  purpose?: "research";
  /** What the person wrote in this chat, and what they were answering to. */
  conversation?: () => string;
  /** True only when a real LatexDo project/workspace is open. */
  hasProject?: () => boolean;
  projectName: () => string;
  activeFilePath: () => string | null;
  listFiles: () => Promise<string[]>;
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
  documentText: () => string;
  selection: () => { text: string; hasSelection: boolean };
  applyEdit: (proposal: EditProposal) => Promise<void>;
  compile: () => Promise<CompileSummary>;
  /** Compiles and scrolls the PDF preview to the figure under the cursor. */
  showFigure?: () => Promise<CompileSummary>;
  runChecks: (kind: string) => Promise<string>;
  /** Adds the author's own check; returns its title, or null when refused. */
  addCheck?: (rule: string) => string | null;
  insertCitation: (query: string) => Promise<string>;
  /**
   * Rank the project bibliography against a passage of prose and return source
   * keys and evidence. The editor layer chooses the LaTeX citation command.
   */
  recommendCitations: (passage: string) => Promise<string>;
  /** Returns true if the user approved the proposed edit. */
  requestApproval: (proposal: EditProposal) => Promise<boolean>;
}

export interface AgentToolCapabilities {
  hasKnowledgeGraph?: boolean;
  hasLibrary?: boolean;
  hasNeeds?: boolean;
  hasOnlineResearch?: boolean;
  hasProject: boolean;
  hasActiveDocument: boolean;
  hasSelection: boolean;
  access: AiAccessConfig;
}

export const agentToolSchemas: ToolSchema[] = [
  ...needsTools,
  {
    name: "search_research",
    description:
      "Search online for research, with or without a project. papers asks OpenAlex, Crossref, arXiv, Europe PMC, HAL, DOAJ, OpenAIRE and INSPIRE together and returns one ranked list with abstracts, citation counts and links, without retracted papers. background searches Wikipedia, code searches GitHub and Hugging Face models, data searches Zenodo and Hugging Face datasets. Several short searches with different words find more than one long one.",
    params: {
      query: {
        type: "string",
        description:
          "Two to eight topic words, in English for the widest coverage. It is sent to these services: never put text from the user's paper in it.",
      },
      kind: {
        type: "string",
        enum: [...researchKinds],
        description: "What to look for; papers when left out.",
      },
      from_year: {
        type: "integer",
        description: "Only from this year on, when recent work is wanted.",
      },
      sort: {
        type: "string",
        enum: ["best", "newest"],
        description: "best (default) weighs topic match, sources and citations.",
      },
      limit: { type: "integer", description: "How many to return, 3 to 15." },
      why: {
        type: "string",
        description:
          "One short sentence for the user, in their language: why you do this now.",
      },
    },
    required: ["query"],
  },
  {
    name: "read_paper",
    description:
      "Read one paper found by search_research further than its abstract: its free full text when there is one (arXiv, open access), otherwise its whole abstract. Use it for the two to four papers that matter most, before you rely on them.",
    params: {
      link: {
        type: "string",
        description: "The paper's DOI or arXiv link, exactly as in the results.",
      },
      title: { type: "string", description: "The paper's title, shown to the user." },
      about: {
        type: "string",
        description:
          "The words of what you look for, for example 'sample size effect size limitations'. The passages about it are returned.",
      },
      why: {
        type: "string",
        description:
          "One short sentence for the user, in their language: why you do this now.",
      },
    },
    required: ["link"],
  },
  {
    name: "follow_citations",
    description:
      "From one paper to others, most cited first: cited_by gives the later papers that cite it, references the earlier ones it builds on. Finds what words do not, such as newer work, replications and criticism.",
    params: {
      link: {
        type: "string",
        description: "The paper's DOI or arXiv link, exactly as in the results.",
      },
      title: { type: "string", description: "The paper's title, shown to the user." },
      direction: {
        type: "string",
        enum: ["cited_by", "references"],
        description: "cited_by for later work, references for earlier work.",
      },
      limit: { type: "integer", description: "How many to return, 3 to 20." },
      why: {
        type: "string",
        description:
          "One short sentence for the user, in their language: why you do this now.",
      },
    },
    required: ["link", "direction"],
  },
  {
    name: "get_knowledge_graph",
    description:
      "Inspect the targeted Knowledge Graph tab: real bibliography entries, current visible keys and filters, and the root paper path. Returns up to 200 entries; use offset for more.",
    params: {
      offset: { type: "integer", description: "Entry offset, starting at 0." },
    },
    required: [],
  },
  {
    name: "filter_knowledge_graph",
    description:
      "Change which bibliography entries are SHOWN in the targeted Knowledge Graph tab. Use related for entries relevant to the user's paper (reads the root paper and included sources, including unsaved edits); cited for cited entries; query for metadata search; keys for a chosen subset; all to reset. This changes only the view, never bibliography files. Results include real keys and relevance evidence.",
    params: {
      mode: {
        type: "string",
        enum: ["all", "cited", "related", "query", "keys"],
        description: "Filter to display.",
      },
      query: { type: "string", description: "Metadata search text for query mode." },
      keys: {
        type: "string",
        description: "Comma-separated real bibliography keys for keys mode.",
      },
      paper_path: {
        type: "string",
        description:
          "Optional project-relative paper path for related mode; defaults to the root paper.",
      },
    },
    required: ["mode"],
  },
  {
    name: "list_files",
    description: "List the relative paths of files in the current LaTeX project.",
    params: {},
    required: [],
  },
  {
    name: "read_file",
    description: "Read the full contents of a file in the project by relative path.",
    params: {
      path: {
        type: "string",
        description: "Relative path, e.g. sections/intro.tex",
      },
    },
    required: ["path"],
  },
  {
    name: "get_selection",
    description:
      "Get the text currently selected in the editor (or note that nothing is selected).",
    params: {},
    required: [],
  },
  {
    name: "get_active_document",
    description: "Get the full text of the file currently open in the editor.",
    params: {},
    required: [],
  },
  {
    name: "edit_selection",
    description:
      "Replace the current editor selection with new LaTeX. Use for rewriting, fixing, or translating the selected passage.",
    params: {
      new_text: {
        type: "string",
        description: "Replacement LaTeX for the selection.",
      },
      explanation: {
        type: "string",
        description: "One short sentence describing the change for the user.",
      },
    },
    required: ["new_text"],
  },
  {
    name: "insert_at_cursor",
    description:
      "Insert LaTeX at the current cursor position (e.g. a generated table, figure, or paragraph).",
    params: {
      text: { type: "string", description: "LaTeX to insert." },
      explanation: {
        type: "string",
        description: "Short description of the insertion.",
      },
    },
    required: ["text"],
  },
  {
    name: "update_figure",
    description:
      "Replace the selected TikZ figure (selected automatically after you insert one) with a corrected version. Use it to fix a figure that did not compile.",
    params: {
      tikz: {
        type: "string",
        description:
          "The corrected figure, e.g. a figure environment with its tikzpicture.",
      },
      explanation: {
        type: "string",
        description: "Short description of the fix.",
      },
    },
    required: ["tikz"],
  },
  {
    name: "replace_in_file",
    description:
      "Change part of a project file: replaces one exact passage with new text. The best way to fix an error or edit a section without rewriting the file. old_text must match the file exactly, including whitespace, and appear once; read the file first and copy it.",
    params: {
      path: { type: "string", description: "Relative path, e.g. main.tex" },
      old_text: {
        type: "string",
        description:
          "The exact text to replace, with enough surrounding lines to be unique.",
      },
      new_text: { type: "string", description: "The replacement text." },
      explanation: {
        type: "string",
        description: "One short sentence describing the change for the user.",
      },
    },
    required: ["path", "old_text", "new_text"],
  },
  {
    name: "write_file",
    description:
      "Create a new file, or rewrite a whole file. To change part of an existing file, use replace_in_file instead.",
    params: {
      path: { type: "string", description: "Relative path to write." },
      content: { type: "string", description: "Full new file contents." },
      explanation: {
        type: "string",
        description: "Short description of the change.",
      },
    },
    required: ["path", "content"],
  },
  {
    name: "compile",
    description:
      "Compile the project to PDF and return whether it succeeded plus any error diagnostics. Use this to verify your edits.",
    params: {},
    required: [],
  },
  {
    name: "run_checks",
    description:
      "Run one of LatexDo's built-in rule-based checkers on the whole paper as it is now and return its findings with file and line. The rules match text and can be wrong: confirm each finding in the source before acting on it.",
    params: {
      kind: {
        type: "string",
        description: "Which checker to run.",
        enum: [
          "conference",
          "citations",
          "structure",
          "reproducibility",
          "acronyms",
          "notation",
          "pdf-compliance",
        ],
      },
    },
    required: ["kind"],
  },
  {
    name: "add_check",
    description:
      "Add the author's own check to LatexDo's Checks panel, where it is run on the paper like the built-in ones. Use it only when the user asks to add a check or to always check for something.",
    params: {
      rule: {
        type: "string",
        description:
          "The rule the paper must follow, as one clear sentence, e.g. 'Every figure is explained in the text'.",
      },
    },
    required: ["rule"],
  },
  {
    name: "insert_citation",
    description:
      "Search the project bibliography for a real reference matching a query. Returns bibliography keys and metadata; citation LaTeX syntax is chosen separately from the user's document style.",
    params: {
      query: {
        type: "string",
        description: "Author, title words, or topic to match.",
      },
    },
    required: ["query"],
  },
  {
    name: "recommend_citations",
    description:
      "Given paper prose, rank real references from the project's bibliography. Returns bibliography keys and relevance evidence only. Citation LaTeX syntax is chosen separately from the user's document style.",
    params: {
      passage: {
        type: "string",
        description:
          "The exact sentence or paragraph needing support. Pass actual prose.",
      },
    },
    required: ["passage"],
  },
  ...libraryToolSchemas,
];

const mutatingToolNames = new Set([
  "edit_selection",
  "insert_at_cursor",
  "update_figure",
  "replace_in_file",
  "write_file",
]);

const researchToolNames = new Set([
  "search_research",
  "read_paper",
  "follow_citations",
]);

export function isMutatingAgentTool(name: string): boolean {
  return (
    mutatingToolNames.has(name) || (isLibraryTool(name) && !isReadingLibraryTool(name))
  );
}

export function availableAgentToolSchemas(caps: AgentToolCapabilities): ToolSchema[] {
  return agentToolSchemas.filter((tool) => {
    // The library belongs to the person, not to a project.
    if (isLibraryTool(tool.name))
      return Boolean(
        caps.hasLibrary &&
        caps.access.bibliography &&
        (tool.name !== "add_library_items_to_paper" ||
          (caps.hasProject && caps.access.projectFiles)),
      );
    // So does what LatexDo shows them. It tells who they are, like the profile.
    if (isNeedsTool(tool.name))
      return Boolean(caps.hasNeeds && caps.access.researcherProfile);
    if (researchToolNames.has(tool.name))
      return Boolean(caps.hasOnlineResearch && caps.access.onlineResearch);
    if (!caps.hasProject) return false;
    switch (tool.name) {
      case "get_knowledge_graph":
      case "filter_knowledge_graph":
        return Boolean(
          caps.hasKnowledgeGraph &&
          caps.access.currentEditor &&
          caps.access.bibliography,
        );
      case "list_files":
      case "read_file":
      case "replace_in_file":
      case "write_file":
      case "compile":
      case "run_checks":
      case "add_check":
        return caps.hasProject && caps.access.projectFiles;
      case "insert_citation":
      case "recommend_citations":
        return caps.hasProject && caps.access.bibliography;
      case "get_selection":
        return caps.hasActiveDocument && caps.access.currentEditor;
      case "get_active_document":
      case "insert_at_cursor":
      case "update_figure":
        return caps.hasActiveDocument && caps.access.currentEditor;
      case "edit_selection":
        return caps.hasActiveDocument && caps.hasSelection && caps.access.currentEditor;
      default:
        return false;
    }
  });
}

export function unavailableToolMessage(
  toolName: string,
  caps: AgentToolCapabilities,
): string {
  if (isLibraryTool(toolName)) {
    if (!caps.hasLibrary)
      return "The reference library is available in the LatexDo desktop app only.";
    if (!caps.access.bibliography)
      return "Library tools are disabled in AI settings. Enable Bibliography and citations access before asking me to use the reference library.";
    if (caps.hasProject)
      return "Project file tools are disabled in AI settings. Enable Project files access so I can add references to the paper.";
  }
  if (isNeedsTool(toolName))
    return "Your researcher profile is off in AI settings. Turn it on to talk about what you need, or choose it yourself in Settings, Well-being.";
  if (researchToolNames.has(toolName))
    return "Online research is off in AI settings. Turn on Online research there so I can search for papers.";
  if (!caps.hasProject) {
    return "No LatexDo project is open, so I do not have project tools for that action. Open or create a project first, then I can inspect files or propose edits.";
  }
  if (toolName === "get_knowledge_graph" || toolName === "filter_knowledge_graph") {
    if (!caps.access.currentEditor || !caps.access.bibliography) {
      return "Knowledge graph tools need Current editor and Bibliography and citations access enabled in AI settings.";
    }
    return "Choose Knowledge Graph in the AI target tab selector before asking me to inspect or filter it.";
  }
  if (
    (toolName === "list_files" ||
      toolName === "read_file" ||
      toolName === "replace_in_file" ||
      toolName === "write_file" ||
      toolName === "compile" ||
      toolName === "run_checks" ||
      toolName === "add_check") &&
    !caps.access.projectFiles
  ) {
    return "Project file tools are disabled in AI settings. Enable Project files access before asking me to inspect, compile, or write project files.";
  }
  if (
    (toolName === "get_selection" ||
      toolName === "get_active_document" ||
      toolName === "edit_selection" ||
      toolName === "insert_at_cursor" ||
      toolName === "update_figure") &&
    !caps.access.currentEditor
  ) {
    return "Current editor tools are disabled in AI settings. Enable Current editor access before asking me to inspect or edit the open document.";
  }
  if (
    (toolName === "insert_citation" || toolName === "recommend_citations") &&
    !caps.access.bibliography
  ) {
    return "Bibliography tools are disabled in AI settings. Enable Bibliography and citations access before asking me to inspect references.";
  }
  if (!caps.hasActiveDocument) {
    return "No document is open, so I do not have editor tools for that action. Open a document first, or tell me which project file to inspect.";
  }
  if (toolName === "edit_selection" && !caps.hasSelection) {
    return "No text is selected, so I cannot replace a selection yet. Select the text to change, or tell me the file and exact change you want.";
  }
  return `The ${toolName} tool is not available for this request. I can continue in chat, or you can enable the needed project/editor access in AI settings.`;
}

function ok(content: string, ui?: unknown): ToolResult {
  return { ok: true, content, ui };
}
function fail(content: string): ToolResult {
  return { ok: false, content };
}

/** The person may keep typing while an edit waits for their approval. */
const changedMeanwhile = (path: string) =>
  `${path} changed while the edit was waiting, so nothing was written. Read it again and propose the edit again.`;

function argStr(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  return typeof v === "string" ? v : "";
}

function toolFailureMessage(name: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/no (?:latexdo )?project (?:is )?open/i.test(message)) {
    return "No LatexDo project is open. Ask the user to open or create a project before using project tools.";
  }
  if (/access is disabled in AI settings/i.test(message)) {
    return message;
  }
  if (/no document is open/i.test(message)) {
    return "No document is open. Ask the user to open a document before using editor tools.";
  }
  return `The ${name} tool could not complete: ${message}`;
}

/**
 * Edit text for a proposal. A TikZ figure is cleaned of any document wrapper,
 * and the preamble lines it will add are listed for the approval card.
 */
function figureText(
  text: string,
  ctx: AgentContext,
): Pick<EditProposal, "newText" | "preambleLines"> {
  if (!containsTikz(text)) return { newText: text };
  const prepared = prepareTikzSnippet(text);
  const requirements = tikzRequirements(prepared.body);
  const edit = preambleEditFor(
    ctx.documentText(),
    requirements,
    prepared.preambleLines,
  );
  return {
    // Declared lines ride along on top; the editor moves them to the preamble.
    newText: [...prepared.preambleLines, prepared.body].join("\n"),
    preambleLines: edit
      ? edit.lines
      : requirements.packages.map((name) => `\\usepackage{${name}}`),
  };
}

/** Compiles after a figure edit so the model sees whether it renders. */
async function figureReport(
  proposal: EditProposal,
  ctx: AgentContext,
): Promise<string> {
  const added = proposal.preambleLines?.length
    ? ` Added to the preamble: ${proposal.preambleLines.join(" ")}.`
    : "";
  const result = await (ctx.showFigure ?? ctx.compile)();
  if (result.ok) {
    return `Figure inserted and compiled without errors; the PDF preview now shows it.${added}`;
  }
  const diagnostics = result.diagnostics.slice(0, 12).join("\n");
  return `Figure inserted, but the document does not compile.${added}\nDiagnostics:\n${diagnostics || "(none parsed)"}\n\nLog tail:\n${result.log.slice(-1200)}\n\nThe inserted figure is selected in the editor. Fix it by calling update_figure with the corrected figure; it compiles again automatically.`;
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: AgentContext,
  opts: { autoApprove: boolean; onProgress?: (progress: StepProgress) => void },
): Promise<ToolResult> {
  // Edits ask first unless the user turned approval off in AI settings.
  const approve = (proposal: EditProposal) =>
    opts.autoApprove ? Promise.resolve(true) : ctx.requestApproval(proposal);
  try {
    if (isLibraryTool(name)) {
      if (!ctx.library)
        return fail("The reference library is available in the LatexDo app only.");
      return await executeLibraryTool(name, args, ctx.library, (title, plan) =>
        approve({ path: title, kind: "library", newText: plan }),
      );
    }
    if (isNeedsTool(name)) {
      if (!ctx.needs) return fail("This is not available here.");
      if (name === "get_my_needs") return ok(ctx.needs.describe());
      const { done, held } = ctx.needs.change(args, ctx.conversation?.() ?? "");
      const left = held.length
        ? ` Not changed, they did not mention it: ${held.join(", ")}. Ask first if it matters.`
        : "";
      return done
        ? ok(
            `Done, they can undo it: ${done}.${left} If they asked for anything that is not in this list, such as a subject they never want (less), call set_my_needs again with only that. Otherwise confirm in one short sentence, and talk of nothing else. How it is set now:\n${ctx.needs.describe()}`,
          )
        : fail(
            `Nothing was changed: it is set this way already, or none of the listed values was passed.${left}`,
          );
    }
    switch (name) {
      case "search_research": {
        const query = argStr(args, "query");
        if (!query.trim()) return fail("Missing 'query'.");
        return ok(
          await (ctx.searchResearch ?? searchResearch)(
            {
              query,
              kind: argStr(args, "kind") as ResearchRequest["kind"],
              fromYear: Number(args.from_year) || undefined,
              sort: argStr(args, "sort") === "newest" ? "newest" : "best",
              limit: Number(args.limit) || undefined,
            },
            { onProgress: opts.onProgress },
          ),
        );
      }
      case "read_paper":
        return ok(
          await (ctx.readPaper ?? readPaper)(
            { link: argStr(args, "link"), about: argStr(args, "about") },
            { onProgress: opts.onProgress },
          ),
        );
      case "follow_citations":
        return ok(
          await (ctx.followCitations ?? followCitations)(
            {
              link: argStr(args, "link"),
              direction:
                argStr(args, "direction") === "references" ? "references" : "cited_by",
              limit: Number(args.limit) || undefined,
            },
            { onProgress: opts.onProgress },
          ),
        );
      case "get_knowledge_graph": {
        if (!ctx.getKnowledgeGraph)
          return fail("Choose the Knowledge Graph tab as the AI target first.");
        const offset =
          typeof args.offset === "number" && Number.isFinite(args.offset)
            ? Math.max(0, Math.floor(args.offset))
            : 0;
        return ok(await ctx.getKnowledgeGraph(offset));
      }
      case "filter_knowledge_graph": {
        if (!ctx.filterKnowledgeGraph)
          return fail("Choose the Knowledge Graph tab as the AI target first.");
        const mode = argStr(args, "mode");
        if (!["all", "cited", "related", "query", "keys"].includes(mode))
          return fail(
            "Choose a valid graph filter mode: all, cited, related, query, or keys.",
          );
        if (mode === "query" && !argStr(args, "query").trim())
          return fail("Missing 'query'.");
        if (mode === "keys" && !argStr(args, "keys").trim())
          return fail("Missing 'keys'.");
        return ok(
          await ctx.filterKnowledgeGraph({
            mode: mode as GraphFilterRequest["mode"],
            query: argStr(args, "query"),
            keys: argStr(args, "keys"),
            paperPath: argStr(args, "paper_path"),
          }),
        );
      }
      case "list_files": {
        const files = await ctx.listFiles();
        return ok(files.length ? files.join("\n") : "(no files)");
      }
      case "read_file": {
        const path = argStr(args, "path");
        if (!path) return fail("Missing 'path'.");
        const content = await ctx.readFile(path);
        return ok(content);
      }
      case "get_selection": {
        const sel = ctx.selection();
        return sel.hasSelection ? ok(sel.text) : ok("(nothing selected)");
      }
      case "get_active_document": {
        const path = ctx.activeFilePath();
        if (!path)
          return ok("No document is open. Ask the user to open a document first.");
        return ok(ctx.documentText());
      }
      case "edit_selection": {
        const sel = ctx.selection();
        if (!sel.hasSelection) {
          return ok("No selection to edit. Ask the user to select text first.");
        }
        const path = ctx.activeFilePath();
        if (!path)
          return ok("No document is open. Ask the user to open a document first.");
        const proposal: EditProposal = {
          path,
          kind: "replace-selection",
          ...figureText(argStr(args, "new_text"), ctx),
          oldText: sel.text,
        };
        if (!(await approve(proposal))) {
          return ok("The user declined this edit.");
        }
        await ctx.applyEdit(proposal);
        if (proposal.preambleLines) return ok(await figureReport(proposal, ctx));
        return ok("Selection replaced.");
      }
      case "update_figure": {
        const path = ctx.activeFilePath();
        if (!path)
          return ok("No document is open. Ask the user to open a document first.");
        const tikz = argStr(args, "tikz");
        if (!containsTikz(tikz))
          return fail("Pass the corrected TikZ figure in 'tikz'.");
        const sel = ctx.selection();
        if (!sel.hasSelection || !containsTikz(sel.text)) {
          return ok(
            "No figure is selected. Ask the user to select the figure to replace, or insert a new one with insert_at_cursor.",
          );
        }
        const proposal: EditProposal = {
          path,
          kind: "replace-selection",
          ...figureText(tikz, ctx),
          oldText: sel.text,
        };
        if (!(await approve(proposal))) {
          return ok("The user declined this figure update.");
        }
        await ctx.applyEdit(proposal);
        return ok(await figureReport(proposal, ctx));
      }
      case "insert_at_cursor": {
        const path = ctx.activeFilePath();
        if (!path)
          return ok("No document is open. Ask the user to open a document first.");
        const proposal: EditProposal = {
          path,
          kind: "insert-at-cursor",
          ...figureText(argStr(args, "text"), ctx),
        };
        if (!(await approve(proposal))) {
          return ok("The user declined this insertion.");
        }
        await ctx.applyEdit(proposal);
        if (proposal.preambleLines) return ok(await figureReport(proposal, ctx));
        return ok("Inserted at cursor.");
      }
      case "replace_in_file": {
        const path = argStr(args, "path");
        let oldText = argStr(args, "old_text");
        let newText = argStr(args, "new_text");
        if (!path) return fail("Missing 'path'.");
        if (!oldText) return fail("Missing 'old_text'.");
        if (oldText === newText) return fail("old_text and new_text are identical.");
        let current: string;
        try {
          current = await ctx.readFile(path);
        } catch {
          return fail(`${path} does not exist. Use write_file to create it.`);
        }
        // Models write plain line ends, also for a file with Windows ones.
        if (!current.includes(oldText) && current.includes("\r\n")) {
          oldText = oldText.replace(/\r?\n/g, "\r\n");
          newText = newText.replace(/\r?\n/g, "\r\n");
        }
        const first = current.indexOf(oldText);
        if (first === -1) {
          return fail(
            `old_text was not found in ${path}. Read the file again and copy the passage exactly, including whitespace.`,
          );
        }
        const occurrences = current.split(oldText).length - 1;
        if (occurrences > 1) {
          return fail(
            `old_text appears ${occurrences} times in ${path}. Include more surrounding lines so it matches once.`,
          );
        }
        const content =
          current.slice(0, first) + newText + current.slice(first + oldText.length);
        const proposal: EditProposal = {
          path,
          kind: "replace-file",
          newText: content,
          oldText: current,
        };
        if (!(await approve(proposal))) {
          return ok("The user declined this edit.");
        }
        if ((await ctx.readFile(path).catch(() => null)) !== current)
          return fail(changedMeanwhile(path));
        await ctx.writeFile(path, content);
        const line = current.slice(0, first).split("\n").length;
        return ok(`Replaced the passage in ${path} at line ${line}.`);
      }
      case "write_file": {
        const path = argStr(args, "path");
        let content = argStr(args, "content");
        if (!path) return fail("Missing 'path'.");
        if (containsTikz(content)) {
          // A whole document with a figure must also load what the figure uses.
          content = withPreambleEdit(
            content,
            preambleEditFor(content, tikzRequirements(content)),
          );
        }
        let current: string | null = null;
        try {
          current = await ctx.readFile(path);
        } catch (error) {
          // Only a file that is not there is new: never replace one unseen.
          const wanted = path.replace(/^(?:\.\/)+/, "");
          if ((await ctx.listFiles()).includes(wanted)) throw error;
        }
        const proposal: EditProposal = {
          path,
          kind: "replace-file",
          newText: content,
          oldText: current ?? "",
        };
        if (!(await approve(proposal))) {
          return ok("The user declined this write.");
        }
        if ((await ctx.readFile(path).catch(() => null)) !== current)
          return fail(changedMeanwhile(path));
        await ctx.writeFile(path, content);
        return ok(`Wrote ${path}.`);
      }
      case "compile": {
        const result = await ctx.compile();
        if (result.ok) return ok("Compiled successfully. No errors.");
        const diag = result.diagnostics.slice(0, 20).join("\n");
        return ok(
          `Compilation FAILED.\nDiagnostics:\n${diag || "(none parsed)"}\n\nLog tail:\n${result.log.slice(-1500)}`,
        );
      }
      case "run_checks": {
        const kind = argStr(args, "kind");
        if (!kind) return fail("Missing 'kind'.");
        const report = await ctx.runChecks(kind);
        return ok(report || "No issues found.");
      }
      case "add_check": {
        const rule = argStr(args, "rule");
        if (!rule.trim()) return fail("Missing 'rule'.");
        const added = ctx.addCheck?.(rule) ?? null;
        return added
          ? ok(`Added "${added}" to the Checks panel. The author runs it there.`)
          : fail("The check could not be added.");
      }
      case "insert_citation": {
        const query = argStr(args, "query");
        if (!query) return fail("Missing 'query'.");
        const key = await ctx.insertCitation(query);
        return ok(key);
      }
      case "recommend_citations": {
        const passage = argStr(args, "passage");
        if (!passage.trim()) return fail("Missing 'passage'.");
        const report = await ctx.recommendCitations(passage);
        return ok(report);
      }
      default:
        return fail(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return fail(toolFailureMessage(name, error));
  }
}
