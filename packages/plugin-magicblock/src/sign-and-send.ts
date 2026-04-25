import {
  Connection,
  type Keypair,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import type { SolanaAgentKit } from "solana-agent-kit";
import type { UnsignedTx } from "./types.js";

// MagicBlock devnet ephemeral RPCs (TEE-backed). Used when an unsigned tx
// has sendTo === "ephemeral" so we broadcast to the right surface.
const DEFAULT_EPHEMERAL_RPC = {
  devnet: "https://devnet-tee.magicblock.app",
  mainnet: "https://mainnet-tee.magicblock.app",
} as const;

export interface BroadcastOptions {
  /** Override the ephemeral RPC URL used for sendTo === "ephemeral" txs. */
  ephemeralRpcUrl?: string;
  /** Cluster of the base layer connection — picks a sensible ephemeral default. */
  cluster?: "devnet" | "mainnet";
  /** Extra signers other than the agent wallet (e.g. ephemeral session keys). */
  extraSigners?: Keypair[];
  /** Skip preflight when sending. Recommended for ER traffic. */
  skipPreflight?: boolean;
}

// Deserialize a base64 legacy tx returned by the Private Payments API,
// have the agent's wallet sign it, then broadcast to the chain indicated by
// `sendTo`. Returns the on-chain signature.
export async function signAndSend(
  agent: SolanaAgentKit,
  unsigned: UnsignedTx,
  opts: BroadcastOptions = {},
): Promise<string> {
  const buffer = Buffer.from(unsigned.transactionBase64, "base64");

  // We accept "legacy" today; if MagicBlock starts returning v0 we'll branch.
  const tx = Transaction.from(buffer);

  const walletPubkey = agent.wallet.publicKey;
  const requiredSigners = unsigned.requiredSigners.map((s) => new PublicKey(s));
  ensureWalletIsRequired(walletPubkey, requiredSigners);

  // Pre-sign with any extra signers (they must be Keypairs).
  if (opts.extraSigners?.length) {
    tx.partialSign(...opts.extraSigners);
  }

  // The agent wallet signs last so it picks up the partial sigs above.
  const signed = await agent.wallet.signTransaction(tx);

  const connection = pickConnection(agent, unsigned.sendTo, opts);
  const sig = await connection.sendRawTransaction(signed.serialize(), {
    skipPreflight: opts.skipPreflight ?? unsigned.sendTo === "ephemeral",
    maxRetries: 3,
  });

  // Confirm using the API-provided lastValidBlockHeight to avoid a second roundtrip.
  await connection.confirmTransaction(
    {
      signature: sig,
      blockhash: unsigned.recentBlockhash,
      lastValidBlockHeight: unsigned.lastValidBlockHeight,
    },
    "confirmed",
  );

  return sig;
}

// Choose the right connection for broadcasting:
//   - sendTo === "base"     → agent.connection (base layer)
//   - sendTo === "ephemeral" → MagicBlock ER endpoint
function pickConnection(
  agent: SolanaAgentKit,
  sendTo: UnsignedTx["sendTo"],
  opts: BroadcastOptions,
): Connection {
  if (sendTo === "base") return agent.connection;
  const url =
    opts.ephemeralRpcUrl ??
    DEFAULT_EPHEMERAL_RPC[opts.cluster ?? "devnet"];
  return new Connection(url, "confirmed");
}

function ensureWalletIsRequired(
  walletPubkey: PublicKey,
  required: PublicKey[],
): void {
  if (required.length === 0) return;
  const found = required.some((p) => p.equals(walletPubkey));
  if (!found) {
    throw new Error(
      `Agent wallet ${walletPubkey.toBase58()} is not in requiredSigners ` +
        `[${required.map((p) => p.toBase58()).join(", ")}]. The plugin only ` +
        `signs on behalf of the agent — supply extraSigners for any others.`,
    );
  }
}

// Re-export for downstream consumers building custom flows.
export { VersionedTransaction };
