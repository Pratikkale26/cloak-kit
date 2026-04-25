import type { SolanaAgentKit } from "solana-agent-kit";
import { PERClient } from "./client.js";
import type {
  BalanceResponse,
  Cluster,
  IsMintInitializedResponse,
  UnsignedTx,
} from "./types.js";
import { signAndSend } from "./sign-and-send.js";

// Single client instance shared across method calls.
// Cluster is left unset here so per-call overrides win; callers typically pass
// the cluster from env once and let the plugin propagate it.
let cachedClient: PERClient | undefined;
let cachedClientBaseUrl: string | undefined;

function getClient(baseUrl?: string): PERClient {
  const url = baseUrl ?? process.env.MAGICBLOCK_PAYMENTS_BASE_URL;
  if (!cachedClient || cachedClientBaseUrl !== url) {
    cachedClient = new PERClient({ baseUrl: url });
    cachedClientBaseUrl = url;
  }
  return cachedClient;
}

function clusterFromEnv(): Cluster | undefined {
  const env = process.env.SOLANA_CLUSTER ?? process.env.MAGICBLOCK_CLUSTER;
  if (env === "mainnet" || env === "devnet") return env;
  return env || undefined;
}

function ephemeralRpcFromEnv(): string | undefined {
  return process.env.MAGICBLOCK_EPHEMERAL_RPC_URL;
}

// ---- Raw tools (callable as agent.methods.X) ----

export async function privateDeposit(
  agent: SolanaAgentKit,
  input: {
    amount: number | string;
    mint?: string;
    cluster?: Cluster;
    validator?: string;
  },
): Promise<{ signature: string; tx: UnsignedTx }> {
  const cluster = input.cluster ?? clusterFromEnv();
  const tx = await getClient().deposit({
    owner: agent.wallet.publicKey.toBase58(),
    amount: input.amount,
    mint: input.mint,
    cluster,
    validator: input.validator,
  });
  const signature = await signAndSend(agent, tx, {
    cluster: normalizeCluster(cluster),
    ephemeralRpcUrl: ephemeralRpcFromEnv(),
  });
  return { signature, tx };
}

export async function privateTransfer(
  agent: SolanaAgentKit,
  input: {
    to: string;
    amount: number | string;
    mint: string;
    visibility?: "public" | "private";
    fromBalance?: "base" | "ephemeral";
    toBalance?: "base" | "ephemeral";
    cluster?: Cluster;
    validator?: string;
    memo?: string;
    minDelayMs?: string;
    maxDelayMs?: string;
    split?: number;
  },
): Promise<{ signature: string; tx: UnsignedTx }> {
  const cluster = input.cluster ?? clusterFromEnv();
  const tx = await getClient().transfer({
    from: agent.wallet.publicKey.toBase58(),
    to: input.to,
    mint: input.mint,
    amount: input.amount,
    visibility: input.visibility ?? "private",
    fromBalance: input.fromBalance ?? "base",
    toBalance: input.toBalance ?? "base",
    cluster,
    validator: input.validator,
    memo: input.memo,
    minDelayMs: input.minDelayMs,
    maxDelayMs: input.maxDelayMs,
    split: input.split,
  });
  const signature = await signAndSend(agent, tx, {
    cluster: normalizeCluster(cluster),
    ephemeralRpcUrl: ephemeralRpcFromEnv(),
  });
  return { signature, tx };
}

export async function privateWithdraw(
  agent: SolanaAgentKit,
  input: {
    amount: number | string;
    mint: string;
    cluster?: Cluster;
    validator?: string;
    escrowIndex?: number;
  },
): Promise<{ signature: string; tx: UnsignedTx }> {
  const cluster = input.cluster ?? clusterFromEnv();
  const tx = await getClient().withdraw({
    owner: agent.wallet.publicKey.toBase58(),
    amount: input.amount,
    mint: input.mint,
    cluster,
    validator: input.validator,
    escrowIndex: input.escrowIndex,
  });
  const signature = await signAndSend(agent, tx, {
    cluster: normalizeCluster(cluster),
    ephemeralRpcUrl: ephemeralRpcFromEnv(),
  });
  return { signature, tx };
}

