import {
  Connection,
  type Keypair,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import type { SolanaAgentKit } from "solana-agent-kit";
import type { UnsignedTx } from "./types.js";

// Try a legacy deserialize first; web3.js throws a specific message when the
// underlying message is versioned. Branch on that rather than guessing from
// raw bytes (the version byte sits behind the signatures array, not at offset
// 0, so a naive byte-peek misclassifies).
function deserializeAny(
  buf: Buffer,
): { kind: "legacy"; tx: Transaction } | { kind: "v0"; tx: VersionedTransaction } {
  try {
    return { kind: "legacy", tx: Transaction.from(buf) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("Versioned")) {
      return { kind: "v0", tx: VersionedTransaction.deserialize(buf) };
    }
    throw e;
  }
}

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
//
// Implementation note: the API bakes a `recentBlockhash` into the unsigned
// transaction, but it can lag behind whichever RPC we eventually broadcast to
// (especially api.devnet.solana.com). Refreshing the blockhash from the
// destination connection right before signing avoids "Blockhash not found"
// on simulation without resorting to skipPreflight.
export async function signAndSend(
  agent: SolanaAgentKit,
  unsigned: UnsignedTx,
  opts: BroadcastOptions = {},
): Promise<string> {
  const buffer = Buffer.from(unsigned.transactionBase64, "base64");
  const walletPubkey = agent.wallet.publicKey;
  const requiredSigners = unsigned.requiredSigners.map((s) => new PublicKey(s));
  ensureWalletIsRequired(walletPubkey, requiredSigners);

  const connection = pickConnection(agent, unsigned.sendTo, opts);

  // Refresh strategy depends on where we're broadcasting:
  //   - sendTo === "base":      api.devnet.solana.com replicas can lag the
  //                             blockhash MagicBlock baked in. Refresh from
  //                             our destination connection with "finalized"
  //                             so simulation has the hash.
  //   - sendTo === "ephemeral": the API-provided blockhash is already the
  //                             ER's, so reuse it. Refreshing here causes
  //                             account-permissions drift on legacy txs and
  //                             surfaces as InvalidWritableAccount.
  const refreshBlockhash = unsigned.sendTo === "base";

  const deser = deserializeAny(buffer);
  let serialized: Uint8Array;
  if (deser.kind === "v0") {
    const tx = deser.tx;
    if (refreshBlockhash) {
      const { blockhash } = await connection.getLatestBlockhash("finalized");
      tx.message.recentBlockhash = blockhash;
      tx.signatures = tx.signatures.map(() => new Uint8Array(64));
    }
    if (opts.extraSigners?.length) tx.sign(opts.extraSigners);
    const signed = await agent.wallet.signTransaction(tx);
    serialized = signed.serialize();
  } else {
    const tx = deser.tx;
    if (refreshBlockhash) {
      const { blockhash } = await connection.getLatestBlockhash("finalized");
      tx.recentBlockhash = blockhash;
      tx.feePayer = walletPubkey;
      tx.signatures = [];
    }
    if (opts.extraSigners?.length) tx.partialSign(...opts.extraSigners);
    const signed = await agent.wallet.signTransaction(tx);
    serialized = signed.serialize();
  }

  // ER blockhashes go stale fast and replicas occasionally lag — retry the
  // raw send a couple times if the destination reports "Blockhash not found".
  let sig = "";
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      sig = await connection.sendRawTransaction(serialized, {
        skipPreflight: opts.skipPreflight ?? true,
        preflightCommitment: "finalized",
        maxRetries: 5,
      });
      lastErr = undefined;
      break;
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (!msg.includes("Blockhash not found")) throw e;
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  if (lastErr) throw lastErr;

  await pollSignature(connection, sig, 30_000);
  return sig;
}

async function pollSignature(
  connection: Connection,
  signature: string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const statuses = await connection.getSignatureStatuses([signature]);
    const s = statuses.value[0];
    if (s) {
      if (s.err) {
        throw new Error(
          `Transaction ${signature} failed: ${JSON.stringify(s.err)}`,
        );
      }
      if (
        s.confirmationStatus === "confirmed" ||
        s.confirmationStatus === "finalized" ||
        s.confirmationStatus === "processed"
      ) {
        return;
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(
    `Transaction ${signature} not observed in ${timeoutMs}ms (likely network lag — check the explorer).`,
  );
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
