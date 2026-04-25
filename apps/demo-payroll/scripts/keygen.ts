// Generate fresh devnet keypairs for the payroll demo.
//   bun run keygen [--workers N]
//
// Writes:
//   keys/orchestrator.json
//   keys/workers/{name}.json   (one per worker)
//
// Idempotent — re-running by default refuses to overwrite existing files.
// Pass --force to regenerate.

import { Keypair } from "@solana/web3.js";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const WORKER_NAMES = ["alice", "bob", "carol", "dave", "eve"];

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a) continue;
  if (a.startsWith("--")) {
    const next = process.argv[i + 1];
    if (next && !next.startsWith("--")) {
      args.set(a.slice(2), next);
      i++;
    } else {
      args.set(a.slice(2), "true");
    }
  }
}

const force = args.get("force") === "true";
const workerCount = Math.max(1, Math.min(WORKER_NAMES.length, Number(args.get("workers") ?? 5)));

function writeKeypair(path: string, kp: Keypair): void {
  if (existsSync(path) && !force) {
    console.log(`  skip (exists): ${path}`);
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(Array.from(kp.secretKey)));
  console.log(`  wrote ${path}  ${kp.publicKey.toBase58()}`);
}

console.log(`Generating ${workerCount} workers + 1 orchestrator (force=${force}) ...`);
writeKeypair("keys/orchestrator.json", Keypair.generate());
for (let i = 0; i < workerCount; i++) {
  writeKeypair(`keys/workers/${WORKER_NAMES[i]}.json`, Keypair.generate());
}
console.log(`done.`);
