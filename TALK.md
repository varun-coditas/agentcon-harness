# Let's Build a Harness — AgentCon Pune 2026

**Speaker:** Varun · **Date:** 2026-04-25 · **Duration target:** 25–30 minutes + Q&A

This is a working script — read it aloud, trim to taste. Each section ties to a file or a commit so you can flip your editor at the same cadence as your slides.

---

## 0 · Open (60 sec)

> "Show of hands — how many of you have built something with an agent SDK in the last six months? Good. Keep your hand up if, when your agent did something weird, you opened the SDK's source to figure out *why*. OK, some of you. This talk is for the rest.
>
> I'm Varun. I spent the last few months building agent harnesses — the plumbing between a language model and the real world. And I noticed something: everybody talks about the *model*. Almost nobody talks about the *harness*. But when agents misbehave in production, 90% of the time it's the harness's fault, not the model's.
>
> So tonight I'm going to build one. Live. From scratch. In about 600 lines of TypeScript. By the end you'll understand every moving part of the thing that sits between your prompt and your filesystem."

**Slide:** *The agent loop is the engine. The harness is the car.*

---

## 1 · The thesis (90 sec)

> "Here's the claim I want to defend: the agent loop itself is about thirty lines of code. It's trivial. Everything that makes your agent *actually work in production* — token budgets, tool validation, observability, safety rails, evals — lives *outside* the loop.
>
> That's why I keep saying: the loop is the engine. The harness is the car. The engine is a marvel of engineering, but you don't drive an engine. You drive a car — with brakes, mirrors, a fuel gauge, seatbelts. That's what we're building."

**Slide:** The six concerns:
1. Contracts (types)
2. The loop
3. Tools
4. Context
5. Observability
6. Safety

> "Six concerns. One file each. Under 150 lines each. Let's go."

---

## 2 · `types.ts` — the contract (2 min)

**Action:** open `src/types.ts`.

> "Rule zero of any system you want to reason about: define the contracts first. Before we write any logic, I want to answer one question — *what are the nouns in this system?*
>
> A **Message** — role, content, maybe a tool call or a tool result.
> A **Tool** — name, description, a zod schema for args, an execute function, and a `destructive` flag we'll come back to.
> An **LLM** — one method, `complete(messages, tools)`. That's it.
> A **ToolContext** — what every tool needs: a trace id and a workdir.
> A handful of **typed errors** — `BudgetExceeded`, `StepLimitExceeded`, `ToolValidationError`, `PathEscapeError`.
>
> Notice what's *not* here. No Anthropic types. No filesystem. No logging. This file doesn't know what a model or a tool actually does. It only says: here is the shape of the things the rest of the system will pass around.
>
> This is the seam. Everything else in the harness programs against these interfaces. When we swap Claude for a local model in six months, we touch one file."

**Teaching beat:** hold up `LLM` — 3 lines. "This is your entire contract with the model provider."

---

## 3 · `loop.ts` — the engine (5 min)

**Action:** open `src/loop.ts`. This is the most important 30 seconds of the talk — go slow.

> "OK, the main event. The agent loop. Let me walk through it line by line."

Read through, narrating:

1. **Setup:** `toolMap` for lookup, `ToolContext` for the tools, push the user message onto context.
2. **The for-loop:** `for step = 0..maxSteps`. Bounded. This matters.
3. **Budget check first.** Before we spend money, is there money left to spend?
4. **Ask the LLM.** `context.build()` hands us the message array; `llm.complete` returns normalized output.
5. **Record usage.** We just spent tokens. Write it down.
6. **The key decision:** *empty `toolCalls` means the model is done.* That's our termination condition. There's no magic stop token, no special response. The model decides to stop by not asking for anything.
7. **Otherwise:** record the assistant turn, then for each tool call — look it up, check if it's destructive (ask the user if so), execute it, and feed the result back *as a tool message*.
8. **Critical detail:** if the tool *throws*, we don't propagate. We catch, stringify the error, and hand it back to the model. Why? Because the model might *recover*. It might try a different path, fix the argument, give up and explain. A thrown exception kills the run; a tool error is just another piece of information.
9. **Step limit.** If we reach `maxSteps`, we throw. That's the harness saying "I'm not letting you spend all night on this."

> "That's it. That's the engine. Count the lines — about thirty. Every subsequent file in this codebase exists to make this thirty-line function survivable in the real world."

**Teaching beat:** point out that `loop.ts` imports only interfaces, never implementations except `confirm`. "It doesn't know Anthropic exists. It doesn't know `file_read` exists. It's pure orchestration."

---

