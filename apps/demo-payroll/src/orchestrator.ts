// Run an LLM tool-using loop over MagicBlock private-payment actions.
// The agent receives a natural-language instruction, the LLM picks tools,
// and we dispatch each tool call into the plugin.

import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import type { SolanaAgentKit, Action } from "solana-agent-kit";
import { allActions } from "solana-agent-kit-plugin-magicblock-private-payments";
import { buildClient, loadLLMConfig } from "./llm.js";
import { tools } from "./tools.js";

const SYSTEM_PROMPT = `You are an autonomous payroll agent for a Solana-native startup.

Your single goal: settle a contractor payment list privately using MagicBlock's
Private Ephemeral Rollups via the MAGICBLOCK_PAY_MANY_PRIVATELY tool.

Rules you must follow:
- Convert every USD amount to BASE units. The demo SPL mint has 6 decimals,
  so $1 = 1_000_000. Never pass dollar amounts directly.
- Always pass amounts as integer strings (no decimals, no commas).
- If the user lists hours and a rate, compute hours * rate first.
- Use a uniform memo like "Sprint N" for every payment. NEVER put recipient names or other identifiers in memos — Memo Program writes plaintext on base layer and would defeat the privacy of visibility=private.
- Prefer MAGICBLOCK_PAY_MANY_PRIVATELY over individual transfers.
- After payment succeeds, summarize what happened in plain English in a single short paragraph.`;

export async function runOrchestrator(
  agent: SolanaAgentKit,
  userInstruction: string,
  context: { mint: string; cluster?: "devnet" | "mainnet"; sprintNumber?: number },
): Promise<{ messages: ChatCompletionMessageParam[]; lastResult?: unknown }> {
  const cfg = loadLLMConfig();
  const client = buildClient(cfg);

  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "system",
      content: `Mint to use: ${context.mint}\nCluster: ${context.cluster ?? "devnet"}\nSprint: ${context.sprintNumber ?? 1}`,
    },
    { role: "user", content: userInstruction },
  ];

  let lastResult: unknown;

  for (let turn = 0; turn < 6; turn++) {
    const completion = await client.chat.completions.create({
      model: cfg.model,
      messages,
      tools: tools as ChatCompletionTool[],
      tool_choice: "auto",
    });

    const choice = completion.choices[0];
    if (!choice) throw new Error("LLM returned no choices");
    const msg = choice.message;
    messages.push(msg as ChatCompletionMessageParam);

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      break;
    }

    for (const call of msg.tool_calls) {
      if (call.type !== "function") continue;
      const action = findAction(call.function.name);
      if (!action) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            status: "error",
            message: `Unknown tool: ${call.function.name}`,
          }),
        });
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(call.function.arguments || "{}");
      } catch (e) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            status: "error",
            message: `Bad JSON: ${(e as Error).message}`,
          }),
        });
        continue;
      }

      try {
        const validated = action.schema.parse(parsed) as Record<string, unknown>;
        const result = await action.handler(agent, validated);
        lastResult = result;
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(result),
        });
      } catch (e) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            status: "error",
            message: e instanceof Error ? e.message : String(e),
          }),
        });
      }
    }
  }

  return { messages, lastResult };
}

function findAction(name: string): Action | undefined {
  return allActions.find((a) => a.name === name);
}
