// Asks the model for grey text without making anyone wait for it. A request
// starts soon after a keystroke and stays alive while the author types on, as
// long as its answer can still fit; the answer is shown from its first words.

import type { NextEditModelClient } from "../nextEdit/nextEditModelClient";
import {
  buildInlineCompletionMessages,
  cleanInlineCompletion,
  inlineCompletionSuffixChars,
  withoutInventedKeys,
  type InlineCompletionContext,
} from "./inlineCompletion";
import type { InlineCompletionCache } from "./inlineCompletionCache";

/** Words that are worth showing before the rest has arrived. */
const firstWords = 2;
/** Typing on this far without an answer means it comes too late. */
const maxTypedAhead = 24;
/** Enough for a sentence; a short answer is a fast answer. */
const maxTokens = 60;

export interface CompletionQuestion {
  context: InlineCompletionContext;
  fileName: string;
  /** The whole document, to recognise keys the model made up. */
  source: string;
}

interface Request extends CompletionQuestion {
  client: NextEditModelClient;
  controller: AbortController;
  reply: string;
  shown: string;
  /** What the author has typed since. */
  latest: CompletionQuestion;
}

let requestCounter = 0;

export class CompletionRequests {
  private current: Request | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Text the model had nothing to say about, or could not be asked about. */
  private unanswered: string | null = null;

  constructor(
    private readonly cache: InlineCompletionCache,
    /** Called when there is new text to show, or when none will come. */
    private readonly onAnswer: () => void,
  ) {}

  /** Asks the model. False when it was just asked this and had no answer. */
  ask(
    question: CompletionQuestion,
    client: NextEditModelClient,
    delayMs: number,
    again = false,
  ): boolean {
    if (!again && this.unanswered === question.context.prefix) return false;
    this.unanswered = null;
    clearTimeout(this.timer);
    const { current } = this;
    if (current?.client === client && canStillFit(current, question.context)) {
      current.latest = question;
      return true;
    }
    this.stop();
    this.timer = setTimeout(() => void this.start(question, client), delayMs);
    return true;
  }

  stop(): void {
    clearTimeout(this.timer);
    this.current?.controller.abort();
    this.current = null;
  }

  private async start(
    question: CompletionQuestion,
    client: NextEditModelClient,
  ): Promise<void> {
    const { context, fileName } = question;
    const request: Request = {
      ...question,
      client,
      controller: new AbortController(),
      reply: "",
      shown: "",
      latest: question,
    };
    this.current = request;
    const reply = await client.complete(
      {
        requestId: `inline-completion-${++requestCounter}`,
        messages: buildInlineCompletionMessages(context, fileName),
        infill: {
          prefix: context.prefix,
          suffix: context.suffix.slice(0, inlineCompletionSuffixChars),
        },
        maxTokens,
        onText: (text) => {
          if (this.current !== request) return;
          request.reply += text;
          this.show(request, false);
          this.stopAfterSentence(request);
        },
      },
      request.controller.signal,
    );
    if (this.current !== request) return;
    this.current = null;
    if (reply !== null) {
      request.reply = reply;
      this.show(request, true);
      if (this.askAboutLatest(request)) return;
    }
    if (!request.shown) {
      this.unanswered = request.latest.context.prefix;
      this.onAnswer();
    }
  }

  /** The author went another way while the answer came: ask about that. */
  private askAboutLatest(request: Request): boolean {
    const { latest, context, client } = request;
    if (
      latest.context.prefix !== context.prefix &&
      !this.cache.get(latest.context.prefix, latest.context.lineSuffix) &&
      !(request.shown && latest.context.prefix === context.prefix + request.shown)
    ) {
      void this.start(latest, client);
      return true;
    }
    return false;
  }

  /** The rest of a finished sentence is never shown, so spare the model. */
  private stopAfterSentence(request: Request): void {
    const { reply, context } = request;
    // Only a space after the full stop tells that it is one.
    if (!/[.!?]["')}\]]*\s/.test(reply)) return;
    const sentence = cleanInlineCompletion(reply, context);
    if (!sentence || !/[.!?]["')}\]]*$/.test(sentence)) return;
    if (reply.trim().length <= sentence.trim().length) return;
    this.current = null;
    this.show(request, true);
    request.controller.abort();
    this.askAboutLatest(request);
  }

  private show(request: Request, complete: boolean): void {
    const { context } = request;
    // Until it is complete, the last word may be half a word.
    const reply = complete ? request.reply : request.reply.replace(/\S+$/, "");
    if (!complete && (request.shown || reply.trim().split(/\s+/).length < firstWords)) {
      return;
    }
    const cleaned = cleanInlineCompletion(reply, context);
    const text = cleaned && withoutInventedKeys(cleaned, request.source);
    if (!text || text === request.shown) return;
    request.shown = text;
    this.cache.set(context.prefix, context.lineSuffix, text);
    const { latest } = request;
    if (this.cache.get(latest.context.prefix, latest.context.lineSuffix))
      this.onAnswer();
  }
}

function canStillFit(request: Request, context: InlineCompletionContext): boolean {
  if (context.lineSuffix !== request.context.lineSuffix) return false;
  if (!context.prefix.startsWith(request.context.prefix)) return false;
  const typed = context.prefix.slice(request.context.prefix.length);
  if (request.shown) return request.shown.startsWith(typed);
  return typed.length <= maxTypedAhead && !typed.includes("\n");
}
