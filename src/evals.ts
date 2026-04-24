import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createOpenRouterLLM } from "./llm.js";
import { ContextManager } from "./context.js";
import { Tracer } from "./tracer.js";
import { Budget } from "./guards.js";
import { defaultTools } from "./tools.js";
import { runAgent } from "./loop.js";

/** One golden task: setup writes fixtures, the agent runs, check verifies the outcome. */
export interface Golden {
  name: string;
  task: string;
  setup?: (workdir: string) => Promise<void> | void;
  check: (result: { finalMessage: string }, workdir: string) => Promise<CheckResult> | CheckResult;
}

/** Result of a golden's check function. */
export interface CheckResult { pass: boolean; reason?: string; }

const EVAL_SYSTEM = `You are a coding agent. Use the available tools to complete the task.
Keep tool calls minimal. When finished, reply with a short final message and no tool calls.`;

/** Run a list of goldens in isolated temp workdirs, print a table, exit non-zero on failure. */
export async function runEvals(goldens: Golden[]): Promise<void> {
  const rows: Array<{ name: string; pass: boolean; reason?: string; steps: number }> = [];

  for (const g of goldens) {
    const workdir = mkdtempSync(path.join(tmpdir(), "agent-eval-"));
    await g.setup?.(workdir);

    const tracer = new Tracer({ silent: true });
    const budget = new Budget({ maxInputTokens: 200_000, maxOutputTokens: 20_000 });
    const context = new ContextManager({ systemPrompt: EVAL_SYSTEM });

    try {
      const result = await runAgent(g.task, {
        llm: createOpenRouterLLM(),
        tools: defaultTools,
        context, tracer, budget,
        maxSteps: 10,
        workdir,
        mode: "auto",
      });
      const check = await g.check(result, workdir);
      rows.push({ name: g.name, pass: check.pass, reason: check.reason, steps: result.steps });
    } catch (err) {
      rows.push({
        name: g.name,
        pass: false,
        reason: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        steps: -1,
      });
    }
  }

  const nameW = Math.max(...rows.map(r => r.name.length), 4);
  console.log("");
  console.log(`${"name".padEnd(nameW)}  steps  result  reason`);
  console.log("-".repeat(nameW + 32));
  for (const r of rows) {
    const status = r.pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m";
    console.log(`${r.name.padEnd(nameW)}  ${String(r.steps).padStart(5)}  ${status}    ${r.reason ?? ""}`);
  }
  const failed = rows.filter(r => !r.pass).length;
  console.log(`\n${rows.length - failed}/${rows.length} passed`);
  if (failed) process.exit(1);
}
