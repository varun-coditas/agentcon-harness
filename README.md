# agentcon-harness

A minimal, teaching-grade agent harness in TypeScript. Built for **AgentCon Pune 2026** — the talk *"Let's Build a Harness"*.

> The agent loop is the engine. The harness is the car.

The loop is ~30 lines. Everything else is what makes the loop survivable.

---

## Run it

```bash
npm install

# put your key in .env.local (gitignored) OR export it in your shell
echo "OPENROUTER_API_KEY=sk-or-v1-..." > .env.local

# single task
npm run agent -- "list the files in the current directory and tell me what this project is"

# run the golden evals
npm run evals
```

Default model: `z-ai/glm-5.1` via OpenRouter. Swap to any OpenRouter-supported
model by passing `{ model: "..." }` to `createOpenRouterLLM()` in `src/index.ts`.

## Project layout

```
src/
  types.ts      # shared contracts — interfaces and typed errors only
  llm.ts        # OpenRouter adapter (the ONLY provider-aware file)
  tools.ts      # defineTool + file_read, file_write, list_dir (sandboxed to workdir)
  context.ts    # ContextManager — holds running history
  tracer.ts     # per-step structured logger, pretty + JSONL
  guards.ts     # Budget, confirm(), StepLimit doc
  loop.ts       # runAgent — the engine
  evals.ts      # Golden interface + runEvals()
  index.ts      # CLI entry
evals/
  golden.ts     # 3 golden tasks (read, write, multi-step concat)
  run.ts        # wires goldens into runEvals
```

Total source: ~670 lines. Every file under ~100. No file depends on anything it doesn't strictly need.

## The six concerns

Each was built in its own commit so you can walk the git history:

1. **`types.ts`** — the contract. Every other file programs against interfaces defined here.
2. **`loop.ts`** — the agent loop. Add user message → ask LLM → if no tool calls, done; else run the tools, feed results back, repeat.
3. **`tools.ts`** — typed tool definitions with zod validation at the boundary. File tools sandboxed to `workdir`.
4. **`context.ts`** — conversation history, trivially trimmed to the last N. Where smarter strategies would plug in.
5. **`tracer.ts`** — structured per-step logs. ANSI-pretty on stdout, JSONL on disk.
6. **`guards.ts`** — `Budget` (tokens / USD), step limit, interactive confirm for destructive tools.

Plus the LLM adapter (`llm.ts`) and the eval harness (`evals.ts` + `evals/`).

## What a real harness adds

This is the skeleton. A production harness layers on:

- **Streaming responses** — don't wait for the full turn to render progress.
- **Parallel tool calls** — Anthropic returns multiple tool_use blocks; execute them concurrently.
- **Checkpointing / resumability** — persist context so a crashed run can restart from step N.
- **Summarization-based context compression** — squash old turns when the window fills.
- **Prompt caching** — cache the system prompt and early turns to cut input-token costs.
- **Sub-agents** — spawn specialized agents for focused sub-tasks, merge their results.
- **Retry policies & circuit breakers** — transient API failures, tool flakiness.
- **A real eval framework** — Braintrust, Langfuse, Inspect; regressions, scoring rubrics, dataset management.

You now understand the skeleton. The rest is muscle.

## Talk script

See [`TALK.md`](./TALK.md).
