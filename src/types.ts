import type { ZodType } from "zod";

/** Which speaker produced a given message. Mirrors the LLM chat primitives. */
export type Role = "system" | "user" | "assistant" | "tool";

/** A single entry in the conversation history. */
export interface Message {
  role: Role;
  content: string;
  /** Set on role="tool" to link the result back to the assistant's tool_use id. */
  toolCallId?: string;
  /** Set on role="assistant" when the model requested tool invocations. */
  toolCalls?: ToolCall[];
}

/** A tool invocation requested by the model. */
export interface ToolCall {
  id: string;
  name: string;
  args: unknown;
}

/** Per-request context passed to every tool execution. */
export interface ToolContext {
  traceId: string;
  workdir: string;
}

/** A capability the agent can invoke. `schema` validates args at the boundary. */
export interface Tool<TArgs = unknown, TResult = unknown> {
  name: string;
  description: string;
  schema: ZodType<TArgs>;
  /** If true, the harness will confirm with the user before executing. */
  destructive?: boolean;
  execute(args: TArgs, ctx: ToolContext): Promise<TResult>;
}

/** Token accounting for one LLM turn. */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

/** Normalized LLM output: either prose, tool calls, or both. */
export interface LLMResponse {
  content: string;
  toolCalls: ToolCall[];
  usage: Usage;
}

/** The one thing the loop needs from a model provider. */
export interface LLM {
  complete(messages: Message[], tools: Tool[]): Promise<LLMResponse>;
}

/** Thrown when a Budget rule is crossed. */
export class BudgetExceeded extends Error {
  constructor(msg: string) { super(msg); this.name = "BudgetExceeded"; }
}

/** Thrown when the agent loop hits its maxSteps without terminating. */
export class StepLimitExceeded extends Error {
  constructor(msg: string) { super(msg); this.name = "StepLimitExceeded"; }
}

/** Thrown by defineTool when args fail zod validation before execute(). */
export class ToolValidationError extends Error {
  constructor(msg: string) { super(msg); this.name = "ToolValidationError"; }
}

/** Thrown by file tools when a path resolves outside the workdir sandbox. */
export class PathEscapeError extends Error {
  constructor(msg: string) { super(msg); this.name = "PathEscapeError"; }
}
