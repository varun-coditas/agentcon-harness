import { promises as fs } from "node:fs";
import path from "node:path";
import { z, type ZodType } from "zod";
import type { Tool, ToolContext } from "./types.js";
import { PathEscapeError, ToolValidationError } from "./types.js";

/** Options for defineTool. */
export interface DefineToolOpts<TArgs, TResult> {
  name: string;
  description: string;
  schema: ZodType<TArgs>;
  destructive?: boolean;
  execute(args: TArgs, ctx: ToolContext): Promise<TResult>;
}

/** Wrap an execute fn so args are validated against the schema before it runs. */
export function defineTool<TArgs, TResult>(
  opts: DefineToolOpts<TArgs, TResult>,
): Tool<TArgs, TResult> {
  return {
    name: opts.name,
    description: opts.description,
    schema: opts.schema,
    destructive: opts.destructive,
    async execute(rawArgs, ctx) {
      const parsed = opts.schema.safeParse(rawArgs);
      if (!parsed.success) {
        const msg = parsed.error.issues
          .map(i => `${i.path.join(".") || "<root>"}: ${i.message}`)
          .join("; ");
        throw new ToolValidationError(`${opts.name}: ${msg}`);
      }
      return opts.execute(parsed.data, ctx);
    },
  };
}

/** Resolve `rel` against `workdir` and reject anything that escapes the sandbox. */
function safeResolve(workdir: string, rel: string): string {
  const root = path.resolve(workdir);
  const resolved = path.resolve(root, rel);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new PathEscapeError(`path escapes workdir: ${rel}`);
  }
  return resolved;
}

/** Read a UTF-8 text file under the workdir. */
export const fileRead = defineTool({
  name: "file_read",
  description: "Read a UTF-8 file by path (relative to the workdir). Returns its contents.",
  schema: z.object({ path: z.string().describe("path relative to workdir") }),
  async execute({ path: p }, ctx) {
    const full = safeResolve(ctx.workdir, p);
    return await fs.readFile(full, "utf8");
  },
});

/** Write a UTF-8 text file under the workdir. Marked destructive. */
export const fileWrite = defineTool({
  name: "file_write",
  description:
    "Create or overwrite a UTF-8 file under the workdir. Parent directories are created automatically.",
  schema: z.object({
    path: z.string().describe("path relative to workdir"),
    content: z.string(),
  }),
  destructive: true,
  async execute({ path: p, content }, ctx) {
    const full = safeResolve(ctx.workdir, p);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, "utf8");
    return { ok: true, path: p, bytes: Buffer.byteLength(content, "utf8") };
  },
});

/** List entries (files and subdirectories) of a directory under the workdir. */
export const listDir = defineTool({
  name: "list_dir",
  description: "List entries in a directory relative to the workdir.",
  schema: z.object({ path: z.string().describe("directory path relative to workdir; use '.' for the root") }),
  async execute({ path: p }, ctx) {
    const full = safeResolve(ctx.workdir, p);
    const entries = await fs.readdir(full, { withFileTypes: true });
    return entries
      .map(e => ({ name: e.name, kind: e.isDirectory() ? "dir" : "file" as const }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** The default toolset used by the CLI and evals. */
export const defaultTools: Tool[] = [fileRead, fileWrite, listDir];
