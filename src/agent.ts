const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export interface PoolSummary {
  address: string | null;
  name: string | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
}

export interface TokenReport {
  mode: "live" | "demo";
  generatedAt: string;
  mint: string;
  explorerUrl: string;
  token: {
    name: string;
    symbol: string;
    decimals: number | null;
    priceUsd: number | null;
    marketCapUsd: number | null;
    fdvUsd: number | null;
    volume24hUsd: number | null;
    totalReserveUsd: number | null;
  };
  solana: {
    accountExists: boolean | null;
    ownerProgram: string | null;
    executable: boolean | null;
    lamports: number | null;
    supplyUi: string | null;
    supplyDecimals: number | null;
  };
  topPools: PoolSummary[];
  score: number;
  verdict: string;
  flags: string[];
  strengths: string[];
  memo: string;
  sources: string[];
  disclaimer: string;
}

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** Decode a base58 string and require the 32-byte length of a Solana public key. */
export function isValidSolanaAddress(address: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;

  let leadingZeroes = 0;
  while (leadingZeroes < address.length && address[leadingZeroes] === "1") {
    leadingZeroes += 1;
  }

  const bytes: number[] = [];
  for (const char of address) {
    let carry = BASE58_ALPHABET.indexOf(char);
    if (carry < 0) return false;
    for (let i = 0; i < bytes.length; i += 1) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  return leadingZeroes + bytes.length === 32;
}

async function fetchJson(url: string, init: RequestInit = {}, label = "Upstream"): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        accept: "application/json",
        ...(init.headers ?? {}),
      },
    });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!response.ok) {
      // Do not echo upstream response bodies to the browser: they can carry
      // account/plan details. Status + a plain hint is enough to debug.
      const hint =
        response.status === 401 || response.status === 403
          ? " Check the API key and plan type (pro vs demo) in the server environment."
          : response.status === 429
            ? " Rate limit reached; wait before retrying."
            : "";
      throw new Error(`${label} request failed (${response.status}).${hint}`);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

async function coinGecko(path: string, apiKey: string): Promise<unknown> {
  // Analyst/paid keys use the pro host + x-cg-pro-api-key. If the access email
  // instead issues a demo key, set COINGECKO_API_KEY_TYPE=demo so the demo
  // host + x-cg-demo-api-key header are used. COINGECKO_API_BASE_URL overrides
  // the host either way. Which type was issued must be confirmed from the
  // access email during live testing; neither path is verified until then.
  const keyType = (process.env.COINGECKO_API_KEY_TYPE ?? "pro").trim().toLowerCase();
  const defaultBase =
    keyType === "demo"
      ? "https://api.coingecko.com/api/v3"
      : "https://pro-api.coingecko.com/api/v3";
  const base = (process.env.COINGECKO_API_BASE_URL ?? defaultBase).replace(/\/$/, "");
  const headerName = keyType === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key";
  return fetchJson(`${base}${path}`, { headers: { [headerName]: apiKey } }, "CoinGecko");
}

async function solanaRpc(method: string, params: unknown[]): Promise<unknown> {
  const rpcUrl = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const body = asObject(
    await fetchJson(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: "tailscope", method, params }),
    }, "Solana RPC"),
  );
  if (body.error) {
    throw new Error(`Solana RPC ${method} failed.`);
  }
  return body.result;
}

function parsePool(raw: unknown): PoolSummary {
  const pool = asObject(raw);
  const attrs = asObject(pool.attributes);
  const volume = asObject(attrs.volume_usd);
  const changes = asObject(attrs.price_change_percentage);
  return {
    address: asString(attrs.address),
    name: asString(attrs.name),
    reserveUsd: asNumber(attrs.reserve_in_usd),
    volume24hUsd: asNumber(volume.h24),
    priceChange24hPct: asNumber(changes.h24),
  };
}

