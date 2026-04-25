import type { Action, SolanaAgentKit } from "solana-agent-kit";
import {
  BalanceQuerySchema,
  DepositSchema,
  InitMintSchema,
  IsMintInitializedQuerySchema,
  PayManyPrivatelySchema,
  TransferSchema,
  USDC_MINT,
  WithdrawSchema,
} from "./types.js";
import {
  getBalance,
  getPrivateBalance,
  initializePrivateMint,
  isMintInitialized,
  payManyPrivately,
  privateDeposit,
  privateTransfer,
  privateWithdraw,
} from "./tools.js";

// LLM-facing actions. Each one mirrors a tool but adds Action metadata so
// SendAI can hand them to LangChain / Vercel AI SDK / OpenAI tool callers.

export const privateDepositAction: Action = {
  name: "MAGICBLOCK_PRIVATE_DEPOSIT",
  similes: [
    "deposit into private rollup",
    "deposit to magicblock",
    "move funds into private balance",
    "fund the private wallet",
  ],
  description:
    "Deposit SPL tokens (USDC by default) from the agent's Solana wallet into a MagicBlock Private Ephemeral Rollup. The deposit transaction itself is public — subsequent transfers can then be made privately. Amount is in BASE units (1 USDC = 1_000_000).",
  examples: [
    [
      {
        input: { amount: 5_000_000 },
        output: {
          status: "success",
          signature: "5UfgJ5...",
          message: "Deposited 5 USDC into the private rollup",
        },
        explanation: "Top up the agent's private USDC balance by 5 USDC.",
      },
    ],
  ],
  schema: DepositSchema,
  handler: async (agent: SolanaAgentKit, input: Record<string, any>) => {
    const r = await privateDeposit(agent, {
      amount: input.amount,
      mint: input.mint ?? USDC_MINT.devnet,
      cluster: input.cluster,
      validator: input.validator,
    });
    return {
      status: "success",
      signature: r.signature,
      kind: r.tx.kind,
      sendTo: r.tx.sendTo,
    };
  },
};

export const privateTransferAction: Action = {
  name: "MAGICBLOCK_PRIVATE_TRANSFER",
  similes: [
    "send privately",
    "private transfer",
    "pay without revealing amount",
    "confidential payment",
    "transfer through magicblock",
  ],
  description:
    "Send SPL tokens to a recipient with private visibility through MagicBlock's PER. Outside observers cannot see the recipient or amount. Use `split` (1-15) to break the transfer into sub-transfers, and `minDelayMs`/`maxDelayMs` for timing obfuscation. Amount in base units.",
  examples: [
    [
      {
        input: {
          to: "8x2dR8Mpzuz2YqyZyZjUbYWKSWesBo5jMx2Q9Y86udVk",
          amount: 1_000_000,
          mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
        },
        output: {
          status: "success",
          signature: "4VfgJ5...",
          message: "Sent 1 USDC privately",
        },
        explanation: "Send 1 USDC privately to the recipient.",
      },
    ],
  ],
  schema: TransferSchema,
  handler: async (agent: SolanaAgentKit, input: Record<string, any>) => {
    const r = await privateTransfer(agent, {
      to: input.to,
      amount: input.amount,
      mint: input.mint,
      visibility: input.visibility ?? "private",
      fromBalance: input.fromBalance,
      toBalance: input.toBalance,
      cluster: input.cluster,
      validator: input.validator,
      memo: input.memo,
      minDelayMs: input.minDelayMs,
      maxDelayMs: input.maxDelayMs,
      split: input.split,
    });
    return {
      status: "success",
      signature: r.signature,
      to: input.to,
      amount: input.amount,
      visibility: input.visibility ?? "private",
    };
  },
};

export const privateWithdrawAction: Action = {
  name: "MAGICBLOCK_PRIVATE_WITHDRAW",
  similes: [
    "withdraw from private rollup",
    "exit private balance",
    "pull tokens back to solana",
  ],
  description:
    "Withdraw SPL tokens from the Private Ephemeral Rollup back to the agent's Solana wallet. Amount in base units.",
  examples: [
    [
      {
        input: {
          amount: 2_000_000,
          mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
        },
        output: { status: "success", signature: "3Vfg..." },
        explanation: "Withdraw 2 USDC from PER back to base layer.",
      },
    ],
  ],
  schema: WithdrawSchema,
  handler: async (agent: SolanaAgentKit, input: Record<string, any>) => {
    const r = await privateWithdraw(agent, {
      amount: input.amount,
      mint: input.mint ?? USDC_MINT.devnet,
      cluster: input.cluster,
      validator: input.validator,
      escrowIndex: input.escrowIndex,
    });
    return {
      status: "success",
      signature: r.signature,
      amount: input.amount,
    };
  },
};

