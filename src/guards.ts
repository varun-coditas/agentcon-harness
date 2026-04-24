import readline from "node:readline/promises";
import type { Tool, Usage } from "./types.js";
import { BudgetExceeded } from "./types.js";

/** Budget caps. Provide price fields if you want a USD cap. */
export interface BudgetOptions {
  maxInputTokens: number;
  maxOutputTokens: number;
  maxUSD?: number;
  /** USD per input token. e.g. $3/1M = 0.000003 */
  pricePerInputToken?: number;
  pricePerOutputToken?: number;
}

/** Tracks cumulative token usage across a run and throws when a cap is crossed. */
export class Budget {
  private inputTokens = 0;
  private outputTokens = 0;
  constructor(private opts: BudgetOptions) {}

  /** Add the usage from one LLM turn into the running total. */
  recordUsage(u: Usage): void {
    this.inputTokens += u.inputTokens;
    this.outputTokens += u.outputTokens;
  }

  /** Throw BudgetExceeded if any cap has been crossed. Called before each LLM turn. */
  check(): void {
    if (this.inputTokens > this.opts.maxInputTokens) {
      throw new BudgetExceeded(`input tokens ${this.inputTokens} > ${this.opts.maxInputTokens}`);
    }
    if (this.outputTokens > this.opts.maxOutputTokens) {
      throw new BudgetExceeded(`output tokens ${this.outputTokens} > ${this.opts.maxOutputTokens}`);
    }
    if (this.opts.maxUSD !== undefined) {
      const cost = this.inputTokens * (this.opts.pricePerInputToken ?? 0)
                 + this.outputTokens * (this.opts.pricePerOutputToken ?? 0);
      if (cost > this.opts.maxUSD) {
        throw new BudgetExceeded(`spend $${cost.toFixed(4)} > $${this.opts.maxUSD}`);
      }
    }
  }

  /** Current cumulative usage. */
  get usage(): Usage {
    return { inputTokens: this.inputTokens, outputTokens: this.outputTokens };
  }
}

/**
 * Confirm a destructive tool call.
 *  - mode="interactive": prompt on stdin (y/N).
 *  - mode="auto": always approve. Used by evals.
 */
export async function confirm(
  tool: Tool,
  args: unknown,
  mode: "interactive" | "auto",
): Promise<boolean> {
  if (mode === "auto") return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const ans = await rl.question(
      `\n⚠  destructive: ${tool.name} ${JSON.stringify(args)} — approve? [y/N] `,
    );
    return ans.trim().toLowerCase().startsWith("y");
  } finally {
    rl.close();
  }
}

// StepLimit is not a class — it is just the `maxSteps` number passed to the loop.
// Documented here so readers find it alongside the other guards.