export function scoreReport(input: {
  reserveUsd: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  accountExists: boolean | null;
}): { score: number; flags: string[]; strengths: string[] } {
  let score = 50;
  const flags: string[] = [];
  const strengths: string[] = [];

  if (input.accountExists === true) {
    score += 10;
    strengths.push("Mint account exists on Solana mainnet.");
  } else if (input.accountExists === false) {
    score -= 35;
    flags.push("Mint account was not found through Solana RPC.");
  } else {
    flags.push("Solana RPC account status could not be confirmed.");
  }

  if (input.reserveUsd === null) {
    score -= 12;
    flags.push("CoinGecko did not return total DEX reserve/liquidity.");
  } else if (input.reserveUsd < 10_000) {
    score -= 25;
    flags.push("Very thin DEX liquidity (under $10k reserve).");
  } else if (input.reserveUsd < 100_000) {
    score -= 10;
    flags.push("Thin DEX liquidity (under $100k reserve).");
  } else if (input.reserveUsd >= 1_000_000) {
    score += 15;
    strengths.push("DEX reserve is at least $1M.");
  } else {
    score += 7;
    strengths.push("DEX reserve is at least $100k.");
  }

  if (input.volume24hUsd !== null && input.reserveUsd !== null && input.reserveUsd > 0) {
    const turnover = input.volume24hUsd / input.reserveUsd;
    if (turnover > 5) {
      score -= 12;
      flags.push("24h volume is more than 5x reserve; check for wash trading or extreme churn.");
    } else if (turnover >= 0.05 && turnover <= 2) {
      score += 8;
      strengths.push("24h volume/reserve ratio is in a calmer range.");
    }
  } else {
    flags.push("Volume-to-liquidity ratio could not be calculated.");
  }

  if (input.marketCapUsd !== null && input.fdvUsd !== null && input.marketCapUsd > 0) {
    const multiple = input.fdvUsd / input.marketCapUsd;
    if (multiple > 5) {
      score -= 12;
      flags.push("FDV is more than 5x market cap; future unlock/dilution risk needs review.");
    } else if (multiple <= 1.5) {
      score += 7;
      strengths.push("FDV is close to market cap.");
    }
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    flags,
    strengths,
  };
}

function verdictFor(score: number): string {
  if (score >= 75) return "Lower observable risk — still verify holders, authorities, and unlocks";
  if (score >= 55) return "Mixed signals — proceed only after deeper checks";
  if (score >= 35) return "High caution — liquidity or data gaps dominate";
  return "Avoid for now — critical data or liquidity concerns";
}

function buildMemo(report: Omit<TokenReport, "memo">): string {
  const money = (value: number | null) =>
    value === null ? "not returned" : `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const prefix = report.mode === "demo" ? "DEMO DATA — illustrative only. " : "";
  return (
    `${prefix}${report.token.name} (${report.token.symbol}) scores ${report.score}/100 on TailScope's ` +
    `observable-risk checklist. CoinGecko reports price ${money(report.token.priceUsd)}, ` +
    `24h volume ${money(report.token.volume24hUsd)}, and total DEX reserve ${money(report.token.totalReserveUsd)}. ` +
    `Solana RPC account exists: ${report.solana.accountExists === null ? "unknown" : String(report.solana.accountExists)}. ` +
    `Verdict: ${report.verdict}. This is a data-grounded research memo, not financial advice.`
  );
}

function finalize(report: Omit<TokenReport, "memo">): TokenReport {
  return { ...report, memo: buildMemo(report) };
}

export function demoReport(mint: string): TokenReport {
  const scoring = scoreReport({
    reserveUsd: 184_250,
    volume24hUsd: 42_800,
    marketCapUsd: 2_450_000,
    fdvUsd: 3_100_000,
    accountExists: true,
  });
  return finalize({
    mode: "demo",
    generatedAt: new Date().toISOString(),
    mint,
    explorerUrl: `https://explorer.solana.com/address/${mint}`,
    token: {
      name: "Demo Long-Tail Token",
      symbol: "DEMO",
      decimals: 6,
      priceUsd: 0.0124,
      marketCapUsd: 2_450_000,
      fdvUsd: 3_100_000,
      volume24hUsd: 42_800,
      totalReserveUsd: 184_250,
    },
    solana: {
      accountExists: true,
      ownerProgram: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      executable: false,
      lamports: 1_461_600,
      supplyUi: "250000000",
      supplyDecimals: 6,
    },
    topPools: [
      {
        address: null,
        name: "DEMO / SOL (sample pool)",
        reserveUsd: 121_000,
        volume24hUsd: 31_500,
        priceChange24hPct: 4.2,
      },
      {
        address: null,
        name: "DEMO / USDC (sample pool)",
        reserveUsd: 63_250,
        volume24hUsd: 11_300,
        priceChange24hPct: 3.8,
      },
    ],
    score: scoring.score,
    verdict: verdictFor(scoring.score),
    flags: scoring.flags,
    strengths: scoring.strengths,
    sources: [
      "DEMO MODE: synthetic sample values bundled with the app; no live market claim is made.",
      "Set COINGECKO_API_KEY to replace this sample with live CoinGecko onchain data.",
    ],
    disclaimer: "Demo values are illustrative. Live mode attributes market data to CoinGecko.",
  });
}

