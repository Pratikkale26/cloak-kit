// Translate the plugin's Actions into OpenAI Chat Completions tool definitions.
// Reusing zod schemas from the plugin keeps wire format and LLM contract in sync.

import type { ChatCompletionTool } from "openai/resources/chat/completions";
import type { Action } from "solana-agent-kit";
import { allActions } from "solana-agent-kit-plugin-magicblock-private-payments";
import zodToJsonSchema from "./zod-to-json-schema.js";

export function actionsToOpenAITools(
  actions: Action[] = allActions,
): ChatCompletionTool[] {
  return actions.map((a) => ({
    type: "function",
    function: {
      name: a.name,
      description: a.description,
      parameters: zodToJsonSchema(a.schema) as Record<string, unknown>,
    },
  }));
}

export const tools = actionsToOpenAITools();
