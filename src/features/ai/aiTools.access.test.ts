import { describe, expect, it, vi } from "vitest";
import {
  agentToolSchemas,
  availableAgentToolSchemas,
  executeTool,
  unavailableToolMessage,
  type AgentToolCapabilities,
} from "./aiTools";
import { context } from "./aiTools.test";

type Access = AgentToolCapabilities["access"];
const allowed = {
  currentEditor: true,
  projectFiles: true,
  bibliography: true,
  researcherProfile: true,
  onlineResearch: true,
} as Access;
const caps = (
  change: Partial<Omit<AgentToolCapabilities, "access">> = {},
  access: Partial<Access> = {},
): AgentToolCapabilities => ({
  hasKnowledgeGraph: true,
  hasLibrary: true,
  hasNeeds: true,
  hasOnlineResearch: true,
  hasProject: true,
  hasActiveDocument: true,
  hasSelection: true,
  ...change,
  access: { ...allowed, ...access },
});
const names = (value: AgentToolCapabilities) =>
  availableAgentToolSchemas(value).map((tool) => tool.name);

describe("which tools the assistant is given", () => {
  it("offers every tool when everything is open and allowed", () => {
    expect(names(caps())).toEqual(agentToolSchemas.map((tool) => tool.name));
  });

  it.each([
    [
      "projectFiles",
      ["list_files", "read_file", "replace_in_file", "write_file", "compile"],
    ],
    [
      "currentEditor",
      ["get_selection", "get_active_document", "edit_selection", "insert_at_cursor"],
    ],
    ["bibliography", ["insert_citation", "recommend_citations"]],
  ] as const)("takes the tools away when %s is off", (setting, tools) => {
    const given = names(caps({}, { [setting]: false }));
    for (const tool of tools) expect(given).not.toContain(tool);
  });

  it("offers nothing that needs a project while none is open", () => {
    const given = names(caps({ hasProject: false }));
    expect(given).not.toContain("write_file");
    expect(given).not.toContain("add_library_items_to_paper");
    expect(
      names(
        caps({
          hasProject: false,
          hasLibrary: false,
          hasNeeds: false,
          hasOnlineResearch: false,
        }),
      ),
    ).toEqual([]);
  });

  it("offers to edit a selection only when there is one", () => {
    expect(names(caps({ hasSelection: false }))).not.toContain("edit_selection");
    expect(names(caps({ hasSelection: false }))).toContain("insert_at_cursor");
  });
});

describe("why a tool is not available", () => {
  it.each([
    ["write_file", caps({ hasProject: false }), "No LatexDo project is open"],
    ["compile", caps({}, { projectFiles: false }), "Enable Project files access"],
    [
      "update_figure",
      caps({}, { currentEditor: false }),
      "Enable Current editor access",
    ],
    ["insert_citation", caps({}, { bibliography: false }), "Enable Bibliography"],
    ["insert_at_cursor", caps({ hasActiveDocument: false }), "No document is open"],
    ["edit_selection", caps({ hasSelection: false }), "No text is selected"],
    [
      "get_knowledge_graph",
      caps({ hasKnowledgeGraph: false }),
      "Choose Knowledge Graph",
    ],
    [
      "filter_knowledge_graph",
      caps({}, { bibliography: false }),
      "need Current editor",
    ],
    ["send_email", caps(), "The send_email tool is not available"],
  ])("explains %s", (tool, value, reason) => {
    expect(unavailableToolMessage(tool, value)).toContain(reason);
  });
});

describe("knowledge graph tools", () => {
  const run = (name: string, args: Record<string, unknown>, extra = {}) =>
    executeTool(name, args, { ...context(), ...extra }, { autoApprove: false });

  it("asks for the graph tab when it is not the target", async () => {
    for (const name of ["get_knowledge_graph", "filter_knowledge_graph"])
      expect(await run(name, { mode: "all" })).toMatchObject({
        ok: false,
        content: expect.stringContaining("Knowledge Graph tab"),
      });
  });

  it.each([
    [12.9, 12],
    [-4, 0],
    ["7", 0],
    [Number.NaN, 0],
  ])("reads the graph from offset %s as %s", async (offset, used) => {
    const getKnowledgeGraph = vi.fn(async () => "entries");
    expect(
      await run("get_knowledge_graph", { offset }, { getKnowledgeGraph }),
    ).toMatchObject({ ok: true, content: "entries" });
    expect(getKnowledgeGraph).toHaveBeenCalledWith(used);
  });

  it.each([
    [{ mode: "delete" }, "valid graph filter mode"],
    [{ mode: "query", query: "  " }, "Missing 'query'"],
    [{ mode: "keys" }, "Missing 'keys'"],
  ])("refuses the filter %j and leaves the graph alone", async (args, reason) => {
    const filterKnowledgeGraph = vi.fn(async () => "done");
    expect(
      await run("filter_knowledge_graph", args, { filterKnowledgeGraph }),
    ).toMatchObject({ ok: false, content: expect.stringContaining(reason) });
    expect(filterKnowledgeGraph).not.toHaveBeenCalled();
  });
});

describe("edits that must not happen", () => {
  const figure = "\\begin{tikzpicture}\\draw (0,0)--(1,1);\\end{tikzpicture}";
  it("changes no figure without a document, a figure or a yes", async () => {
    const closed = context();
    closed.activeFilePath.mockReturnValue(null);
    expect(
      (
        await executeTool("update_figure", { tikz: figure }, closed, {
          autoApprove: true,
        })
      ).content,
    ).toContain("No document is open");

    const open = context();
    expect(
      await executeTool("update_figure", { tikz: "a circle" }, open, {
        autoApprove: true,
      }),
    ).toMatchObject({ ok: false });

    const declined = context();
    declined.selection.mockReturnValue({ text: figure, hasSelection: true });
    declined.requestApproval.mockResolvedValue(false);
    expect(
      (
        await executeTool("update_figure", { tikz: figure }, declined, {
          autoApprove: false,
        })
      ).content,
    ).toBe("The user declined this figure update.");
    for (const ctx of [closed, open, declined])
      expect(ctx.applyEdit).not.toHaveBeenCalled();
  });

  it("does not create a file when asked to change one that is missing", async () => {
    const ctx = context();
    ctx.readFile.mockRejectedValue(new Error("ENOENT"));
    expect(
      await executeTool(
        "replace_in_file",
        { path: "gone.tex", old_text: "a", new_text: "b" },
        ctx,
        { autoApprove: true },
      ),
    ).toMatchObject({
      ok: false,
      content: "gone.tex does not exist. Use write_file to create it.",
    });
    expect(ctx.writeFile).not.toHaveBeenCalled();
  });
});