export async function initializePrivateMint(
  agent: SolanaAgentKit,
  input: { mint: string; cluster?: Cluster; validator?: string },
): Promise<{ signature: string; transferQueue?: string; rentPda?: string }> {
  const cluster = input.cluster ?? clusterFromEnv();
  const tx = await getClient().initializeMint({
    payer: agent.wallet.publicKey.toBase58(),
    mint: input.mint,
    cluster,
    validator: input.validator,
  });
  const signature = await signAndSend(agent, tx, {
    cluster: normalizeCluster(cluster),
    ephemeralRpcUrl: ephemeralRpcFromEnv(),
  });
  return { signature, transferQueue: tx.transferQueue, rentPda: tx.rentPda };
}

export async function getBalance(
  agent: SolanaAgentKit,
  input: { mint: string; address?: string; cluster?: Cluster },
): Promise<BalanceResponse> {
  return getClient().balance({
    address: input.address ?? agent.wallet.publicKey.toBase58(),
    mint: input.mint,
    cluster: input.cluster ?? clusterFromEnv(),
  });
}

export async function getPrivateBalance(
  agent: SolanaAgentKit,
  input: { mint: string; address?: string; cluster?: Cluster },
): Promise<BalanceResponse> {
  return getClient().privateBalance({
    address: input.address ?? agent.wallet.publicKey.toBase58(),
    mint: input.mint,
    cluster: input.cluster ?? clusterFromEnv(),
  });
}

export async function isMintInitialized(
  _agent: SolanaAgentKit,
  input: { mint: string; cluster?: Cluster; validator?: string },
): Promise<IsMintInitializedResponse> {
  return getClient().isMintInitialized({
    mint: input.mint,
    cluster: input.cluster ?? clusterFromEnv(),
    validator: input.validator,
  });
}

// ---- Higher-level helper: pay N recipients privately in a single call ----
//
// Computes the shortfall against the agent's current private balance and tops
// it up with a single public deposit before issuing N private transfers. This
// is the primary surface the demo agent calls — `pay these N workers` becomes
// one tool call, not eleven.
export async function payManyPrivately(
  agent: SolanaAgentKit,
  input: {
    mint: string;
    payments: Array<{ to: string; amount: number | string; memo?: string }>;
    cluster?: Cluster;
    autoDeposit?: boolean;
    minDelayMs?: string;
    maxDelayMs?: string;
    split?: number;
  },
): Promise<{
  depositSignature?: string;
  transfers: Array<{ to: string; amount: string; signature: string }>;
}> {
  const cluster = input.cluster ?? clusterFromEnv();
  const total = input.payments.reduce(
    (acc, p) => acc + BigInt(p.amount),
    0n,
  );

  let depositSignature: string | undefined;
  if (input.autoDeposit ?? true) {
    // The private-balance endpoint requires a TEE-issued auth token (out of
    // scope for v0.1). We deposit the full total unconditionally instead.
    // Future: drop this once getAuthToken() flow is wired through the plugin
    // and we can read existing private balance to avoid over-depositing.
    const deposit = await privateDeposit(agent, {
      amount: total.toString(),
      mint: input.mint,
      cluster,
    });
    depositSignature = deposit.signature;
  }

  // Privacy comes from `visibility: "private"`: the API routes the transfer
  // through the TEE-backed validator program. We keep from/to on the base
  // chain because that's the well-supported broadcast path in the current
  // public devnet — sourcing from ephemeral state would require the per-
  // validator ER endpoint to accept a tx with the API's blockhash, which
  // races against ER's sub-second block height advance.
  const transfers: Array<{ to: string; amount: string; signature: string }> =
    [];
  for (const p of input.payments) {
    const r = await privateTransfer(agent, {
      to: p.to,
      amount: p.amount,
      mint: input.mint,
      visibility: "private",
      fromBalance: "base",
      toBalance: "base",
      cluster,
      memo: p.memo,
      minDelayMs: input.minDelayMs,
      maxDelayMs: input.maxDelayMs,
      split: input.split,
    });
    transfers.push({
      to: p.to,
      amount: String(p.amount),
      signature: r.signature,
    });
  }

  return { depositSignature, transfers };
}

function normalizeCluster(c: Cluster | undefined): "devnet" | "mainnet" {
  if (c === "mainnet") return "mainnet";
  return "devnet";
}
