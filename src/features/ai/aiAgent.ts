// Renderer-side agent loop. Provider-agnostic: it drives a single-step
// `generate` function (which talks to main over IPC) and executes any tool
// calls locally, looping until the model produces a plain-text answer or we hit
// the step budget.

import type { ChatMessage, GenerationStep, ToolCall, ToolSchema } from "./aiTypes";
import type { StepProgress } from "./agentSteps";
import {
  agentToolSchemas,
  executeTool,
  isMutatingAgentTool,
  unavailableToolMessage,
  type AgentContext,
  type AgentToolCapabilities,
} from "./aiTools";

export type AgentEvent =
  | { type: "assistant-token"; text: string }
  | { type: "thinking"; text: string }
  | { type: "assistant-message"; text: string }
  | { type: "tool-start"; call: ToolCall }
  | { type: "tool-progress"; callId: string; progress: StepProgress }
  | {
      type: "tool-result";
      callId: string;
      name: string;
      content: string;
      ok: boolean;
    }
  | { type: "step"; index: number }
  | { type: "done"; reason: "completed" | "max-steps" | "aborted" }
  | { type: "error"; message: string };

export type GenerateStepFn = (
  messages: ChatMessage[],
  tools: ToolSchema[],
  onToken: (text: string) => void,
  /** Hears that the model thinks, and what, where it says so. */
  onThinking?: (text: string) => void,
) => Promise<GenerationStep>;

export interface RunAgentArgs {
  messages: ChatMessage[];
  ctx: AgentContext;
  tools?: ToolSchema[];
  toolCapabilities?: AgentToolCapabilities;
  generate: GenerateStepFn;
  autoApprove: boolean;
  maxSteps: number;
  /** Remind the model once when it describes a requested change without making it. */
  nudgeUnappliedChanges?: boolean;
  /**
   * What the person typed, when the message carries instructions of ours as
   * well: "never add a paper" in those is not a wish to add one.
   */
  asked?: string;
  /**
   * Look online for it when a small model answers without having searched. It
   * searches "once" and then answers, or goes on by itself ("more").
   */
  mustSearch?: "once" | "more";
  /** The encyclopedia is not to be searched. */
  noBackground?: boolean;
  signal?: AbortSignal;
  onEvent: (event: AgentEvent) => void;
}

/**
 * Try to recover a tool call from a plain-text JSON protocol response.
 * Tolerates the shapes small models actually emit: markdown code fences,
 * OpenAI-style {"name": …, "arguments": …}, and prose around the object.
 */
export function parseJsonToolCall(text: string): ToolCall | null {
  // Strip ```json … ``` fences before hunting for the object.
  const unfenced = text.replace(/```(?:json)?\s*([\s\S]*?)```/g, "$1").trim();
  const simpleCall = unfenced.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(\s*\))?$/);
  if (simpleCall && agentToolSchemas.some((tool) => tool.name === simpleCall[1])) {
    return {
      id: `call_${Math.random().toString(36).slice(2, 10)}`,
      name: simpleCall[1],
      args: {},
    };
  }
  // A small model may repeat its tool list before the call it means to make:
  // the last block that names a real tool is the call.
  const blocks = [
    ...text.matchAll(
      /```(?:json)?\s*(\{[\s\S]*?\})\s*```|<tool_call>\s*(\{[\s\S]*?\})\s*<\/tool_call>/g,
    ),
  ];
  if (blocks.length) {
    const call = jsonToolCall(blocks.at(-1)![1] ?? blocks.at(-1)![2]);
    if (call && agentToolSchemas.some((tool) => tool.name === call.name)) return call;
  }
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  return jsonToolCall(unfenced.slice(start, end + 1));
}

function jsonToolCall(json: string): ToolCall | null {
  try {
    const obj = JSON.parse(json) as {
      tool?: unknown;
      args?: unknown;
      name?: unknown;
      arguments?: unknown;
    };
    const name =
      typeof obj.tool === "string"
        ? obj.tool
        : typeof obj.name === "string"
          ? obj.name
          : null;
    if (!name) return null;
    const rawArgs = obj.tool != null ? obj.args : (obj.arguments ?? obj.args);
    return {
      id: `call_${Math.random().toString(36).slice(2, 10)}`,
      name,
      args:
        rawArgs && typeof rawArgs === "object"
          ? (rawArgs as Record<string, unknown>)
          : {},
    };
  } catch {
    return null;
  }
}