## 4 · `tools.ts` — the boundary (3 min)

**Action:** open `src/tools.ts`.

> "Tools are the only way the agent affects the outside world. So tools are where untrusted input crosses into your code. So tools are where validation lives."

Walk through `defineTool`:

> "This wrapper does one thing: it runs `schema.safeParse(rawArgs)` *before* your execute function sees the args. If the model hallucinates an argument, zod catches it, we throw `ToolValidationError`, the loop catches that and feeds the error back to the model. The model sees *'oh, the path was supposed to be a string'*. And often it'll fix itself."

Walk through `safeResolve`:

> "Here's a thing I want you to remember. File tools. Naïve version: `fs.readFile(args.path)`. What could possibly go wrong?
>
> The model generates `../../../../etc/passwd`. Or an absolute path: `/etc/passwd`. It wasn't being malicious — it was trying to be helpful. But now your agent is a lateral-movement tool.
>
> So `safeResolve` does two things: `path.resolve(root, rel)` normalizes the path, then we assert the result starts with `root + sep`. If it doesn't, we throw `PathEscapeError`. The workdir *is* the sandbox."

**Audience callback:** "This is the bug that ships to prod and makes it into a CVE. Test it. I have a test that passes `../escape.txt` and asserts it throws."

---

## 5 · `context.ts` — the unglamorous one (90 sec)

**Action:** open `src/context.ts`.

> "ContextManager is thirty-five lines. Intentionally. The point of this file isn't to solve context management — it's to show *where context management lives*.
>
> Right now: system prompt plus the last N messages. If history exceeds N, we drop the oldest. Brutal. But look at that TODO comment: `// TODO: summarization`. That's where you'd plug in smarter strategies. Squash every five old turns into a one-paragraph synopsis. Stick it at the top. Keep the tail intact.
>
> The reason I'm flagging this: in the real world, your context window is never the problem *until it is*, and when it is, it's your number-one problem. Build the seam now; fill it in when the hair is on fire."

---

## 6 · `tracer.ts` — the dashboard (2 min)

**Action:** open `src/tracer.ts`. Run the CLI live.

```bash
npm run agent -- "list the files here and summarize what this project is"
```

> "Here's the thing nobody tells you until you've shipped an agent: *you will never debug one without a trace*. An agent does five things, one of them is wrong, you will be reverse-engineering a mystery for an hour.
>
> So: every step gets logged. Structured. Five event types: `step_start`, `llm_call`, `tool_call`, `done`, `error`. Pretty output to stdout — see the colors, the step numbers, the truncated tool results. That's for you watching live. And a JSONL file option — that's for replay, grep, grafana, whatever.
>
> Notice the traceId on every line. When this is a thousand concurrent agents in production, the first thing you'll filter on."

**Teaching beat:** the pretty trace is what the audience has been watching stream. Pause. Let them look at it.

---

## 7 · `guards.ts` — the rails (2 min)

**Action:** open `src/guards.ts`.

> "Three guards, in decreasing order of how often they save you:
>
> **Budget.** Tokens in, tokens out, optional USD cap. `check()` runs *before* every LLM call. Simple pattern: an agent that loops on itself will melt your credit card in under a minute if you let it. Don't let it.
>
> **StepLimit.** Not a class, just a number. Documented here so future-you finds all three guards in one file. If the model won't stop, the harness stops it.
>
> **`confirm()`.** For destructive tools, prompt the human. Interactive mode: readline, y/N. Auto mode: always yes, because that's how evals work.
>
> Notice `file_write` has `destructive: true`. `file_read` does not. That's a one-bit declaration with huge semantic weight — it says 'this tool can affect the world in a way we can't un-do'."

**Soundbite:** "A loop without guards isn't an agent. It's a very expensive infinite loop."

---

## 8 · `llm.ts` — the adapter (90 sec)

**Action:** open `src/llm.ts`.

> "This is the only file in the harness that knows a specific provider exists. That's on purpose.
>
> We're talking to OpenRouter — one endpoint, OpenAI-compatible, 300+ models behind it. The model we're running today is `z-ai/glm-5.1`. Could be Claude, could be GPT, could be a local Llama — one line change.
>
> This file does exactly two translations. Our neutral `Message[]` into OpenAI's `tool_calls` / `tool_call_id` shape. And back the other way — their response into our `LLMResponse`. Schemas go through `zod-to-json-schema`. No SDK — just `fetch`. Ninety-ish lines.
>
> When you want to swap provider, you write `llm-bedrock.ts` with the same `LLM` interface. Everything upstream works unchanged. That's the value of the contract we defined in file one."

---

