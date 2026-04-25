// harness.ts — the smallest possible agent loop in one file. Zero npm deps.
// run:   npx tsx harness.ts "create hello.txt with the word hi"
//
// The loop is ~20 lines (see `run`). Everything else is logging so the
// audience can see what's actually being sent and received.

import { execSync } from "node:child_process";
import fs from "node:fs";
import readline from "node:readline/promises";

const MODEL = "z-ai/glm-5.1";
const URL = "https://openrouter.ai/api/v1/chat/completions";
const SYSTEM = "You are a helpful agent. Use the tools to do the task. " +
  "When done, reply with a short answer and call no tools.";

// Load .env.local if present, so the file is self-contained.
if (fs.existsSync(".env.local")) {
  for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.trim();
  }
}

// Two tools. Each: a JSON-schema for the model + a function we run.
const tools: any = {
  read_file: {
    description: "Read a UTF-8 file and return its contents.",
    parameters: {
      type: "object", required: ["path"],
      properties: { path: { type: "string" } },
    },
    run: ({ path }: any) => fs.readFileSync(path, "utf8"),
  },
  write_file: {
    description: "Create or overwrite a UTF-8 file.",
    parameters: {
      type: "object", required: ["path", "content"],
      properties: { path: { type: "string" }, content: { type: "string" } },
    },
    run: ({ path, content }: any) => {
      fs.writeFileSync(path, content);
      return `wrote ${content.length} bytes to ${path}`;
    },
  },

  // run_command: {
  //   description: "Run a command and return the output.",
  //   parameters: {
  //     type: "object", required: ["command"],
  //     properties: { command: { type: "string" } },
  //   },
  //   run: ({ command }: any) => {
  //     const output = execSync(command).toString();
  //     return output;
  //   },
  // },
};

const toolSpec = Object.entries(tools).map(([name, t]: any) => ({
  type: "function",
  function: { name, description: t.description, parameters: t.parameters },
}));

// Ask the human y/N. Used to gate read_file before we hand the model file contents.
async function confirm(prompt: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const ans = await rl.question(prompt);
    return ans.trim().toLowerCase().startsWith("y");
  } finally { rl.close(); }
}

// One LLM call. Returns just the parts we care about — not the full provider JSON.
async function callLLM(messages: any[]) {
  const res = await fetch(URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: MODEL, messages, tools: toolSpec }),
  });
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${await res.text()}`);
  const data: any = await res.json();
  return { msg: data.choices[0].message, usage: data.usage };
}

// The loop.
async function run(task: string) {
  const messages: any[] = [
    { role: "system", content: SYSTEM },
    { role: "user", content: task },
  ];

  for (let step = 0; step < 10; step++) {
    console.log(`\n=== step ${step}: sending ${messages.length} messages ===`);
    for (const m of messages) {
      const calls = m.tool_calls?.map((c: any) => `${c.function.name}(${c.function.arguments})`).join(", ");
      console.log(`  [${m.role}] ${m.content ?? ""}${calls ? `  →${calls}` : ""}`);
    }

    const { msg, usage } = await callLLM(messages);
    console.log(`\n=== step ${step}: got back  (${usage.prompt_tokens}in / ${usage.completion_tokens}out) ===`);
    if (msg.content) console.log(`  text: ${msg.content}`);
    for (const tc of msg.tool_calls ?? []) {
      console.log(`  call: ${tc.function.name}(${tc.function.arguments})`);
    }

    if (!msg.tool_calls?.length) { console.log(`\n=== DONE ===\n${msg.content}`); return; }

    messages.push({ role: "assistant", content: msg.content || null, tool_calls: msg.tool_calls });
    for (const tc of msg.tool_calls) {
      let result: string;
      if (tc.function.name === "read_file" && !(await confirm(`\n? allow read_file ${tc.function.arguments}? [y/N] `))) {
        result = "ERROR: user denied permission to read this file";
        console.log(`  denied: ${tc.function.name}`);
      } else {
        const args = JSON.parse(tc.function.arguments || "{}");
        result = tools[tc.function.name].run(args);
        console.log(`  ran:  ${tc.function.name} → ${result}`);
      }
      messages.push({ role: "tool", tool_call_id: tc.id, content: result });
    }
  }
  console.log("=== step limit reached ===");
}

const task = process.argv.slice(2).join(" ");
if (!task) { console.error('usage: tsx harness.ts "your task"'); process.exit(1); }
run(task).catch(e => { console.error(e); process.exit(1); });