export function looksLikeProjectAccessRefusal(text: string): boolean {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return false;

  const deniesAccess =
    /\b(?:do not|don't|dont|cannot|can't|cant|won't|wont)\s+(?:currently\s+)?(?:have\s+)?access\b/i.test(
      normalized,
    ) ||
    /\b(?:cannot|can't|cant)\s+(?:access|read|view|open|inspect)\b/i.test(normalized);

  // Small models often don't refuse outright — they deflect by asking the user
  // to paste content that is already in the project ("Please provide the text
  // of the first paragraph…").
  const asksUserToSupply =
    /\b(?:please|could you|can you|i(?:'| a)m going to need you to|i need you to|i(?:'l| wi)l?l need(?: you)?(?: to)?)\s+(?:share|upload|provide|paste|send)\b/i.test(
      normalized,
    ) ||
    /\b(?:share|upload|provide|paste|send)\s+(?:me\s+)?(?:the|your|that|this)\b/i.test(
      normalized,
    );

  if (!deniesAccess && !asksUserToSupply) return false;

  const projectContext =
    /\b(?:current|conversation|discussion|topic|file|files|document|documents|text|contents?|paragraphs?|sections?|abstract|chapters?|project|workspace|latex|tex|bib|bibliography|publication|publications|paper|papers|citation|citations|reference|references)\b/i.test(
      normalized,
    );

  return projectContext || (deniesAccess && asksUserToSupply);
}

export const noAnswer =
  "The assistant gave no answer. Ask again, or choose another model in AI settings.";

/**
 * True when the user asked for a change to their files, as opposed to an
 * explanation: "fix the build", "rewrite the abstract", "add a table".
 */
export function asksForChange(text: string): boolean {
  return /\b(fix|repair|correct|resolve|change|update|rewrite|rephrase|replace|apply|add|insert|remove|delete|rename|convert|translate|shorten|expand|create|move|sort|organi[sz]e|group|tag|save|import|trash)\b/i.test(
    text.replace(/<(editor_context|reference_library)>[\s\S]*?<\/\1>/g, ""),
  );
}

const smallWords = new Set(
  "a about an and any are as at be been by can could did do does explain find for from give had has have how i in into is it its me mean meaning my of on or please search should show tell that the their them there these they this those to use used was were what when where which who why will with would you your".split(
    " ",
  ),
);

/** "Hello", "thank you!": nothing to look up, and no work for a tool. */
export const isSmallTalk = (text: string): boolean =>
  /^(hi|hello|hey|thanks?|thank you|thx|ok(ay)?|great|perfect|cool|bye|merci|bonjour|salut|good (morning|afternoon|evening|night))\b[^?]{0,24}$/i.test(
    text.trim(),
  );

/**
 * The searches a plain question asks for: its topic words among papers, and in
 * the encyclopedia. None when it is no question of its own, or too long to be
 * sent to other services as it is.
 */
export function searchesFor(question: string): ToolCall[] {
  const text = question.trim();
  if (
    text.length > 160 ||
    text.includes("\n") ||
    !(
      /[?\uFF1F]\s*$/.test(text) ||
      /^(what|who|why|how|when|where|which|is|are|does|do|can|explain|define|find|search|compare)\b/i.test(
        text,
      )
    )
  )
    return [];
  const topic = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'\u2019+#.-]*/gu) ?? [])
    .map((word) => word.replace(/[.'\u2019-]+$/, ""))
    .filter((word) => !smallWords.has(word.toLowerCase()));
  if (!topic.length || topic.length > 10) return [];
  const query = topic.join(" ");
  return [{ limit: 6 }, { kind: "background", limit: 3 }].map((args) => ({
    id: `call_${Math.random().toString(36).slice(2, 10)}`,
    name: "search_research",
    args: { query, ...args },
  }));
}

export async function runAgent(args: RunAgentArgs): Promise<ChatMessage[]> {
  const { ctx, generate, autoApprove, maxSteps, signal, onEvent } = args;
  const messages = [...args.messages];
  const tools = args.tools ?? agentToolSchemas;
  const availableToolNames = new Set(tools.map((tool) => tool.name));
  let askedForAnswer = false;
  let retriedProjectAccessRefusal = false;
  let nudgedUnappliedChange = false;
  let changedFiles = false;
  let searched = false;
  let searchedForIt = false;
  let askedAgain = false;
  // What it answered before it was reminded to change something.
  let answeredBefore = "";
  const lastUserText =
    args.asked ??
    [...messages].reverse().find((message) => message.role === "user")?.content ??
    "";
  // Later questions may be about the answer that is already there.
  const firstQuestion = !messages.some((message) => message.role === "assistant");
  const canEditFiles = availableToolNames.has("replace_in_file");
  const canEdit = tools.some((tool) => isMutatingAgentTool(tool.name));
  // Calls that failed this turn, keyed by name and arguments. Repeating one
  // fails the same way, so the model is told to change approach instead.
  const failedCalls = new Map<string, string>();
  const callKey = (call: ToolCall) => `${call.name}:${JSON.stringify(call.args)}`;

  for (let step = 0; step < maxSteps; step += 1) {
    if (signal?.aborted) {
      onEvent({ type: "done", reason: "aborted" });
      return messages;
    }
    onEvent({ type: "step", index: step });

    let result: GenerationStep;
    try {
      result = await generate(
        messages,
        tools,
        (token) => onEvent({ type: "assistant-token", text: token }),
        (text) => onEvent({ type: "thinking", text }),
      );
    } catch (error) {
      onEvent({
        type: "error",
        message: error instanceof Error ? error.message : String(error),
      });
      return messages;
    }

    if (signal?.aborted) {
      onEvent({ type: "done", reason: "aborted" });
      return messages;
    }

    if (result.type === "error") {
      onEvent({ type: "error", message: result.content });
      return messages;
    }

    // Some local models signal tools via JSON text instead of the tool channel.
    let toolCalls: ToolCall[] | null = null;
    if (result.type === "tool_calls") {
      toolCalls = result.toolCalls;
    } else if (result.type === "text") {
      const recovered = parseJsonToolCall(result.content);
      if (recovered) toolCalls = [recovered];
    }

    // A small model may answer from memory, or not at all, where it was asked to
    // look. Then the search is made for it, and it answers from the results.
    if (
      !toolCalls?.length &&
      args.mustSearch &&
      !searched &&
      firstQuestion &&
      step + 1 < maxSteps &&
      availableToolNames.has("search_research")
    ) {
      const searches = searchesFor(lastUserText).filter(
        ({ args: { kind } }) => !args.noBackground || kind !== "background",
      );
      if (searches.length) {
        toolCalls = searches;
        searchedForIt = true;
        result = { type: "tool_calls", content: "", toolCalls: searches };
      }
    }

    if (!toolCalls || toolCalls.length === 0) {
      const finalText =
        result.content.trim() +
        (result.truncated
          ? "\n\n_(The reply reached the output limit and was cut off. Ask me to continue.)_"
          : "");
      if (
        !retriedProjectAccessRefusal &&
        !args.mustSearch &&
        step + 1 < maxSteps &&
        looksLikeProjectAccessRefusal(finalText)
      ) {
        retriedProjectAccessRefusal = true;
        messages.push({ role: "assistant", content: finalText });
        messages.push({
          role: "user",
          content:
            "Correction: you are embedded in LatexDo and already have the project context. Never ask me to paste, share, or provide text. If the active document's content is included in your system prompt, answer directly from it now. Otherwise call read_file or get_active_document, then answer from what you read.",
        });
        continue;
      }
      // Some local models stop after reading a file, or think and say nothing.
      if (!finalText && !askedForAnswer && step + 1 < maxSteps) {
        askedForAnswer = true;
        messages.push({
          role: "user",
          content: "You have not answered yet. Answer now, in a few words.",
        });
        continue;
      }
      // Small models often describe a fix instead of making it. One reminder
      // per turn, only when the user asked for a change and nothing changed.
      if (
        !nudgedUnappliedChange &&
        args.nudgeUnappliedChanges &&
        canEdit &&
        !changedFiles &&
        step + 1 < maxSteps &&
        asksForChange(lastUserText)
      ) {
        nudgedUnappliedChange = true;
        answeredBefore = finalText;
        messages.push({ role: "assistant", content: finalText });
        messages.push({
          role: "user",
          content: canEditFiles
            ? "You have not changed any file yet. Make the change now with a tool (replace_in_file for part of a file), then compile if it affects the build. If no change is needed, say so in one sentence."
            : "You have not changed anything yet. Make the change now with one of your tools. If no change is needed, say so in one sentence.",
        });
        continue;
      }
      // Nothing was to be changed after all: the answer is what it said first,
      // not "no change is needed".
      if (answeredBefore && !changedFiles) {
        messages.splice(-2, 2, { role: "assistant", content: answeredBefore });
        onEvent({ type: "assistant-message", text: answeredBefore });
        onEvent({ type: "done", reason: "completed" });
        return messages;
      }
      onEvent({ type: "assistant-message", text: finalText || noAnswer });
      messages.push({
        role: "assistant",
        content: finalText,
        providerContent: result.type === "text" ? result.providerContent : undefined,
      });
      onEvent({ type: "done", reason: "completed" });
      return messages;
    }

    if (toolCalls.some(({ name }) => name === "search_research")) searched = true;
    // It does something now, so what it says next is the answer.
    answeredBefore = "";

    // Record the assistant turn that requested tools, exactly as the provider
    // produced it, so the next step continues the same reasoning.
    messages.push({
      role: "assistant",
      content: result.content,
      toolCalls,
      providerContent:
        result.type === "tool_calls" ? result.providerContent : undefined,
    });

    const truncated = result.type === "tool_calls" && result.truncated;
    const runCall = async (call: ToolCall) => {
      if (truncated) {
        return {
          ok: false,
          content:
            "Not run: the output limit cut this call off, so its arguments are incomplete. Retry with a smaller change, for example edit_selection on one passage or several smaller writes.",
        };
      }
      const previousFailure = failedCalls.get(callKey(call));
      if (previousFailure) {
        return {
          ok: false,
          content: `You already made this exact ${call.name} call and it failed: ${previousFailure.slice(0, 300)}\nRepeating it fails again. Change approach: read the file again and copy the text exactly, try a different tool, or explain the problem to the user.`,
        };
      }
      if (!availableToolNames.has(call.name)) {
        return {
          ok: false,
          content: args.toolCapabilities
            ? unavailableToolMessage(call.name, args.toolCapabilities)
            : "That tool is not available right now. Continue without it, or tell the user which AI setting enables it.",
        };
      }
      onEvent({ type: "tool-start", call });
      return executeTool(call.name, call.args, ctx, {
        autoApprove,
        onProgress: (progress) =>
          onEvent({ type: "tool-progress", callId: call.id, progress }),
      });
    };

    // Reads run together; anything that edits or needs approval runs in order.
    const parallel =
      toolCalls.length > 1 &&
      toolCalls.every(
        (call) => !isMutatingAgentTool(call.name) && call.name !== "compile",
      );
    const results: Array<{ ok: boolean; content: string }> = [];
    if (parallel) {
      results.push(...(await Promise.all(toolCalls.map(runCall))));
    } else {
      for (const call of toolCalls) {
        if (signal?.aborted) break;
        results.push(await runCall(call));
      }
    }
    // One place that did not answer is no reason to give up on the others.
    const leaveOutFailed = searchedForIt && results.some(({ ok }) => ok);
    if (leaveOutFailed) {
      const asked = messages.at(-1)!;
      asked.toolCalls = toolCalls.filter((_, index) => results[index]?.ok);
    }
    toolCalls.forEach((call, index) => {
      // Every call gets a result, even after a stop, so the transcript stays
      // valid for the next request.
      const toolResult = results[index] ?? {
        ok: false,
        content: "Stopped by the user.",
      };
      if (!toolResult.ok) {
        // The first reason is the useful one, not the reminder about it.
        if (!failedCalls.has(callKey(call)))
          failedCalls.set(callKey(call), toolResult.content);
      } else if (isMutatingAgentTool(call.name)) {
        // The project changed, so earlier failures may now succeed.
        failedCalls.clear();
        if (!/declined/i.test(toolResult.content)) changedFiles = true;
      }
      onEvent({
        type: "tool-result",
        callId: call.id,
        name: call.name,
        content: toolResult.content,
        ok: toolResult.ok,
      });
      if (leaveOutFailed && !toolResult.ok) return;
      messages.push({
        role: "tool",
        content: toolResult.content,
        toolCallId: call.id,
        name: call.name,
      });
    });
    if (signal?.aborted) {
      onEvent({ type: "done", reason: "aborted" });
      return messages;
    }
    // A small model answers what it read last, so the question comes again.
    const found = toolCalls.some(
      ({ name }, index) => name === "search_research" && results[index]?.ok,
    );
    searchedForIt = false;
    if (args.mustSearch === "once" && found && !askedAgain) {
      askedAgain = true;
      messages.push({
        role: "user",
        content: `Answer my question now: ${lastUserText}\n\nUse only what the results above say about it. Begin with the answer in one or two sentences, then give the evidence in three to six sentences. After each claim put its source as a numbered link, like [1](https://doi.org/10.1000/xyz), with the link exactly as in the results. If the results do not answer it, say so.`,
      });
    }
  }

  onEvent({ type: "done", reason: "max-steps" });
  return messages;
}
