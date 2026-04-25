// Pretty-print the dual view: what an outside observer sees on-chain vs.
// what actually happened inside the rollup.

import chalk from "chalk";

export interface PayrollResult {
  depositSignature?: string;
  transfers: Array<{ to: string; amount: string; signature: string }>;
}

export function printDualView(
  mint: string,
  result: PayrollResult,
  workers: Array<{ name: string; pubkey: string }>,
): void {
  const decimals = 6;
  const fmt = (raw: string): string => {
    const n = Number(raw);
    return (n / 10 ** decimals).toFixed(decimals).replace(/0+$/, "0").replace(/\.$/, ".0");
  };
  const nameOf = (pk: string): string =>
    workers.find((w) => w.pubkey === pk)?.name ?? "unknown";
  const total = result.transfers.reduce((acc, t) => acc + Number(t.amount), 0);

  console.log("\n" + chalk.bgRed.white.bold(" PUBLIC VIEW ") + chalk.dim("  what outside observers see on-chain"));
  if (result.depositSignature) {
    console.log(`  ${chalk.green("✔")} deposit ${chalk.bold(fmt(String(total)))} of ${chalk.cyan(mint.slice(0, 8) + "…")} into PER`);
    console.log(`     sig: ${chalk.dim(result.depositSignature)}`);
  } else {
    console.log(chalk.dim(`  (no deposit — orchestrator already had sufficient private balance)`));
  }
  console.log(`  ${chalk.red("✘")} ${chalk.dim(`recipients, per-recipient amounts, memos: not on-chain`)}`);

  console.log("\n" + chalk.bgGreen.black.bold(" PRIVATE VIEW ") + chalk.dim("  what the orchestrator + rollup actually settled"));
  for (const t of result.transfers) {
    const name = nameOf(t.to);
    console.log(
      `  ${chalk.green("→")} ${chalk.bold(name.padEnd(8))} ${chalk.cyan(t.to.slice(0, 8) + "…")}` +
        `  ${chalk.yellow(fmt(t.amount).padStart(10))}`,
    );
  }
  console.log(chalk.dim(`  total: ${fmt(String(total))} across ${result.transfers.length} private transfers`));
  console.log("");
}
