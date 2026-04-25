// One-shot devnet setup for the demo:
//   1. Airdrop 2 SOL to orchestrator (retries on rate-limit)
//   2. Create a fresh 6-decimal SPL mint owned by the orchestrator
//   3. Mint 100 tokens to the orchestrator's ATA
//   4. Register the mint with MagicBlock PER (initialize-mint)
//   5. Print env hints to drop into .env.local
//
//   bun run setup

import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
} from "@solana/web3.js";
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { readFileSync, writeFileSync } from "node:fs";
import "dotenv/config";
import {
  PERClient,
  signAndSend,
} from "solana-agent-kit-plugin-magicblock-private-payments";
import { SolanaAgentKit } from "solana-agent-kit";
import { KeypairWallet } from "solana-agent-kit";

const RPC =
  process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const cluster = (process.env.SOLANA_CLUSTER ?? "devnet") as "devnet" | "mainnet";
const ORCH_PATH =
  process.env.ORCHESTRATOR_KEYPAIR_PATH ?? "./keys/orchestrator.json";

const connection = new Connection(RPC, "confirmed");

function loadKeypair(path: string): Keypair {
  const raw = JSON.parse(readFileSync(path, "utf-8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

async function ensureFunded(kp: Keypair, sol: number): Promise<void> {
  const have = await connection.getBalance(kp.publicKey);
  // Treat "has at least half the requested amount" as already funded to
  // tolerate fees burned by previous setup runs.
  if (have >= (sol * LAMPORTS_PER_SOL) / 2) {
    console.log(`  funded: ${kp.publicKey.toBase58()} has ${have / LAMPORTS_PER_SOL} SOL`);
    return;
  }
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const sig = await connection.requestAirdrop(kp.publicKey, sol * LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig, "confirmed");
      console.log(`  airdropped ${sol} SOL → ${kp.publicKey.toBase58()}`);
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`  airdrop attempt ${attempt}/5 failed: ${msg}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw new Error(
    `Could not airdrop SOL to ${kp.publicKey.toBase58()}. ` +
      `Top up manually with: solana airdrop 2 ${kp.publicKey.toBase58()} --url ${RPC}`,
  );
}

async function main(): Promise<void> {
  console.log(`RPC: ${RPC}`);
  console.log(`Cluster: ${cluster}`);

  const orchestrator = loadKeypair(ORCH_PATH);
  console.log(`Orchestrator: ${orchestrator.publicKey.toBase58()}`);

  console.log(`\n[1/4] Funding orchestrator with devnet SOL ...`);
  await ensureFunded(orchestrator, 2);

  console.log(`\n[2/4] Creating fresh 6-decimal SPL mint ...`);
  const mint = await createMint(
    connection,
    orchestrator,
    orchestrator.publicKey,
    null,
    6,
  );
  console.log(`  mint: ${mint.toBase58()}`);

  const ata = await getOrCreateAssociatedTokenAccount(
    connection,
    orchestrator,
    mint,
    orchestrator.publicKey,
  );
  console.log(`  orchestrator ATA: ${ata.address.toBase58()}`);

  console.log(`\n[3/4] Minting 100 tokens to orchestrator ...`);
  await mintTo(
    connection,
    orchestrator,
    mint,
    ata.address,
    orchestrator,
    100_000_000,
  );
  console.log(`  minted 100.000000 demo tokens`);

  console.log(`\n[4/4] Registering mint with MagicBlock PER ...`);
  const wallet = new KeypairWallet(orchestrator, RPC);
  const agent = new SolanaAgentKit(wallet, RPC, {});
  const client = new PERClient({
    baseUrl: process.env.MAGICBLOCK_PAYMENTS_BASE_URL,
  });

  const status = await client.isMintInitialized({ mint: mint.toBase58(), cluster });
  if (status.initialized) {
    console.log(`  already initialized: queue ${status.transferQueue}`);
  } else {
    const initTx = await client.initializeMint({
      payer: orchestrator.publicKey.toBase58(),
      mint: mint.toBase58(),
      cluster,
    });
    const sig = await signAndSend(agent, initTx, { cluster });
    console.log(`  init-mint signature: ${sig}`);
    console.log(`  transferQueue:        ${initTx.transferQueue}`);
  }

  const state = {
    mint: mint.toBase58(),
    orchestrator: orchestrator.publicKey.toBase58(),
    cluster,
    rpc: RPC,
    createdAt: new Date().toISOString(),
  };
  writeFileSync("keys/demo-state.json", JSON.stringify(state, null, 2));
  console.log(`\nWrote keys/demo-state.json — picked up automatically by \`bun run start\`.`);
  console.log(`Done.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
