// Ollama backend: talks to a local Ollama daemon over HTTP. Routed through the
// main process (not the renderer) so hosted/browser builds don't hit
// mixed-content blocking. Uses Ollama's native tool-calling.

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  name?: string;
  toolCalls?: { id: string; name: string; args: Record<string, unknown> }[];
  toolCallId?: string;
}

interface ToolSchema {
  name: string;
  description: string;
  params: Record<string, { type: string; description: string; enum?: string[] }>;
  required: string[];
}

type GenerationStep =
  | { type: "text"; content: string; truncated?: boolean }
  | {
      type: "tool_calls";
      content: string;
      truncated?: boolean;
      toolCalls: { id: string; name: string; args: Record<string, unknown> }[];
    }
  | { type: "error"; content: string };

export async function detectOllama(
  baseUrl: string,
): Promise<{ available: boolean; models: string[] }> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/tags`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return { available: false, models: [] };
    const data = (await res.json()) as { models?: { name: string }[] };
    return { available: true, models: (data.models ?? []).map((m) => m.name) };
  } catch {
    return { available: false, models: [] };
  }
}

function toOllamaTools(tools: ToolSchema[]): unknown[] {
  return tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: {
        type: "object",
        properties: Object.fromEntries(
          Object.entries(t.params).map(([k, p]) => [
            k,
            p.enum
              ? { type: p.type, description: p.description, enum: p.enum }
              : { type: p.type, description: p.description },
          ]),
        ),
        required: t.required,
      },
    },
  }));
}

function toOllamaMessages(messages: ChatMessage[]): unknown[] {
  const names = new Map<string, string>();
  return messages.map((m) => {
    if (m.role === "tool") {
      return {
        role: "tool",
        content: m.content,
        tool_name: m.name ?? (m.toolCallId ? names.get(m.toolCallId) : undefined),
      };
    }
    if (m.role === "assistant" && m.toolCalls?.length) {
      for (const call of m.toolCalls) names.set(call.id, call.name);
      return {
        role: "assistant",
        content: m.content,
        tool_calls: m.toolCalls.map((c) => ({
          function: { name: c.name, arguments: c.args },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });
}

interface OllamaChunk {
  message?: {
    content?: string;
    thinking?: string;
    tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  };
  done?: boolean;
  done_reason?: string;
  error?: string;
}

/**
 * Ollama's default context window is a few thousand tokens and it silently
 * drops the start of longer prompts, which loses the system prompt first.
 */
const ollamaContextTokens = 16_384;

/** Models that refused tools, so each later message is not refused first. */
const modelsWithoutTools = new Set<string>();

const noToolsMessage: ChatMessage = {
  role: "system",
  content:
    "This model cannot call tools. Answer in plain text from what you were given. If a change is needed, show the new text and say where it goes; do not claim to have edited or read a file.",
};

/** Reads Ollama's answer: one JSON object a line, as they arrive. */
async function readChunks<Chunk>(
  res: Response,
  absorb: (chunk: Chunk) => void,
): Promise<void> {
  if (!res.body) {
    absorb((await res.json()) as Chunk);
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) absorb(JSON.parse(line) as Chunk);
    }
  }
  if (buffer.trim()) absorb(JSON.parse(buffer) as Chunk);
}

function failure(error: unknown): GenerationStep {
  return {
    type: "error",
    content:
      error instanceof TypeError && error.message === "fetch failed"
        ? "Could not reach Ollama. Start Ollama and try again."
        : `Ollama error: ${error instanceof Error ? error.message : String(error)}`,
  };
}

interface InfillChunk {
  response?: string;
  done_reason?: string;
  error?: string;
}

/** How long Ollama keeps the model after an answer; its own 5 minutes are a short break. */
const keepAlive = "10m";
/** A model that answered this recently is surely still in memory. */
const surelyLoadedMs = 8 * 60_000;
const lastAnswers = new Map<string, number>();
const wakingLimitMs = 120_000;
/** Models being read into memory by a first question. */
const waking = new Map<string, Promise<unknown>>();

/** Text after the cursor that a model is shown; more would only slow it down. */
const infillSuffixChars = 400;

/** Whether a model takes a "suffix", asked once per model. */
const modelsWithInsert = new Map<string, Promise<boolean>>();

function takesSuffix(baseUrl: string, model: string): Promise<boolean> {
  const key = `${baseUrl} ${model}`;
  let known = modelsWithInsert.get(key);
  if (!known) {
    known = fetch(`${baseUrl}/api/show`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(2000),
      body: JSON.stringify({ model }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const { capabilities } = (await res.json()) as { capabilities?: string[] };
        return capabilities?.includes("insert") ?? false;
      })
      .catch(() => {
        modelsWithInsert.delete(key);
        return false;
      });
    modelsWithInsert.set(key, known);
  }
  return known;
}

/**
 * Writes on from the cursor. No chat and no instructions: the model reads the
 * text itself, does not think first, and Ollama keeps what it has read, so the
 * next keystroke costs only the new letters.
 */
export async function generateOllamaInfill(
  baseUrl: string,
  model: string,
  infill: { prefix: string; suffix: string },
  onToken: (t: string) => void,
  signal?: AbortSignal,
  maxTokens = 60,
): Promise<GenerationStep> {
  let text = "";
  const base = baseUrl.replace(/\/$/, "");
  const key = `${base} ${model}`;
  // Reading a model into memory takes seconds, and Ollama gives up on it when
  // the question is withdrawn. Someone who keeps typing would never see an
  // answer, so the question that wakes the model is always asked to the end.
  while (waking.has(key)) await waking.get(key);
  if (signal?.aborted) return { type: "text", content: "" };
  const asleep = Date.now() - (lastAnswers.get(key) ?? 0) > surelyLoadedMs;
  let awake = () => {};
  if (asleep) {
    waking.set(key, new Promise<void>((resolve) => (awake = resolve)));
  }
  const suffix = infill.suffix.slice(0, infillSuffixChars);
  try {
    // Models read a word with the space before it, so a space at the end would
    // throw them off.
    const prefix = infill.prefix.replace(/[ \t]+$/, "");
    let prompt: { prompt: string; suffix?: string; raw?: boolean };
    // Copies of Qwen Coder often lack the template that says so.
    if (/qwen.*coder/i.test(model)) {
      prompt = {
        raw: true,
        prompt: `<|fim_prefix|>${prefix}<|fim_suffix|>${suffix}<|fim_middle|>`,
      };
    } else if (suffix.trim() && (await takesSuffix(base, model))) {
      prompt = { prompt: prefix, suffix };
    } else {
      prompt = { raw: true, prompt: prefix };
    }
    const res = await fetch(`${base}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: asleep ? AbortSignal.timeout(wakingLimitMs) : signal,
      body: JSON.stringify({
        model,
        ...prompt,
        stream: true,
        keep_alive: keepAlive,
        options: {
          // The same as for chat: another size makes Ollama load the model anew.
          num_ctx: ollamaContextTokens,
          num_predict: maxTokens,
          temperature: 0,
          stop: ["\n\n", "<|endoftext|>", "<|im_end|>", "<|fim_", "<|file_sep|>"],
        },
      }),
    });
    if (!res.ok) {
      return { type: "error", content: `Ollama ${res.status}: ${await res.text()}` };
    }
    let truncated = false;
    await readChunks(res, (chunk: InfillChunk) => {
      if (chunk.error) throw new Error(chunk.error);
      truncated ||= chunk.done_reason === "length";
      lastAnswers.set(key, Date.now());
      if (!chunk.response) return;
      text += chunk.response;
      if (!signal?.aborted) onToken(chunk.response);
    });
    // Out of room, the last word may be half a word.
    return {
      type: "text",
      content: truncated ? text.replace(/\s*\S+$/, "") : text,
      truncated,
    };
  } catch (error) {
    if (signal?.aborted) return { type: "text", content: text };
    return failure(error);
  } finally {
    if (asleep) waking.delete(key);
    awake();
  }
}

