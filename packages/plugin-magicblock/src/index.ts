// cloak-kit — Solana Agent Kit v2 plugin for MagicBlock Private Payments.
//
// Drop-in via:
//   import { MagicBlockPlugin } from "solana-agent-kit-plugin-magicblock-private-payments";
//   const agent = new SolanaAgentKit(wallet, RPC_URL, {}).use(MagicBlockPlugin);
//   await agent.methods.privateTransfer({ to, amount, mint });

import type { Plugin, SolanaAgentKit } from "solana-agent-kit";

import { allActions } from "./actions.js";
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

export const PLUGIN_NAME = "magicblock-private-payments";
export const PLUGIN_VERSION = "0.1.0";

export const MagicBlockPlugin = {
  name: PLUGIN_NAME,
  methods: {
    privateDeposit,
    privateTransfer,
    privateWithdraw,
    initializePrivateMint,
    getBalance,
    getPrivateBalance,
    isMintInitialized,
    payManyPrivately,
  },
  actions: allActions,
  initialize(_agent: SolanaAgentKit): void {
    // No-op for now. Reserved for future things like priming a session key,
    // pre-fetching the validator identity, or warming the auth token.
  },
} satisfies Plugin;

export default MagicBlockPlugin;

// Re-exports for advanced consumers building custom flows on top of the plugin.
export { PERClient, PERApiError } from "./client.js";
export { signAndSend } from "./sign-and-send.js";
export {
  USDC_MINT,
  type Cluster,
  type Visibility,
  type BalanceLocation,
  type UnsignedTx,
  type BalanceResponse,
  type IsMintInitializedResponse,
} from "./types.js";
export {
  privateDeposit,
  privateTransfer,
  privateWithdraw,
  initializePrivateMint,
  getBalance,
  getPrivateBalance,
  isMintInitialized,
  payManyPrivately,
} from "./tools.js";
export {
  privateDepositAction,
  privateTransferAction,
  privateWithdrawAction,
  initPrivateMintAction,
  balanceAction,
  privateBalanceAction,
  isMintInitializedAction,
  payManyPrivatelyAction,
  allActions,
} from "./actions.js";
