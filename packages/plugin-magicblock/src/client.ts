import type {
  ApiError,
  BalanceResponse,
  Cluster,
  IsMintInitializedResponse,
  UnsignedTx,
  Visibility,
} from "./types.js";

export interface PERClientConfig {
  /** MagicBlock Private Payments base URL. Defaults to mainnet host; cluster:"devnet" routes to devnet. */
  baseUrl?: string;
  /** Default cluster for every call unless overridden per-method. */
  cluster?: Cluster;
  /** Optional fetch override (for testing / non-Node runtimes). */
  fetch?: typeof fetch;
}

const DEFAULT_BASE_URL = "https://payments.magicblock.app";

// Thin REST client. Stateless: every call returns either an unsigned tx (to be
// signed and broadcast by the caller) or a query response. Never signs anything.
export class PERClient {
  private readonly baseUrl: string;
  private readonly cluster?: Cluster;
  private readonly fetchImpl: typeof fetch;

  constructor(config: PERClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.cluster = config.cluster;
    this.fetchImpl = config.fetch ?? globalThis.fetch;
  }

  async health(): Promise<{ status: string }> {
    return this.get("/health");
  }

  async deposit(input: {
    owner: string;
    amount: number | string;
    mint?: string;
    cluster?: Cluster;
    validator?: string;
    initIfMissing?: boolean;
    initVaultIfMissing?: boolean;
    initAtasIfMissing?: boolean;
    idempotent?: boolean;
  }): Promise<UnsignedTx> {
    return this.post("/v1/spl/deposit", {
      initIfMissing: true,
      initVaultIfMissing: true,
      initAtasIfMissing: true,
      idempotent: true,
      ...input,
      amount: toAmount(input.amount),
      cluster: input.cluster ?? this.cluster,
    });
  }

  async transfer(input: {
    from: string;
    to: string;
    mint: string;
    amount: number | string;
    visibility: Visibility;
    fromBalance: "base" | "ephemeral";
    toBalance: "base" | "ephemeral";
    cluster?: Cluster;
    validator?: string;
    memo?: string;
    minDelayMs?: string;
    maxDelayMs?: string;
    split?: number;
    initIfMissing?: boolean;
    initAtasIfMissing?: boolean;
    initVaultIfMissing?: boolean;
  }): Promise<UnsignedTx> {
    // Only auto-init recipient ATAs by default. Setting initIfMissing or
    // initVaultIfMissing on a transfer pushes the unsigned tx past Solana's
    // 1232-byte cap because each adds program-init instructions. Vault and
    // sender-side state should already exist from the prior deposit/init-mint;
    // any caller who needs them set on transfer can opt in explicitly.
    return this.post("/v1/spl/transfer", {
      initAtasIfMissing: true,
      ...input,
      amount: toAmount(input.amount),
      cluster: input.cluster ?? this.cluster,
    });
  }

  async withdraw(input: {
    owner: string;
    mint: string;
    amount: number | string;
    cluster?: Cluster;
    validator?: string;
    escrowIndex?: number;
    initIfMissing?: boolean;
    initAtasIfMissing?: boolean;
    idempotent?: boolean;
  }): Promise<UnsignedTx> {
    return this.post("/v1/spl/withdraw", {
      initIfMissing: true,
      initAtasIfMissing: true,
      idempotent: true,
      ...input,
      amount: toAmount(input.amount),
      cluster: input.cluster ?? this.cluster,
    });
  }

  async initializeMint(input: {
    payer: string;
    mint: string;
    cluster?: Cluster;
    validator?: string;
  }): Promise<UnsignedTx> {
    return this.post("/v1/spl/initialize-mint", {
      ...input,
      cluster: input.cluster ?? this.cluster,
    });
  }

  async balance(input: {
    address: string;
    mint: string;
    cluster?: Cluster;
  }): Promise<BalanceResponse> {
    return this.get("/v1/spl/balance", {
      address: input.address,
      mint: input.mint,
      cluster: input.cluster ?? this.cluster,
    });
  }

  async privateBalance(input: {
    address: string;
    mint: string;
    cluster?: Cluster;
  }): Promise<BalanceResponse> {
    return this.get("/v1/spl/private-balance", {
      address: input.address,
      mint: input.mint,
      cluster: input.cluster ?? this.cluster,
    });
  }

  async isMintInitialized(input: {
    mint: string;
    cluster?: Cluster;
    validator?: string;
  }): Promise<IsMintInitializedResponse> {
    return this.get("/v1/spl/is-mint-initialized", {
      mint: input.mint,
      cluster: input.cluster ?? this.cluster,
      validator: input.validator,
    });
  }

  // ---------- internals ----------

  private async post<T>(
    path: string,
    body: Record<string, unknown>,
  ): Promise<T> {
    const cleaned = stripUndefined(body);
    const res = await this.fetchImpl(this.baseUrl + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cleaned),
    });
    return parseResponse<T>(res, path);
  }

  private async get<T>(
    path: string,
    query?: Record<string, unknown>,
  ): Promise<T> {
    const url = new URL(this.baseUrl + path);
    if (query) {
      for (const [k, v] of Object.entries(stripUndefined(query))) {
        url.searchParams.set(k, String(v));
      }
    }
    const res = await this.fetchImpl(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    return parseResponse<T>(res, path);
  }
}

function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

async function parseResponse<T>(res: Response, path: string): Promise<T> {
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new PERApiError(
      `MagicBlock ${path}: non-JSON response (status ${res.status}): ${text.slice(0, 200)}`,
      res.status,
    );
  }
  if (!res.ok) {
    const apiErr = json as ApiError;
    const code = apiErr.error?.code ?? "UNKNOWN";
    const msg = apiErr.error?.message ?? `HTTP ${res.status}`;
    const issues = apiErr.error?.issues
      ? "\n  " +
        apiErr.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message} (${i.code})`)
          .join("\n  ")
      : "";
    throw new PERApiError(`MagicBlock ${path}: ${code} — ${msg}${issues}`, res.status, apiErr);
  }
  return json as T;
}

function toAmount(amount: number | string): number {
  if (typeof amount === "number") return amount;
  // Validation only: ensure no decimal/scientific.
  if (!/^[1-9]\d*$/.test(amount)) {
    throw new Error(
      `Invalid amount "${amount}" — must be a positive base-unit integer (no decimals).`,
    );
  }
  const n = Number(amount);
  if (!Number.isSafeInteger(n)) {
    throw new Error(
      `Amount ${amount} exceeds JS safe-integer range. The Private Payments API ` +
        `expects amount as a number; values above 2^53-1 are not currently supported. ` +
        `If you need this, slice the payment.`,
    );
  }
  return n;
}

export class PERApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: ApiError,
  ) {
    super(message);
    this.name = "PERApiError";
  }
}
