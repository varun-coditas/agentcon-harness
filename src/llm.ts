import { zodToJsonSchema } from "zod-to-json-schema";
import type { LLM, LLMResponse, Message, Tool, ToolCall } from "./types.js";

const DEFAULT_MODEL = "z-ai/glm-5.1";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

/** Options for the OpenRouter adapter. */
export interface OpenRouterLLMOptions {
  apiKey?: string;
  model?: string;
  maxTokens?: number;
  /** Optional OpenRouter attribution headers. */
  referer?: string;
  title?: string;
}

/**
 * OpenRouter-backed LLM adapter. OpenRouter exposes an OpenAI-compatible API,
 * so this file speaks the `tool_calls` / `tool_call_id` shape, not Anthropic's
 * content-block format. This is the ONLY file in the harness that knows a
 * specific provider exists.
 */
export function createOpenRouterLLM(opts: OpenRouterLLMOptions = {}): LLM {
  const apiKey = opts.apiKey ?? process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY not set (put it in .env.local or export it)");
  const model = opts.model ?? DEFAULT_MODEL;
  const maxTokens = opts.maxTokens ?? 4096;

  return {
    async complete(messages: Message[], tools: Tool[]): Promise<LLMResponse> {
      const oaiMessages = messages.map(toOpenAIMessage);

      const oaiTools = tools.map(t => ({
        type: "function" as const,
        function: {
          name: t.name,
          description: t.description,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          parameters: zodToJsonSchema(t.schema, { target: "openApi3" }) as any,
        },
      }));

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const body: Record<string, any> = {
        model,
        messages: oaiMessages,
        max_tokens: maxTokens,
      };
      if (oaiTools.length) body.tools = oaiTools;

      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": opts.referer ?? "https://github.com/varun/agentcon-harness",
        "X-Title": opts.title ?? "agentcon-harness",
      };

      const res = await fetch(OPENROUTER_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(`OpenRouter ${res.status} ${res.statusText}: ${await res.text()}`);
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = (await res.json()) as any;
      const choice = data?.choices?.[0]?.message;
      if (!choice) throw new Error(`OpenRouter: empty response: ${JSON.stringify(data)}`);

      const content: string = choice.content ?? "";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const toolCalls: ToolCall[] = (choice.tool_calls ?? []).map((tc: any) => ({
        id: tc.id,
        name: tc.function?.name,
        args: parseArgs(tc.function?.arguments),
      }));

      return {
        content,
        toolCalls,
        usage: {
          inputTokens: data.usage?.prompt_tokens ?? 0,
          outputTokens: data.usage?.completion_tokens ?? 0,
        },
      };
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toOpenAIMessage(m: Message): any {
  if (m.role === "system" || m.role === "user") {
    return { role: m.role, content: m.content };
  }
  if (m.role === "assistant") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out: any = { role: "assistant", content: m.content || null };
    if (m.toolCalls?.length) {
      out.tool_calls = m.toolCalls.map(tc => ({
        id: tc.id,
        type: "function",
        function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) },
      }));
    }
    return out;
  }
  // role === "tool"
  return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
}

function parseArgs(raw: unknown): unknown {
  if (typeof raw !== "string") return raw ?? {};
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try { return JSON.parse(trimmed); } catch { return { _raw: trimmed }; }
}
