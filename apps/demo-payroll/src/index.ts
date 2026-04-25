// Demo CLI:
//   bun run start                                   # uses default sprint prompt
//   bun run start "<your own prompt>"
//   bun run start --no-llm                          # bypass LLM, run hardcoded payroll
//
// Reads keys from ./keys/, mint from $DEMO_MINT (set by setup.ts), and prints
// a public-vs-private view of the on-chain footprint at the end.

import "dotenv/config";
import chalk from "chalk";
import { payManyPrivately } from "solana-agent-kit-plugin-magicblock-private-payments";
import { buildAgent, loadWorkers } from "./agent.js";
import { runOrchestrator } from "./orchestrator.js";
import { printDualView, type PayrollResult } from "./viewer.js";

const DEFAULT_PROMPT = `Sprint 7 just shipped. Pay the contractors their share:
- alice: 40 hours at $50/hr
- bob:   32 hours at $50/hr
- carol: 45 hours at $40/hr
- dave:  20 hours at $60/hr
- eve:   16 hours at $75/hr

Use private transfers. Memo each payment "Sprint 7 — <name>".`;

function parseArgs(): { prompt: string; useLLM: boolean } {
  const args = process.argv.slice(2);
  const useLLM = !args.includes("--no-llm");
  const prompt =
    args.filter((a) => !a.startsWith("--")).join(" ") || DEFAULT_PROMPT;
  return { prompt, useLLM };
}

function loadDemoState(): { mint: string; cluster: "devnet" | "mainnet" } | undefined {
  const fs = require("node:fs") as typeof import("node:fs");
  if (!fs.existsSync("keys/demo-state.json")) return undefined;
  const s = JSON.parse(fs.readFileSync("keys/demo-state.json", "utf-8")) as {
    mint: string;
    cluster: "devnet" | "mainnet";
  };
  return s;
}

async function main(): Promise<void> {
  const state = loadDemoState();
  const mint = process.env.DEMO_MINT ?? state?.mint;
  if (!mint) {
    console.error(chalk.red("No mint found. Run `bun run setup` first (writes keys/demo-state.json)."));
    process.exit(1);
  }

  const { prompt, useLLM } = parseArgs();
  const cluster = (process.env.SOLANA_CLUSTER ?? "devnet") as "devnet" | "mainnet";

  console.log(chalk.bold("cloak-kit demo: private agent payroll\n"));
  console.log(chalk.dim(`mint     : ${mint}`));
  console.log(chalk.dim(`cluster  : ${cluster}`));
  console.log(chalk.dim(`mode     : ${useLLM ? "LLM-driven" : "deterministic (--no-llm)"}\n`));

  const agent = buildAgent();
  const workers = loadWorkers();
  if (workers.length === 0) {
    console.error(chalk.red("No workers found. Run `bun run keygen` first."));
    process.exit(1);
  }

  let result: PayrollResult;

  if (useLLM) {
    console.log(chalk.bold("agent prompt:"));
    console.log(chalk.dim("  " + prompt.split("\n").join("\n  ")) + "\n");

    const { lastResult } = await runOrchestrator(agent, prompt, {
      mint,
      cluster,
      sprintNumber: 7,
    });
    result = lastResult as PayrollResult;
  } else {
    // Hardcoded payroll for deterministic demo runs. Amounts in base units
    // (6 decimals): 1.0 = 1_000_000. Total = 18.0 of demo token.
    //
    // Memos are deliberately uniform ("Sprint 7") rather than per-worker.
    // The Memo Program writes plaintext UTF-8 on base layer — anything you
    // put there is fully public, even on a private transfer. Per-recipient
    // labels would defeat the privacy of `visibility: "private"` (which
    // does obscure recipient pubkey and amount, but not memos).
    const payments = [
      { to: workers[0]!.pubkey, amount: 5_000_000, memo: "Sprint 7" },
      { to: workers[1]!.pubkey, amount: 4_000_000, memo: "Sprint 7" },
      { to: workers[2]!.pubkey, amount: 3_500_000, memo: "Sprint 7" },
      { to: workers[3]!.pubkey, amount: 3_000_000, memo: "Sprint 7" },
      { to: workers[4]!.pubkey, amount: 2_500_000, memo: "Sprint 7" },
    ];
    result = await payManyPrivately(agent, {
      mint,
      payments,
      cluster,
      autoDeposit: true,
    });
  }

  printDualView(mint, result, workers);
}

main().catch((e) => {
  console.error(chalk.red("Demo failed:"), e);
  process.exit(1);
});
