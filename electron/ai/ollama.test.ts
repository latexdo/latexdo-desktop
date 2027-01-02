// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detectOllama, generateOllamaInfill, generateOllamaStep } from "./ollama.js";
const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});
function stream(parts: string[]) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
        controller.close();
      },
    }),
  );
}
describe("Ollama transport", () => {
  it("detects available models and tolerates missing models", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ models: [{ name: "qwen" }] }))
      .mockResolvedValueOnce(Response.json({}));
    expect(await detectOllama("http://localhost:11434/")).toEqual({
      available: true,
      models: ["qwen"],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:11434/api/tags",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(await detectOllama("local")).toEqual({ available: true, models: [] });
  });
  it("treats HTTP failures and unreachable daemons as unavailable", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("offline", { status: 503 }))
      .mockRejectedValueOnce(new Error("offline"));
    for (let i = 0; i < 2; i++)
      expect(await detectOllama("local")).toEqual({ available: false, models: [] });
  });
  it("reassembles split NDJSON and announces thinking only once", async () => {
    fetchMock.mockResolvedValue(
      stream([
        '{"message":{"thinking":"hmm"}}\n\n{"message":{"thinking":"again","content":"Hel',
        'lo"}}\n{"message":{"content":" world"},"done":true,"done_reason":"length"}',
      ]),
    );
    const token = vi.fn(),
      activity = vi.fn();
    expect(
      await generateOllamaStep(
        "http://localhost/",
        "qwen",
        [{ role: "user", content: "Hi" }],
        [],
        token,
        undefined,
        { maxTokens: 32, onActivity: activity },
      ),
    ).toEqual({ type: "text", content: "Hello world", truncated: true });
    expect(token.mock.calls).toEqual([["Hello"], [" world"]]);
    expect(activity.mock.calls).toEqual([
      ["thinking", "hmm"],
      ["thinking", "again"],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      model: "qwen",
      stream: true,
      options: { num_ctx: 16384, num_predict: 32 },
    });
  });
  it("serializes tool schemas and correlates tool results with function names", async () => {
    fetchMock.mockResolvedValue(
      stream([
        JSON.stringify({
          message: {
            tool_calls: [
              { function: { name: "read", arguments: { path: "a" } } },
              { function: { name: "compile" } },
            ],
          },
          done: true,
        }),
      ]),
    );
    const result = await generateOllamaStep(
      "local",
      "qwen",
      [
        {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "1", name: "read", args: { path: "a" } }],
        },
        { role: "tool", content: "text", toolCallId: "1" },
        { role: "tool", content: "ok", name: "compile" },
        { role: "tool", content: "unknown" },
      ],
      [
        {
          name: "read",
          description: "Read",
          params: {
            path: { type: "string", description: "Path" },
            mode: { type: "string", description: "Mode", enum: ["text"] },
          },
          required: ["path"],
        },
      ],
      vi.fn(),
    );
    expect(result).toMatchObject({
      type: "tool_calls",
      toolCalls: [
        { name: "read", args: { path: "a" } },
        { name: "compile", args: {} },
      ],
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.messages[1].tool_name).toBe("read");
    expect(body.messages[2].tool_name).toBe("compile");
    expect(body.tools[0].function.parameters.properties.mode.enum).toEqual(["text"]);
    expect(body.options.num_predict).toBe(4096);
  });
  it("accepts a non-streaming response body", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      body: null,
      json: async () => ({ message: { content: "answer" }, done: true }),
    });
    expect(await generateOllamaStep("local", "qwen", [], [], vi.fn())).toEqual({
      type: "text",
      content: "answer",
      truncated: false,
    });
  });
  it.each(["malformed", '{"error":"model missing"}\n'])(
    "reports invalid streams: %s",
    async (input) => {
      fetchMock.mockResolvedValue(stream([input]));
      expect(await generateOllamaStep("local", "qwen", [], [], vi.fn())).toMatchObject({
        type: "error",
        content: expect.stringContaining("Ollama error:"),
      });
    },
  );
  it("still answers with a model that has no tool support", async () => {
    const tool = { name: "read", description: "Read", params: {}, required: [] };
    const refused = () =>
      Response.json(
        { error: "registry.ollama.ai/tiny does not support tools" },
        { status: 400 },
      );
    const answer = () => stream(['{"message":{"content":"Hi"},"done":true}\n']);
    fetchMock.mockResolvedValueOnce(refused()).mockResolvedValueOnce(answer());
    const ask = () =>
      generateOllamaStep(
        "http://tiny",
        "tiny",
        [
          { role: "system", content: "S" },
          { role: "user", content: "Hello" },
        ],
        [tool],
        vi.fn(),
      );
    expect(await ask()).toMatchObject({ type: "text", content: "Hi" });
    const second = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(second).not.toHaveProperty("tools");
    expect(second.messages.map((m: { role: string }) => m.role)).toEqual([
      "system",
      "system",
      "user",
    ]);
    // Remembered: the next message is not refused first.
    fetchMock.mockResolvedValueOnce(answer());
    expect(await ask()).toMatchObject({ type: "text", content: "Hi" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // The second try can fail too.
    fetchMock
      .mockResolvedValueOnce(refused())
      .mockResolvedValueOnce(new Response("busy", { status: 503 }));
    expect(
      await generateOllamaStep("http://tiny", "other", [], [tool], vi.fn()),
    ).toEqual({ type: "error", content: "Ollama 503: busy" });
  });

  it("says when Ollama is not running", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await generateOllamaStep("http://off", "m", [], [], vi.fn())).toEqual({
      type: "error",
      content: "Could not reach Ollama. Start Ollama and try again.",
    });
  });

  it("reports HTTP and non-Error transport failures", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad model", { status: 404 }));
    expect(await generateOllamaStep("local", "qwen", [], [], vi.fn())).toEqual({
      type: "error",
      content: "Ollama 404: bad model",
    });
    fetchMock.mockRejectedValue("offline");
    expect(await generateOllamaStep("local", "qwen", [], [], vi.fn())).toEqual({
      type: "error",
      content: "Ollama error: offline",
    });
  });
  it("returns accumulated text on cancellation", async () => {
    const controller = new AbortController();
    fetchMock.mockResolvedValue(
      stream(['{"message":{"content":"partial"}}\n', '{"error":"cancelled"}']),
    );
    const onToken = () => controller.abort();
    expect(
      await generateOllamaStep("local", "qwen", [], [], onToken, controller.signal),
    ).toEqual({ type: "text", content: "partial" });
  });
});

