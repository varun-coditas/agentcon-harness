import type { LLM, Tool, ToolContext } from "./types.js";
import { StepLimitExceeded } from "./types.js";
import type { ContextManager } from "./context.js";
import type { Tracer } from "./tracer.js";
import { type Budget, confirm } from "./guards.js";

/** Everything runAgent needs. Every field is an interface — no concrete deps. */
export interface LoopOptions {
  llm: LLM;
  tools: Tool[];
  context: ContextManager;
  tracer: Tracer;
  budget: Budget;
  maxSteps: number;
  workdir: string;
  mode: "interactive" | "auto";
}

/** Outcome of a finished run. */
export interface LoopResult {
  finalMessage: string;
  steps: number;
}

/**
 * The agent loop. ~30 lines of real logic; everything else is error plumbing.
 *
 * Termination: an assistant turn with zero toolCalls means the model decided it is done.
 * Errors: tool errors go back to the model as tool results, not thrown — the model
 *         gets a chance to recover. Budget/step-limit errors bubble up; they are the
 *         harness telling the loop to stop.
 */
export async function runAgent(task: string, opts: LoopOptions): Promise<LoopResult> {
  const { llm, tools, context, tracer, budget, maxSteps, workdir, mode } = opts;
  const toolMap = new Map(tools.map(t => [t.name, t]));
  const ctx: ToolContext = { traceId: tracer.traceId, workdir };

  context.add({ role: "user", content: task });

  for (let step = 0; step < maxSteps; step++) {
    tracer.stepStart(step);
    budget.check();

    const response = await llm.complete(context.build(), tools);
    budget.recordUsage(response.usage);
    tracer.llmCall(step, response);

    // No tool calls -> the model is done talking. Return its final message.
    if (response.toolCalls.length === 0) {
      context.add({ role: "assistant", content: response.content });
      tracer.done(step, response.content);
      return { finalMessage: response.content, steps: step + 1 };
    }

    // Otherwise: record the assistant's turn, then run each tool and feed results back.
    context.add({ role: "assistant", content: response.content, toolCalls: response.toolCalls });

    for (const call of response.toolCalls) {
      const tool = toolMap.get(call.name);
      if (!tool) {
        const msg = `unknown tool: ${call.name}`;
        context.add({ role: "tool", toolCallId: call.id, content: `ERROR: ${msg}` });
        tracer.toolCall(step, call.name, call.args, { error: msg });
        continue;
      }

      if (tool.destructive) {
        const approved = await confirm(tool, call.args, mode);
        if (!approved) {
          const msg = "user denied destructive action";
          context.add({ role: "tool", toolCallId: call.id, content: `ERROR: ${msg}` });
          tracer.toolCall(step, call.name, call.args, { denied: true });
          continue;
        }
      }

      try {
        const result = await tool.execute(call.args as never, ctx);
        const content = typeof result === "string" ? result : JSON.stringify(result);
        context.add({ role: "tool", toolCallId: call.id, content });
        tracer.toolCall(step, call.name, call.args, result);
      } catch (err) {
        const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        context.add({ role: "tool", toolCallId: call.id, content: `ERROR: ${msg}` });
        tracer.toolCall(step, call.name, call.args, { error: msg });
      }
    }
  }

  throw new StepLimitExceeded(`agent did not terminate within ${maxSteps} steps`);
}