export async function generateOllamaStep(
  baseUrl: string,
  model: string,
  messages: ChatMessage[],
  tools: ToolSchema[],
  onToken: (t: string) => void,
  signal?: AbortSignal,
  options: {
    maxTokens?: number;
    quick?: boolean;
    onActivity?: (activity: "thinking") => void;
  } = {},
): Promise<GenerationStep> {
  let text = "";
  try {
    const url = `${baseUrl.replace(/\/$/, "")}/api/chat`;
    const request = (withTools: boolean) =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal,
        body: JSON.stringify({
          model,
          stream: true,
          ...(options.quick ? { think: false } : {}),
          messages: toOllamaMessages(
            withTools || !tools.length
              ? messages
              : [...messages.slice(0, -1), noToolsMessage, ...messages.slice(-1)],
          ),
          tools: withTools ? toOllamaTools(tools) : undefined,
          options: {
            num_ctx: ollamaContextTokens,
            num_predict: options.maxTokens ?? 4096,
            // The same answer each time, for work with one right answer.
            ...(options.quick ? { temperature: 0 } : {}),
          },
        }),
      });
    const modelKey = `${url} ${model}`;
    const withTools = tools.length > 0 && !modelsWithoutTools.has(modelKey);
    let res = await request(withTools);
    if (!res.ok) {
      let detail = await res.text();
      // Many small models can only chat. Answering beats failing.
      if (withTools && /does not support tools/i.test(detail)) {
        modelsWithoutTools.add(modelKey);
        res = await request(false);
        if (!res.ok) detail = await res.text();
      }
      if (!res.ok) {
        return { type: "error", content: `Ollama ${res.status}: ${detail}` };
      }
    }
    const calls: { function: { name: string; arguments: Record<string, unknown> } }[] =
      [];
    let doneReason = "";
    let announcedThinking = false;
    const absorb = (chunk: OllamaChunk) => {
      if (chunk.error) throw new Error(chunk.error);
      if (chunk.message?.thinking && !announcedThinking) {
        announcedThinking = true;
        options.onActivity?.("thinking");
      }
      if (chunk.message?.content) {
        text += chunk.message.content;
        onToken(chunk.message.content);
      }
      calls.push(...(chunk.message?.tool_calls ?? []));
      if (chunk.done) doneReason = chunk.done_reason ?? "";
    };
    await readChunks(res, absorb);
    const truncated = doneReason === "length";
    if (calls.length) {
      return {
        type: "tool_calls",
        content: text,
        truncated,
        toolCalls: calls.map((c, i) => ({
          id: `call_${Date.now()}_${i}`,
          name: c.function.name,
          args: c.function.arguments ?? {},
        })),
      };
    }
    return { type: "text", content: text, truncated };
  } catch (error) {
    if (signal?.aborted) return { type: "text", content: text };
    return failure(error);
  }
}
