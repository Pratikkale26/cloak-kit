import { z } from "zod";

// MagicBlock cluster identifier. Accepts the named clusters or a custom RPC URL.
export type Cluster = "mainnet" | "devnet" | (string & {});

export type Visibility = "public" | "private";
export type BalanceLocation = "base" | "ephemeral";

// Shape returned by every transaction-building endpoint on payments.magicblock.app.
// Source: https://docs.magicblock.gg/pages/private-ephemeral-rollups-pers/api-reference/per/introduction
export interface UnsignedTx {
  kind: "deposit" | "transfer" | "withdraw" | "initializeMint";
  version: "legacy";
  transactionBase64: string;
  sendTo: BalanceLocation;
  recentBlockhash: string;
  lastValidBlockHeight: number;
  instructionCount: number;
  requiredSigners: string[];
  validator?: string;
  // initializeMint extends the standard response with these:
  transferQueue?: string;
  rentPda?: string;
}

export interface BalanceResponse {
  address: string;
  mint: string;
  ata: string;
  location: BalanceLocation;
  balance: string;
}

export interface IsMintInitializedResponse {
  mint: string;
  validator: string;
  transferQueue: string;
  initialized: boolean;
}

// API error envelopes (400 build/query, 422 validation).
export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    issues?: Array<{ code: string; message: string; path: string[] }>;
  };
}

// Default mints — useful when the caller omits `mint` in plugin calls.
export const USDC_MINT = {
  mainnet: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  devnet: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
} as const;

// Zod schemas re-used by both raw tools and LLM-facing Actions.

const pubkey = z
  .string()
  .min(32, "Solana addresses must be at least 32 chars")
  .max(44, "Solana addresses must be at most 44 chars");

const amount = z
  .union([z.number().int().positive(), z.string().regex(/^[1-9]\d*$/)])
  .describe(
    "Amount in BASE units (e.g. 1 USDC = 1_000_000 because USDC has 6 decimals). Pass either a positive integer or a numeric string for u64-safe values.",
  );

const cluster = z
  .union([z.literal("mainnet"), z.literal("devnet"), z.string().url()])
  .optional();

export const DepositSchema = z.object({
  amount,
  mint: pubkey.optional(),
  cluster,
  validator: pubkey.optional(),
});

export const TransferSchema = z.object({
  to: pubkey,
  amount,
  mint: pubkey,
  visibility: z.enum(["public", "private"]).default("private"),
  fromBalance: z.enum(["base", "ephemeral"]).default("base"),
  toBalance: z.enum(["base", "ephemeral"]).default("base"),
  cluster,
  validator: pubkey.optional(),
  memo: z.string().max(566).optional(),
  // Private-only timing/obfuscation knobs:
  minDelayMs: z.string().regex(/^\d+$/).optional(),
  maxDelayMs: z.string().regex(/^\d+$/).optional(),
  split: z.number().int().min(1).max(15).optional(),
});

export const WithdrawSchema = z.object({
  amount,
  mint: pubkey.optional(),
  cluster,
  validator: pubkey.optional(),
  escrowIndex: z.number().int().nonnegative().optional(),
});

export const InitMintSchema = z.object({
  mint: pubkey,
  cluster,
  validator: pubkey.optional(),
});

export const BalanceQuerySchema = z.object({
  address: pubkey.optional().describe("Defaults to the agent's wallet."),
  mint: pubkey,
  cluster,
});

export const IsMintInitializedQuerySchema = z.object({
  mint: pubkey,
  cluster,
  validator: pubkey.optional(),
});

export const PayManyPrivatelySchema = z.object({
  mint: pubkey,
  payments: z
    .array(
      z.object({
        to: pubkey,
        amount,
        memo: z.string().max(566).optional(),
      }),
    )
    .min(1)
    .max(50),
  cluster,
  // If true (default), auto-deposits the shortfall before issuing transfers.
  autoDeposit: z.boolean().default(true),
  // Privacy knobs applied uniformly to every transfer.
  minDelayMs: z.string().regex(/^\d+$/).optional(),
  maxDelayMs: z.string().regex(/^\d+$/).optional(),
  split: z.number().int().min(1).max(15).optional(),
});
