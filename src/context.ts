import type { Message } from "./types.js";

/** Configuration for a ContextManager. */
export interface ContextOptions {
  systemPrompt: string;
  /** Hard cap on non-system messages kept in history. Default: 200. */
  maxMessages?: number;
}

/** Holds the running conversation. Dumb on purpose — this is where smarter strategies would plug in. */
export class ContextManager {
  private history: Message[] = [];
  private readonly systemPrompt: string;
  private readonly maxMessages: number;

  constructor(opts: ContextOptions) {
    this.systemPrompt = opts.systemPrompt;
    this.maxMessages = opts.maxMessages ?? 200;
  }

  /** Append a message to the running history. */
  add(m: Message): void { this.history.push(m); }

  /** Return the message list ready to hand to the LLM: system prompt + trimmed history. */
  build(): Message[] {
    const sys: Message = { role: "system", content: this.systemPrompt };
    if (this.history.length <= this.maxMessages) return [sys, ...this.history];
    // TODO: summarization. A real harness would compress older turns into a synopsis
    //       and keep the tail intact. For teaching, we just drop the oldest messages.
    return [sys, ...this.history.slice(-this.maxMessages)];
  }

  /** Number of non-system messages currently in history. */
  get length(): number { return this.history.length; }
}