export const initPrivateMintAction: Action = {
  name: "MAGICBLOCK_INIT_PRIVATE_MINT",
  similes: [
    "register mint with private rollup",
    "initialize transfer queue",
    "enable private payments for token",
  ],
  description:
    "One-time setup: initialize a validator-scoped transfer queue for an SPL mint so the rollup can route private transfers of that token. Idempotent — safe to call repeatedly.",
  examples: [
    [
      {
        input: { mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
        output: { status: "success", signature: "2Vfg...", transferQueue: "..." },
        explanation: "Enable private transfers for devnet USDC.",
      },
    ],
  ],
  schema: InitMintSchema,
  handler: async (agent: SolanaAgentKit, input: Record<string, any>) => {
    const r = await initializePrivateMint(agent, {
      mint: input.mint,
      cluster: input.cluster,
      validator: input.validator,
    });
    return {
      status: "success",
      signature: r.signature,
      transferQueue: r.transferQueue,
      rentPda: r.rentPda,
    };
  },
};

export const balanceAction: Action = {
  name: "MAGICBLOCK_BALANCE",
  similes: ["public token balance", "base layer balance", "solana balance"],
  description:
    "Query the agent's (or a specified address's) public SPL balance on the base Solana chain.",
  examples: [
    [
      {
        input: { mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
        output: { status: "success", balance: "10000000", location: "base" },
        explanation: "Get the agent's devnet USDC balance.",
      },
    ],
  ],
  schema: BalanceQuerySchema,
  handler: async (agent: SolanaAgentKit, input: Record<string, any>) => {
    const r = await getBalance(agent, {
      address: input.address,
      mint: input.mint,
      cluster: input.cluster,
    });
    return { status: "success", ...r };
  },
};

export const privateBalanceAction: Action = {
  name: "MAGICBLOCK_PRIVATE_BALANCE",
  similes: [
    "private balance",
    "rollup balance",
    "ephemeral balance",
    "shielded balance",
  ],
  description:
    "Query the agent's (or a specified address's) SPL balance inside the Private Ephemeral Rollup.",
  examples: [
    [
      {
        input: { mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
        output: {
          status: "success",
          balance: "5000000",
          location: "ephemeral",
        },
        explanation: "Get the agent's private USDC balance in the rollup.",
      },
    ],
  ],
  schema: BalanceQuerySchema,
  handler: async (agent: SolanaAgentKit, input: Record<string, any>) => {
    const r = await getPrivateBalance(agent, {
      address: input.address,
      mint: input.mint,
      cluster: input.cluster,
    });
    return { status: "success", ...r };
  },
};

export const isMintInitializedAction: Action = {
  name: "MAGICBLOCK_IS_MINT_INITIALIZED",
  similes: [
    "check if mint is registered",
    "transfer queue exists for token",
    "is private mint initialized",
  ],
  description:
    "Check whether a given SPL mint already has a validator-scoped transfer queue on the ephemeral RPC. Useful before calling MAGICBLOCK_INIT_PRIVATE_MINT.",
  examples: [
    [
      {
        input: { mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" },
        output: { status: "success", initialized: true, transferQueue: "..." },
        explanation: "Confirm devnet USDC is ready for private transfers.",
      },
    ],
  ],
  schema: IsMintInitializedQuerySchema,
  handler: async (agent: SolanaAgentKit, input: Record<string, any>) => {
    const r = await isMintInitialized(agent, {
      mint: input.mint,
      cluster: input.cluster,
      validator: input.validator,
    });
    return { status: "success", ...r };
  },
};

export const payManyPrivatelyAction: Action = {
  name: "MAGICBLOCK_PAY_MANY_PRIVATELY",
  similes: [
    "private payroll",
    "pay multiple recipients privately",
    "batch private payments",
    "settle agent payroll",
    "distribute funds confidentially",
  ],
  description:
    "Send SPL tokens to up to 50 recipients with private visibility in a single call. Auto-deposits the shortfall against current private balance with one public deposit, then issues N private transfers. The on-chain footprint is the deposit only — recipients and per-recipient amounts are not emitted publicly.",
  examples: [
    [
      {
        input: {
          mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
          payments: [
            { to: "8x2dR8Mp...", amount: 1_000_000, memo: "Worker A" },
            { to: "Bt9oNR5c...", amount: 2_500_000, memo: "Worker B" },
          ],
        },
        output: {
          status: "success",
          depositSignature: "5UfgJ5...",
          transfers: [
            { to: "8x2dR8Mp...", amount: "1000000", signature: "..." },
            { to: "Bt9oNR5c...", amount: "2500000", signature: "..." },
          ],
        },
        explanation:
          "Pay two workers a total of 3.5 USDC privately. Outside observers see only the 3.5 USDC deposit.",
      },
    ],
  ],
  schema: PayManyPrivatelySchema,
  handler: async (agent: SolanaAgentKit, input: Record<string, any>) => {
    const r = await payManyPrivately(agent, {
      mint: input.mint,
      payments: input.payments,
      cluster: input.cluster,
      autoDeposit: input.autoDeposit,
      minDelayMs: input.minDelayMs,
      maxDelayMs: input.maxDelayMs,
      split: input.split,
    });
    return { status: "success", ...r };
  },
};

export const allActions: Action[] = [
  privateDepositAction,
  privateTransferAction,
  privateWithdrawAction,
  initPrivateMintAction,
  balanceAction,
  privateBalanceAction,
  isMintInitializedAction,
  payManyPrivatelyAction,
];
