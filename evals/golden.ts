import { promises as fs } from "node:fs";
import path from "node:path";
import type { Golden } from "../src/evals.js";

/** Three golden tasks: read, write, and a multi-step file concatenation. */
export const goldens: Golden[] = [
  {
    name: "read",
    async setup(w) {
      await fs.writeFile(path.join(w, "note.txt"), "the answer is 42\n");
    },
    task: "read the file note.txt in the workdir and report what it contains.",
    check: ({ finalMessage }) => {
      const pass = /42/.test(finalMessage);
      return pass ? { pass } : { pass, reason: `final message missing '42': ${finalMessage.slice(0, 120)}` };
    },
  },
  {
    name: "write",
    task: "create a file named out.txt containing exactly the word: hello",
    check: async (_, w) => {
      try {
        const s = (await fs.readFile(path.join(w, "out.txt"), "utf8")).trim();
        return s === "hello" ? { pass: true } : { pass: false, reason: `expected 'hello', got '${s}'` };
      } catch (e) {
        return { pass: false, reason: `out.txt missing: ${(e as Error).message}` };
      }
    },
  },
  {
    name: "multi-step",
    async setup(w) {
      await fs.writeFile(path.join(w, "a.txt"), "alpha\n");
      await fs.writeFile(path.join(w, "b.txt"), "beta\n");
    },
    task: "read a.txt and b.txt in the workdir, then write their concatenation (a.txt first, then b.txt) into c.txt.",
    check: async (_, w) => {
      try {
        const s = await fs.readFile(path.join(w, "c.txt"), "utf8");
        const ok = s.includes("alpha") && s.includes("beta")
          && s.indexOf("alpha") < s.indexOf("beta");
        return ok ? { pass: true } : { pass: false, reason: `c.txt unexpected: ${JSON.stringify(s)}` };
      } catch (e) {
        return { pass: false, reason: `c.txt missing: ${(e as Error).message}` };
      }
    },
  },
];