export async function analyzeToken(mint: string): Promise<TokenReport> {
  if (!isValidSolanaAddress(mint)) {
    throw new Error("Enter a valid 32-byte Solana mint/address in base58 format.");
  }

  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  if (!apiKey) return demoReport(mint);

  const encodedMint = encodeURIComponent(mint);
  const [tokenRaw, infoRaw, priceRaw, accountRaw, supplyRaw] = await Promise.all([
    coinGecko(`/onchain/networks/solana/tokens/${encodedMint}?include=top_pools`, apiKey),
    coinGecko(`/onchain/networks/solana/tokens/${encodedMint}/info`, apiKey).catch(() => null),
    coinGecko(`/onchain/simple/networks/solana/token_price/${encodedMint}`, apiKey).catch(() => null),
    solanaRpc("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }]).catch(() => null),
    solanaRpc("getTokenSupply", [mint, { commitment: "confirmed" }]).catch(() => null),
  ]);

  const tokenBody = asObject(tokenRaw);
  const tokenData = asObject(tokenBody.data);
  const attrs = asObject(tokenData.attributes);
  const infoAttrs = asObject(asObject(infoRaw).data && asObject(asObject(infoRaw).data).attributes);
  const priceAttrs = asObject(asObject(priceRaw).data && asObject(asObject(priceRaw).data).attributes);
  const tokenPrices = asObject(priceAttrs.token_prices);

  const included = asArray(tokenBody.included);
  const topPools = included
    .filter((item) => asString(asObject(item).type)?.includes("pool"))
    .map(parsePool)
    .sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0))
    .slice(0, 5);

  const volume = asObject(attrs.volume_usd);
  const reserveUsd = asNumber(attrs.total_reserve_in_usd);
  const volume24hUsd = asNumber(volume.h24);
  const marketCapUsd = asNumber(attrs.market_cap_usd);
  const fdvUsd = asNumber(attrs.fdv_usd);

  const account = asObject(accountRaw);
  const accountValue = account.value === null ? null : asObject(account.value);
  const supply = asObject(asObject(supplyRaw).value);

  const scoring = scoreReport({
    reserveUsd,
    volume24hUsd,
    marketCapUsd,
    fdvUsd,
    accountExists: accountRaw === null ? null : accountValue !== null,
  });

  return finalize({
    mode: "live",
    generatedAt: new Date().toISOString(),
    mint,
    explorerUrl: `https://explorer.solana.com/address/${mint}`,
    token: {
      name: asString(attrs.name) ?? asString(infoAttrs.name) ?? "Unknown token",
      symbol: asString(attrs.symbol) ?? asString(infoAttrs.symbol) ?? "UNKNOWN",
      decimals: asNumber(attrs.decimals) ?? asNumber(infoAttrs.decimals),
      priceUsd: asNumber(attrs.price_usd) ?? asNumber(tokenPrices[mint]),
      marketCapUsd,
      fdvUsd,
      volume24hUsd,
      totalReserveUsd: reserveUsd,
    },
    solana: {
      accountExists: accountRaw === null ? null : accountValue !== null,
      ownerProgram: accountValue ? asString(accountValue.owner) : null,
      executable: accountValue && typeof accountValue.executable === "boolean" ? accountValue.executable : null,
      lamports: accountValue ? asNumber(accountValue.lamports) : null,
      supplyUi: asString(supply.uiAmountString),
      supplyDecimals: asNumber(supply.decimals),
    },
    topPools,
    score: scoring.score,
    verdict: verdictFor(scoring.score),
    flags: scoring.flags,
    strengths: scoring.strengths,
    sources: [
      "CoinGecko API: GET /onchain/networks/solana/tokens/{mint}?include=top_pools",
      "CoinGecko API: GET /onchain/networks/solana/tokens/{mint}/info",
      "CoinGecko API: GET /onchain/simple/networks/solana/token_price/{mint}",
      "Solana JSON-RPC read-only: getAccountInfo and getTokenSupply",
    ],
    disclaimer: "Market data by CoinGecko. Research only — not financial advice.",
  });
}
