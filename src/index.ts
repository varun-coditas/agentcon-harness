import { createOpenRouterLLM } from "./llm.js";
import { ContextManager } from "./context.js";
import { Tracer } from "./tracer.js";
import { Budget } from "./guards.js";
import { runAgent } from "./loop.js";
import { defaultTools } from "./tools.js";

const SYSTEM_PROMPT = `You are a helpful coding agent running inside a minimal harness.
You have tools to read and list files and to write files under the user's workdir.
Think briefly, take actions with tools, and stop when the task is done.
When you have nothing more to do, reply with a short final answer and no tool calls.`;

interface Parsed { workdir: string; task: string; jsonl?: string; }

function parseArgs(argv: string[]): Parsed {
  const args = argv.slice(2);
  let workdir = process.cwd();
  let jsonl: string | undefined;
  const taskParts: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--workdir") workdir = args[++i]!;
    else if (a === "--jsonl") jsonl = args[++i]!;
    else taskParts.push(a);
  }
  return { workdir, task: taskParts.join(" "), jsonl };
}

async function main() {
  const { workdir, task, jsonl } = parseArgs(process.argv);
  if (!task) {
    console.error('usage: npm run agent -- "your task" [--workdir DIR] [--jsonl FILE]');
    process.exit(2);
  }

  const tracer = new Tracer({ jsonlPath: jsonl });
  const budget = new Budget({ maxInputTokens: 200_000, maxOutputTokens: 20_000 });
  const context = new ContextManager({ systemPrompt: SYSTEM_PROMPT });

  const result = await runAgent(task, {
    llm: createOpenRouterLLM(),
    tools: defaultTools,
    context, tracer, budget,
    maxSteps: 15,
    workdir,
    mode: "interactive",
  });

  process.stdout.write(`\n${result.finalMessage}\n`);
}

main().catch(err => {
  console.error(err instanceof Error ? `${err.name}: ${err.message}` : err);
  process.exit(1);
});