## 9 · `evals.ts` — the scoreboard (2 min)

**Action:** `npm run evals`. Let it run live.

> "Final concern: how do you know your agent works? How do you know the change you just made *didn't break it*?
>
> Three golden tasks. Each has a setup that writes fixtures into a temp directory, a prompt, and a check function that verifies the outcome. Read a file. Write a file. Multi-step concat two files into a third.
>
> Auto mode — destructive confirms are skipped. Isolated temp workdirs — zero cross-contamination. Pass/fail table, non-zero exit on any failure. Wire this to CI and you have a regression net.
>
> This is the *entry-level* version of an eval framework. Braintrust, Langfuse, Inspect — those are the gyms. This is your home dumbbell. You should have one in your repo before your second feature."

---

## 10 · What a real harness adds (90 sec)

**Slide:** the bullet list from the README.

> "Streaming. Parallel tool calls. Checkpointing. Summarization-based compression. Prompt caching. Sub-agents. Retry policies. A real eval framework.
>
> You now understand the skeleton. The rest is muscle. Every one of those bullets is a talk of its own. But every one of them sits on top of the six concerns we just built. Contracts. Loop. Tools. Context. Observability. Safety.
>
> When Claude Code crashes for you tomorrow, or your framework does something weird — you now have the map. You can open the source and find the part that matters."

---

## 11 · Close (45 sec)

> "Three things to take home.
>
> One. **The loop is small.** If you understand thirty lines of TypeScript, you understand how every agent framework works.
>
> Two. **Everything interesting happens outside the loop.** When production agents misbehave, it's almost always the context, the tools, or the guards — not the model.
>
> Three. **Write evals before you write features.** Even three goldens. Especially three goldens.
>
> Code's on my GitHub, link on the last slide. Every file under 150 lines. Read it in one sitting. Then go build your own.
>
> Thanks. Questions?"

---

## Rehearsal / demo checklist

Run through these the morning of the talk:

- [ ] `npm install` in a fresh clone works
- [ ] `.env.local` has `OPENROUTER_API_KEY=...` (NEVER screen-share the file)
- [ ] `npm run agent -- "list the files here and summarize what this project is"` produces a clean trace
- [ ] `npm run evals` passes 3/3 in under 60 seconds
- [ ] `git log --oneline` shows the six progressive-disclosure commits in order
- [ ] Editor font scaled up — minimum 18pt
- [ ] Terminal font scaled up — minimum 18pt
- [ ] Screen recording running as a backup in case the live demo fails

## Live-demo fallbacks

If the Anthropic API is flaky or the WiFi at the venue is bad:

- You have a pre-recorded `npm run evals` in `demo/` (record this the night before).
- You have a pre-captured `trace.jsonl` you can `cat` with colors.
- Worst case, walk through the code statically — the narrative doesn't depend on live output, only reinforces it.

## Q&A prep — likely questions

**"Why not use LangChain / LangGraph / the OpenAI agents SDK?"**
> Because if you want to understand agents, you need to see a small one first. Frameworks are excellent once you know what you're looking at. Backwards from there, they're magic. This talk is prerequisite for using them well.

**"What about multi-agent systems?"**
> Same loop, recursively. A sub-agent is a tool whose `execute` runs another `runAgent` with a different system prompt and a scoped toolset. Out of scope today, but the seam is right there.

**"How do you handle streaming?"**
> The `LLM` interface returns a full `LLMResponse`. To stream, you'd change that to return an async iterator of deltas and have the tracer emit per-delta events. Everything else stays. Would add maybe 40 lines.

**"What about prompt caching?"**
> Goes into `llm.ts`. On OpenRouter it's provider-dependent — Anthropic models via OR accept `cache_control` markers on the messages you want cached. Costs nothing at the loop level; saves 50–90% on input tokens for long system prompts.

**"Why OpenRouter?"**
> One endpoint, 300+ models, OpenAI-compatible schema, per-call model choice. For teaching — it means swapping model is one string. For production — you get fallback routing and a single billing surface. The harness doesn't care; the adapter is one file.

**"Why GLM-5.1?"**
> Cheap, fast, surprisingly capable at tool use. The talk is about the harness, not the model — any function-calling model will do. Swap the string, done.

**"Why zod?"**
> Because the boundary between the model and your code is untyped text until something validates it. zod gives us one-line schemas and one-line failures that we can feed back to the model. Any validator that generates JSON schema would work.

**"What's the biggest thing this is missing?"**
> Parallel tool execution. Anthropic returns multiple tool_use blocks in one turn and I run them sequentially. Three-line change, 2× speedup on most real workloads. Left out for teaching.
