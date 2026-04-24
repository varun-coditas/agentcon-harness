import Anthropic from "@anthropic-ai/sdk";
import { zodToJsonSchema } from "zod-to-json-schema";
import type { LLM, LLMResponse, Message, Tool, ToolCall } from "./types.js";

// Swap to taste. Opus 4.7 is stronger at agent loops but ~5x the price.
const DEFAULT_MODEL = "claude-sonnet-4-6";

/** Options for the Anthropic adapter. */
export interface AnthropicLLMOptions {
  apiKey?: string;
  model?: string;
  maxTokens?: number;
}

/**
 * Anthropic-backed LLM adapter.
 * Translates our neutral Message[] + Tool[] into the SDK's shapes and back.
 * This is the ONLY file in the harness that knows Anthropic exists.
 */
export function createAnthropicLLM(opts: AnthropicLLMOptions = {}): LLM {
  const client = new Anthropic({ apiKey: opts.apiKey ?? process.env.ANTHROPIC_API_KEY });
  const model = opts.model ?? DEFAULT_MODEL;
  const maxTokens = opts.maxTokens ?? 4096;

  return {
    async complete(messages: Message[], tools: Tool[]): Promise<LLMResponse> {
      const system = messages.find(m => m.role === "system")?.content ?? "";
      const conv = messages.filter(m => m.role !== "system");

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const anthropicMessages: any[] = [];
      for (const m of conv) {
        if (m.role === "user") {
          anthropicMessages.push({ role: "user", content: m.content });
        } else if (m.role === "assistant") {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const blocks: any[] = [];
          if (m.content) blocks.push({ type: "text", text: m.content });
          for (const tc of m.toolCalls ?? []) {
            blocks.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.args });
          }
          anthropicMessages.push({ role: "assistant", content: blocks });
        } else if (m.role === "tool") {
          anthropicMessages.push({
            role: "user",
            content: [{ type: "tool_result", tool_use_id: m.toolCallId!, content: m.content }],
          });
        }
      }

      const anthropicTools = tools.map(t => ({
        name: t.name,
        description: t.description,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        input_schema: zodToJsonSchema(t.schema, { target: "openApi3" }) as any,
      }));

      const res = await client.messages.create({
        model,
        max_tokens: maxTokens,
        system,
        messages: anthropicMessages,
        tools: anthropicTools.length ? anthropicTools : undefined,
      });

      let content = "";
      const toolCalls: ToolCall[] = [];
      for (const block of res.content) {
        if (block.type === "text") content += block.text;
        else if (block.type === "tool_use") {
          toolCalls.push({ id: block.id, name: block.name, args: block.input });
        }
      }

      return {
        content,
        toolCalls,
        usage: {
          inputTokens: res.usage.input_tokens,
          outputTokens: res.usage.output_tokens,
        },
      };
    },
  };
}
