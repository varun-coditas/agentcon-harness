import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import type { LLMResponse } from "./types.js";

const C = {
  dim: "\x1b[2m", bold: "\x1b[1m", reset: "\x1b[0m",
  cyan: "\x1b[36m", green: "\x1b[32m", yellow: "\x1b[33m",
  red: "\x1b[31m", magenta: "\x1b[35m",
};

/** Options for a Tracer. */
export interface TracerOptions {
  /** Append structured JSONL events to this path in addition to stdout. */
  jsonlPath?: string;
  /** Suppress pretty stdout output (useful in evals). */
  silent?: boolean;
}

type LogEvent = {
  kind: string;
  step?: number;
  [k: string]: unknown;
};

function truncate(s: string, n = 200): string {
  return s.length > n ? s.slice(0, n) + `…(+${s.length - n})` : s;
}

/** Structured per-step logger. Writes pretty lines to stdout and optional JSONL to disk. */
export class Tracer {
  readonly traceId: string;
  private jsonlPath?: string;
  private silent: boolean;

  constructor(opts: TracerOptions = {}) {
    this.traceId = randomUUID();
    this.jsonlPath = opts.jsonlPath;
    this.silent = opts.silent ?? false;
  }

  /** Mark the beginning of a loop iteration. */
  stepStart(step: number): void {
    this.emit({ kind: "step_start", step });
    this.pretty(step, `${C.bold}${C.cyan}▶ step${C.reset}`);
  }

  /** Record a completed LLM call with its usage and any tool call names. */
  llmCall(step: number, res: LLMResponse): void {
    this.emit({
      kind: "llm_call", step,
      inputTokens: res.usage.inputTokens,
      outputTokens: res.usage.outputTokens,
      toolCalls: res.toolCalls.map(c => c.name),
      content: truncate(res.content, 200),
    });
    const usage = `${C.dim}(${res.usage.inputTokens}in/${res.usage.outputTokens}out)${C.reset}`;
    const tools = res.toolCalls.length ? ` → ${res.toolCalls.map(c => c.name).join(", ")}` : "";
    this.pretty(step, `${C.magenta}llm${C.reset} ${usage}${tools}`);
    if (res.content && !res.toolCalls.length) {
      this.pretty(step, `  ${C.dim}"${truncate(res.content, 140)}"${C.reset}`);
    }
  }

  /** Record a tool invocation and its result (or error). */
  toolCall(step: number, name: string, args: unknown, result: unknown): void {
    const serialized = typeof result === "string" ? result : JSON.stringify(result);
    this.emit({ kind: "tool_call", step, name, args, result: truncate(serialized, 400) });
    this.pretty(step, `${C.yellow}tool${C.reset} ${name} ${C.dim}${truncate(JSON.stringify(args) ?? "", 80)}${C.reset}`);
    this.pretty(step, `  ${C.dim}${truncate(serialized, 160)}${C.reset}`);
  }

  /** Record final termination. */
  done(step: number, finalMessage: string): void {
    this.emit({ kind: "done", step, finalMessage: truncate(finalMessage, 400) });
    this.pretty(step, `${C.green}✓ done${C.reset}`);
  }

  /** Record an unrecoverable loop error (budget exceeded, step limit, etc). */
  error(step: number, err: Error): void {
    this.emit({ kind: "error", step, error: err.message, name: err.name });
    this.pretty(step, `${C.red}✗ ${err.name}: ${err.message}${C.reset}`);
  }

  private pretty(step: number | undefined, msg: string): void {
    if (this.silent) return;
    const tag = step === undefined ? "" : `${C.dim}[step ${step}]${C.reset} `;
    const tid = `${C.dim}${this.traceId.slice(0, 8)}${C.reset}`;
    process.stdout.write(`${tid} ${tag}${msg}\n`);
  }

  private emit(ev: LogEvent): void {
    if (!this.jsonlPath) return;
    const full = { ...ev, t: new Date().toISOString(), traceId: this.traceId };
    fs.appendFile(this.jsonlPath, JSON.stringify(full) + "\n").catch(() => { /* best-effort */ });
  }
}
