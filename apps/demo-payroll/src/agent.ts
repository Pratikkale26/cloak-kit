import { Keypair } from "@solana/web3.js";
import { readFileSync } from "node:fs";
import { KeypairWallet, SolanaAgentKit } from "solana-agent-kit";
import { MagicBlockPlugin } from "solana-agent-kit-plugin-magicblock-private-payments";

export interface AgentBundle {
  agent: ReturnType<typeof buildAgent>;
  orchestrator: Keypair;
}

export function buildAgent(): SolanaAgentKit & {
  methods: typeof MagicBlockPlugin.methods;
} {
  const rpc = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
  const orchPath =
    process.env.ORCHESTRATOR_KEYPAIR_PATH ?? "./keys/orchestrator.json";
  const secret = JSON.parse(readFileSync(orchPath, "utf-8")) as number[];
  const keypair = Keypair.fromSecretKey(Uint8Array.from(secret));
  const wallet = new KeypairWallet(keypair, rpc);

  const agent = new SolanaAgentKit(wallet, rpc, {}).use(MagicBlockPlugin);
  return agent;
}

export function loadOrchestratorKeypair(): Keypair {
  const orchPath =
    process.env.ORCHESTRATOR_KEYPAIR_PATH ?? "./keys/orchestrator.json";
  const secret = JSON.parse(readFileSync(orchPath, "utf-8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

export function loadWorkers(): Array<{ name: string; pubkey: string }> {
  const dir =
    process.env.WORKERS_KEYPAIR_DIR ?? "./keys/workers";
  const fs = require("node:fs") as typeof import("node:fs");
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .filter((f: string) => f.endsWith(".json"))
    .sort();
  return files.map((f: string) => {
    const name = f.replace(/\.json$/, "");
    const secret = JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf-8")) as number[];
    const kp = Keypair.fromSecretKey(Uint8Array.from(secret));
    return { name, pubkey: kp.publicKey.toBase58() };
  });
}
