# cloak-kit

> Private payments plugin for Solana Agent Kit, powered by MagicBlock Private Ephemeral Rollups.

[![Built for MagicBlock Solana Blitz v4](https://img.shields.io/badge/built%20for-Solana%20Blitz%20v4-9945FF)](https://hackathon.magicblock.app)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

`cloak-kit` lets AI agents on Solana settle SPL-token payments through MagicBlock's TEE-backed Private Ephemeral Rollups (PERs). The plugin drops into [Solana Agent Kit v2](https://github.com/sendaifun/solana-agent-kit) so any agent built on it gains private deposits, transfers, withdrawals, and balance reads with five lines of setup.

```ts
import { SolanaAgentKit, KeypairWallet } from "solana-agent-kit";
import { MagicBlockPlugin } from "solana-agent-kit-plugin-magicblock-private-payments";

const wallet = new KeypairWallet(keypair, RPC_URL);
const agent = new SolanaAgentKit(wallet, RPC_URL, {}).use(MagicBlockPlugin);

// Pay 5 contractors privately in one shot:
await agent.actions
  .find((a) => a.name === "MAGICBLOCK_PAY_MANY_PRIVATELY")!
  .handler(agent, {
    mint: USDC_DEVNET,
    payments: [
      { to: alicePubkey, amount: 5_000_000, memo: "Sprint 7 — alice" },
      { to: bobPubkey,   amount: 4_000_000, memo: "Sprint 7 — bob" },
      // ...
    ],
  });
```

## Why this exists

When you give an AI agent a Solana wallet and tools, **every action it takes is public.** Competitors copy alpha trades. Suppliers see your spend pattern. Agent-to-agent (A2A) flows leak who paid whom for what.

MagicBlock's PER runs validators inside Intel TDX-backed Trusted Execution Environments. Recipient breakdown and per-recipient amounts of private transfers settle inside the rollup — observers see only that the agent moved a lump sum into the rollup, not who got how much.

`cloak-kit` is the missing glue between MagicBlock's REST + MCP surface and the Solana Agent Kit plugin contract. **No equivalent integration existed at the time of writing** — verified against the SendAI v2 plugin registry and MagicBlock's own demo apps.

## Showcase: Private Agent Payroll

[`apps/demo-payroll`](./apps/demo-payroll) ships the headline use case.

An orchestrator agent receives a single natural-language instruction:
> *"Sprint 7 just shipped. Pay alice 40h × $50, bob 32h × $50, carol 45h × $40, dave 20h × $60, eve 16h × $75. Use private transfers."*

The LLM does the arithmetic, picks `MAGICBLOCK_PAY_MANY_PRIVATELY` from the agent's tool list, and the plugin executes:

1. **One public deposit** consolidates the total into the PER's vault.
2. **N private transfers** route the per-recipient breakdown through the TEE-backed validator program. Each worker's share materializes inside the rollup; observers see only signatures, not who-paid-whom.
3. (Production) Each worker calls `MAGICBLOCK_PRIVATE_WITHDRAW` on their own schedule to surface their share back to base — independent timings make the payout pattern unobservable per worker.

The demo's CLI prints the dual view side-by-side:

```
 PUBLIC VIEW   what outside observers see on-chain
  ✔ deposit 18.0 of FJtcNf8r… into PER
     sig: 4p6gRS6r…
  ✘ recipients, per-recipient amounts, memos: not on-chain

 PRIVATE VIEW   what the orchestrator + rollup actually settled
  → alice    7FGgWAvU…   5.0
  → bob      DZVMNBWB…   4.0
  → carol    59L7DG49…   3.50
  → dave     GuBc88hX…   3.0
  → eve      AwvFCQK3…   2.50
  total: 18.0 across 5 private transfers
```

## Architecture

```
┌────────────┐  natural-language  ┌────────────┐  agent.actions[]   ┌─────────────┐
│ User input ├──── instruction ──►│   LLM via  ├──── tool calls ───►│   Solana    │
│            │                    │ TokenRouter│                    │  Agent Kit  │
└────────────┘                    └────────────┘                    └──────┬──────┘
                                                                            │
                              cloak-kit                                     │
                              ┌─────────────────────────────────────────────┴──┐
                              │  MagicBlockPlugin                              │
                              │   ├─ tools.ts       (raw functions)            │
                              │   ├─ actions.ts     (LLM-facing tool defs)     │
                              │   ├─ client.ts      (REST → unsigned tx)       │
                              │   └─ sign-and-send  (sign + broadcast)         │
                              └────────────────────┬───────────────────────────┘
                                                   │ HTTPS
                                                   ▼
                            payments.magicblock.app  ──▶  TEE validator (Intel TDX)
```

## Plugin actions (8)

| Action | What it does |
|---|---|
| `MAGICBLOCK_PRIVATE_DEPOSIT` | Move SPL tokens from base → PER vault. Public on-chain. |
| `MAGICBLOCK_PRIVATE_TRANSFER` | Send SPL with `visibility: "private"`. Routes through TEE. Optional `split` (1-15) and `min/maxDelayMs` for timing obfuscation. |
| `MAGICBLOCK_PRIVATE_WITHDRAW` | Move SPL from PER vault → base. Used by recipients to materialize their share. |
| `MAGICBLOCK_PAY_MANY_PRIVATELY` | High-level: 1 deposit + N private transfers, up to 50 recipients per call. |
| `MAGICBLOCK_INIT_PRIVATE_MINT` | One-time: register an SPL mint with PER (creates the validator-scoped transfer queue). |
| `MAGICBLOCK_BALANCE` | Public base-chain SPL balance. |
| `MAGICBLOCK_PRIVATE_BALANCE` | Ephemeral-rollup SPL balance. *(requires TEE auth token — see [Roadmap](#roadmap))* |
| `MAGICBLOCK_IS_MINT_INITIALIZED` | Check whether a mint has a validator-scoped transfer queue. |

Every action carries a `zod` schema, ELIZA-style examples, and similes so LangChain / Vercel AI SDK / OpenAI tool-callers all light up automatically.

## Quickstart

Requires Bun ≥ 1.1 and a Solana devnet keypair with ~2 SOL.

```bash
git clone https://github.com/Pratikkale26/cloak-kit
cd cloak-kit
bun install

cp .env.example apps/demo-payroll/.env

# 1. Generate fresh orchestrator + 5 worker keypairs into ./keys/
bun run keygen

# 2. Fund the orchestrator with 2 devnet SOL (see keys/orchestrator.json
#    for the address; airdrop or transfer from your existing wallet).

# 3. One-shot setup: airdrop check, mint a fresh 6-decimal SPL token,
#    register it with the PER, write keys/demo-state.json
bun run setup

# 4. Deterministic demo (no LLM, reliable):
bun run demo --no-llm

# Optional — LLM-driven mode. Requires user-supplied creds for any
# OpenAI-compatible gateway (TokenRouter, OpenAI, OpenRouter, etc.).
# Untested in CI; falls back to errors if your gateway doesn't support
# tool-calling on the chosen model. Use --no-llm for repro.
# LLM_BASE_URL=… LLM_API_KEY=… LLM_MODEL=… bun run demo
```

## Repository layout

```
cloak-kit/
├─ packages/
│  └─ plugin-magicblock/        # solana-agent-kit-plugin-magicblock-private-payments
│     └─ src/
│        ├─ types.ts            # responses + zod schemas + USDC defaults
│        ├─ client.ts           # PERClient (REST wrapper)
│        ├─ sign-and-send.ts    # legacy/v0 deserialize, sign, broadcast
│        ├─ tools.ts            # raw functions
│        ├─ actions.ts          # LLM-facing Actions
│        └─ index.ts            # Plugin assembly
└─ apps/
   └─ demo-payroll/
      ├─ scripts/
      │  ├─ keygen.ts           # generate orchestrator + N worker keypairs
      │  └─ setup.ts            # airdrop / mint / init-mint / state file
      └─ src/
         ├─ agent.ts            # SolanaAgentKit + plugin wiring
         ├─ llm.ts              # OpenAI-compat client
         ├─ orchestrator.ts     # 6-turn LLM tool-using loop
         ├─ viewer.ts           # public-vs-private dual view
         └─ index.ts            # CLI entry
```

## Live devnet artifacts

The repo's last clean end-to-end run on Solana devnet:

| Item | Value |
|---|---|
| Demo SPL mint | [`DTi7mGhmQry7nPcAcRgyWxfVdZQvXJHiz13BiV33iUa2`](https://solscan.io/token/DTi7mGhmQry7nPcAcRgyWxfVdZQvXJHiz13BiV33iUa2?cluster=devnet) |
| PER transfer queue | `ChuGk6NSV6PFkzZQ5jfSXeEjxx9BehSenmsKjPsmb4fX` |
| Init-mint signature | [`64MKz3bp…`](https://solscan.io/tx/64MKz3bpxwXefisbhPy537Lb5SjkdP5DkuuupUNLSGterUDdyNfjb4pqzAcSVdVp5bEbamyoFWKe34pe9Rj7yDXq?cluster=devnet) |
| Deposit signature | [`5tvPNNBy…`](https://solscan.io/tx/5tvPNNByr9Ejwwc7a8ekKTuf2iaDHuMjc1RLc66MjVCaGue75vSC2xuYbP3ZX4Sg3Li1akWUL8V5oBxwD2VRkFTy?cluster=devnet) |
| Orchestrator | `GhQbixJoSsDkrMxa6myWycBcs3N8KCQy81aaLPWPJKsi` |

### What's actually on-chain (verified)

I parsed one of the private-transfer signatures from this run with `getTransaction` (`encoding: jsonParsed`) and walked the account keys + instructions:

- **Recipient pubkey is NOT in the visible account list.** Walking the keys for the eve transfer (her address `AwvFCQK3…`), her pubkey doesn't appear among the 25 account keys touched by the tx. The keys include the orchestrator, mint, transfer queue, validator, vault PDAs, system/token programs — but no recipient.
- **Per-recipient amount is NOT in parsed instruction data.** Two of the four instructions are unparsed program-data blobs (the PER program's calls); SPL transfer + amount aren't decodable from `jsonParsed`.
- **Memos ARE plaintext.** The Memo Program writes UTF-8 on base layer regardless of `visibility: "private"`. The demo deliberately uses a uniform memo (`"Sprint 7"`) rather than per-worker labels — putting the recipient's name in the memo would defeat the privacy of the transfer.

So the defensible claim is: *with `visibility: "private"` and a non-identifying memo, an outside observer learns that the orchestrator paid through the PER, but cannot decode who got how much from the on-chain data.*

## Devnet caveats

Hackathon-time engineering trade-offs that future commits will harden:

- **`MAGICBLOCK_PRIVATE_BALANCE` requires a TEE auth token.** The MagicBlock docs describe a `getAuthToken(EPHEMERAL_RPC_URL, wallet.publicKey, signMessage)` flow. v0.1 doesn't implement it; the plugin surfaces the action but calls fail with `VALIDATION_ERROR — Missing required fields: authorization`. `MAGICBLOCK_PAY_MANY_PRIVATELY` skips the balance pre-check and deposits the full total unconditionally as a workaround.
- **Transfers route through the TEE-backed validator on base** (`fromBalance: "base"`, `toBalance: "base"`, `visibility: "private"`). Sourcing from `ephemeral` requires the per-validator ER endpoint to accept a tx with the API-provided blockhash, which races against ER's ~50ms block-height advance. Privacy still flows from `visibility: "private"`; the recipient breakdown lives in the rollup, not on base.
- **Devnet airdrop faucet is rate-limited.** The `setup` script checks balance and skips airdropping when above the threshold; if a fresh airdrop fails, fund the orchestrator manually via `solana transfer` from an existing devnet wallet.

## Roadmap

- TEE auth-token flow for authenticated read endpoints (`getPrivateBalance`, `isMintInitialized`).
- Native ER-broadcast path so transfers can source from `fromBalance: "ephemeral"` (true per-recipient privacy on the wire).
- A signed `withdraw` helper for recipients (one-tap "claim my share").
- Vercel AI SDK / LangChain / Claude tool adapters wired through SendAI's official adapters.
- npm publish under `@cloak-kit/plugin-magicblock-private-payments`.

## License

MIT — see [LICENSE](./LICENSE).

---

Built solo for **MagicBlock Solana Blitz v4** (Apr 24–26, 2026) by [Pratik Kale](https://kalehub.com).
