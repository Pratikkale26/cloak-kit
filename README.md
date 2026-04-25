# cloak-kit

> Private payments plugin for Solana Agent Kit, powered by MagicBlock.

`cloak-kit` lets AI agents on Solana send and settle SPL-token payments **privately** through MagicBlock's Private Ephemeral Rollups (PERs). The plugin drops into [Solana Agent Kit v2](https://github.com/sendaifun/solana-agent-kit) so any agent built on top of it gains private deposits, transfers, withdrawals, and balance reads with five lines of setup.

```ts
import { SolanaAgentKit } from "solana-agent-kit";
import { MagicBlockPlugin } from "solana-agent-kit-plugin-magicblock-private-payments";

const agent = new SolanaAgentKit(privateKey, RPC_URL).use(MagicBlockPlugin);
await agent.methods.privateTransfer({ to, amount: 1_000_000, mint: USDC });
```

## Why this exists

When you give an AI agent a Solana wallet and tools, every action it takes is public. Competitors copy alpha trades, suppliers see your spend pattern, and agent-to-agent (A2A) flows leak who paid whom for what. MagicBlock's PERs run validators inside Intel TDX-backed Trusted Execution Environments — recipient breakdown and amounts of private transfers happen *inside* the TEE and are never emitted on-chain. An outside observer sees only that the agent deposited into the rollup, not who got paid or how much.

`cloak-kit` is the missing glue between MagicBlock's REST + MCP API and the Solana Agent Kit plugin contract. No equivalent integration existed at the time of writing.

## Showcase: Private Agent Payroll

A demo orchestrator agent receives a single instruction —
> *"Pay these 5 contractors their share for this sprint."*

— and executes a single public deposit followed by **N private transfers** through the PER. On-chain observers see the deposit; recipients and amounts are encrypted client-side. See [`apps/demo-payroll`](./apps/demo-payroll).

## Repository layout

```
cloak-kit/
├─ packages/
│  └─ plugin-magicblock/        # The Solana Agent Kit v2 plugin
└─ apps/
   └─ demo-payroll/             # Showcase: orchestrator pays N workers privately
```

## Status

Built for **MagicBlock Solana Blitz v4** (Apr 24–26, 2026). Devnet-only at submission time.

## License

MIT — see [LICENSE](./LICENSE).