describe("writing on from the cursor", () => {
  const infill = { prefix: "We show that ", suffix: "\n\nNext." };
  const sent = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body);
  const answer = () =>
    stream(['{"response":" it"}\n{"resp', 'onse":" works"}\n{"done":true}']);

  it("gives Qwen Coder both sides of the cursor and streams the answer", async () => {
    fetchMock.mockResolvedValue(answer());
    const onToken = vi.fn();
    expect(
      await generateOllamaInfill("http://o/", "x/Qwen2.5-Coder:3b", infill, onToken),
    ).toEqual({ type: "text", content: " it works", truncated: false });
    expect(onToken.mock.calls).toEqual([[" it"], [" works"]]);
    expect(fetchMock.mock.calls[0][0]).toBe("http://o/api/generate");
    expect(sent(0)).toMatchObject({
      raw: true,
      prompt: "<|fim_prefix|>We show that<|fim_suffix|>\n\nNext.<|fim_middle|>",
      options: { num_predict: 60, temperature: 0 },
    });
  });

  it("asks once whether another model takes the text after the cursor", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ capabilities: ["insert"] }))
      .mockResolvedValueOnce(answer())
      .mockResolvedValueOnce(answer());
    await generateOllamaInfill("http://o", "codestral", infill, vi.fn());
    await generateOllamaInfill("http://o", "codestral", infill, vi.fn());
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sent(2)).toMatchObject({ prompt: "We show that", suffix: "\n\nNext." });
    expect(sent(2).raw).toBeUndefined();
  });

  it("lets every other model write on without a chat", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(answer())
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(answer());
    for (const call of [1, 3]) {
      await generateOllamaInfill("http://o", "llama", infill, vi.fn());
      expect(sent(call)).toMatchObject({ raw: true, prompt: "We show that" });
    }
  });

  it("drops the word that was cut off by the length limit", async () => {
    fetchMock.mockResolvedValue(
      stream(['{"response":" it works we"}\n{"done":true,"done_reason":"length"}']),
    );
    expect(
      await generateOllamaInfill("http://o", "qwen-coder", infill, vi.fn()),
    ).toMatchObject({ content: " it works", truncated: true });
  });

  it("reports failures and keeps quiet when stopped", async () => {
    const ask = (signal?: AbortSignal) =>
      generateOllamaInfill("http://o", "qwen-coder", infill, vi.fn(), signal);
    fetchMock.mockResolvedValueOnce(new Response("gone", { status: 404 }));
    expect(await ask()).toEqual({ type: "error", content: "Ollama 404: gone" });
    fetchMock.mockResolvedValueOnce(stream(['{"error":"broken"}']));
    expect(await ask()).toEqual({ type: "error", content: "Ollama error: broken" });
    fetchMock.mockRejectedValueOnce(new Error("aborted"));
    expect(await ask(AbortSignal.abort())).toEqual({ type: "text", content: "" });
  });

  it("lets the question that wakes a model finish, and others wait for it", async () => {
    let wake!: (response: Response) => void;
    fetchMock
      .mockReturnValueOnce(new Promise<Response>((resolve) => (wake = resolve)))
      .mockResolvedValueOnce(answer());
    const first = new AbortController();
    const onToken = vi.fn();
    const ask = (signal: AbortSignal) =>
      generateOllamaInfill("http://o", "sleepy-qwen-coder", infill, onToken, signal);
    const one = ask(first.signal);
    const two = ask(new AbortController().signal);
    const withdrawn = ask(AbortSignal.abort());
    first.abort();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
    wake(answer());
    await one;
    expect(onToken).not.toHaveBeenCalled();
    expect(await two).toMatchObject({ content: " it works" });
    expect(await withdrawn).toMatchObject({ content: "" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sent(1).keep_alive).toBe("10m");
  });
});
