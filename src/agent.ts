const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export interface PoolSummary {
  address: string | null;
  name: string | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
}

export interface ScoreBreakdownItem {
  label: string;
  points: number;
  detail: string;
}

export interface TokenReport {
  mode: "live" | "demo" | "snapshot";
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
  derived: {
    volumeToReserve: number | null;
    fdvToMarketCap: number | null;
    topPoolSharePct: number | null;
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
  scoreBreakdown: ScoreBreakdownItem[];
  verdict: string;
  recommendation: string;
  flags: string[];
  strengths: string[];
  nextChecks: string[];
  agentSteps: string[];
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
  // the host either way.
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

export interface ScoreInput {
  reserveUsd: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  accountExists: boolean | null;
  topPoolSharePct?: number | null;
}

/**
 * Deterministic observable-risk checklist. Every point is explained in the
 * breakdown so a reader can audit the score instead of trusting a black box.
 * Missing data is penalized and labeled, never filled in.
 */
export function scoreReport(input: ScoreInput): {
  score: number;
  flags: string[];
  strengths: string[];
  breakdown: ScoreBreakdownItem[];
} {
  let score = 50;
  const flags: string[] = [];
  const strengths: string[] = [];
  const breakdown: ScoreBreakdownItem[] = [
    { label: "Base score", points: 50, detail: "Every token starts neutral; observable signals move it." },
  ];
  const apply = (label: string, points: number, detail: string) => {
    score += points;
    breakdown.push({ label, points, detail });
  };

  if (input.accountExists === true) {
    apply("Solana mint account", 10, "Mint account exists on Solana mainnet (RPC getAccountInfo).");
    strengths.push("Mint account exists on Solana mainnet.");
  } else if (input.accountExists === false) {
    apply("Solana mint account", -35, "Mint account was not found through Solana RPC.");
    flags.push("Mint account was not found through Solana RPC.");
  } else {
    apply("Solana mint account", 0, "RPC status could not be confirmed; no points either way.");
    flags.push("Solana RPC account status could not be confirmed.");
  }

  if (input.reserveUsd === null) {
    apply("DEX reserve", -12, "CoinGecko did not return total DEX reserve/liquidity.");
    flags.push("CoinGecko did not return total DEX reserve/liquidity.");
  } else if (input.reserveUsd < 10_000) {
    apply("DEX reserve", -25, "Very thin DEX liquidity (under $10k reserve): exits can move price violently.");
    flags.push("Very thin DEX liquidity (under $10k reserve).");
  } else if (input.reserveUsd < 100_000) {
    apply("DEX reserve", -10, "Thin DEX liquidity (under $100k reserve).");
    flags.push("Thin DEX liquidity (under $100k reserve).");
  } else if (input.reserveUsd >= 1_000_000) {
    apply("DEX reserve", 15, "DEX reserve is at least $1M.");
    strengths.push("DEX reserve is at least $1M.");
  } else {
    apply("DEX reserve", 7, "DEX reserve is at least $100k.");
    strengths.push("DEX reserve is at least $100k.");
  }

  if (input.volume24hUsd !== null && input.reserveUsd !== null && input.reserveUsd > 0) {
    const turnover = input.volume24hUsd / input.reserveUsd;
    if (turnover > 5) {
      apply("Volume / reserve", -12, `24h volume is ${turnover.toFixed(1)}x reserve; check for wash trading or extreme churn.`);
      flags.push("24h volume is more than 5x reserve; check for wash trading or extreme churn.");
    } else if (turnover >= 0.05 && turnover <= 2) {
      apply("Volume / reserve", 8, `24h volume/reserve ratio is ${turnover.toFixed(2)}x, in a calmer range.`);
      strengths.push("24h volume/reserve ratio is in a calmer range.");
    } else if (turnover < 0.05) {
      apply("Volume / reserve", -4, `24h volume/reserve ratio is only ${turnover.toFixed(3)}x; the market looks dormant.`);
      flags.push("Very low trading activity relative to reserve (dormant market).");
    } else {
      apply("Volume / reserve", 0, `24h volume/reserve ratio is ${turnover.toFixed(2)}x; elevated but not extreme.`);
    }
  } else {
    apply("Volume / reserve", 0, "Volume-to-liquidity ratio could not be calculated from returned data.");
    flags.push("Volume-to-liquidity ratio could not be calculated.");
  }

  if (input.marketCapUsd !== null && input.fdvUsd !== null && input.marketCapUsd > 0) {
    const multiple = input.fdvUsd / input.marketCapUsd;
    if (multiple > 5) {
      apply("FDV / market cap", -12, `FDV is ${multiple.toFixed(1)}x market cap; future unlock/dilution risk needs review.`);
      flags.push("FDV is more than 5x market cap; future unlock/dilution risk needs review.");
    } else if (multiple > 1.5) {
      apply("FDV / market cap", 0, `FDV is ${multiple.toFixed(2)}x market cap; a moderate dilution gap to watch.`);
    } else if (multiple >= 0.5) {
      apply("FDV / market cap", 7, `FDV is ${multiple.toFixed(2)}x market cap, close to fully diluted.`);
      strengths.push("FDV is close to market cap.");
    } else {
      // Seen on stablecoins: FDV computed from onchain supply can sit far
      // below the global market cap. Calling that "close" would be wrong.
      apply("FDV / market cap", -3, `FDV is only ${multiple.toFixed(2)}x market cap; valuation fields are inconsistent (common for stablecoins), so treat them with caution.`);
      flags.push("FDV is far below market cap; valuation fields look inconsistent for this token.");
    }
  } else {
    apply("FDV / market cap", 0, "Market cap or FDV was not returned; dilution gap not scored.");
  }

  const share = input.topPoolSharePct ?? null;
  if (share !== null) {
    if (share > 100) {
      apply("Pool concentration", -5, `Largest returned pool reserve is ${share.toFixed(0)}% of the reported total reserve; pool-level data is inconsistent, so verify the pool split before relying on it.`);
      flags.push("Top pool reserve exceeds reported total reserve; pool data is inconsistent.");
    } else if (share > 80) {
      apply("Pool concentration", -8, `One pool holds ${share.toFixed(0)}% of reported reserve; liquidity depends on a single pool.`);
      flags.push("Liquidity is concentrated in a single DEX pool (over 80% of reserve).");
    } else if (share <= 50) {
      apply("Pool concentration", 4, `Largest pool is ${share.toFixed(0)}% of reported reserve; liquidity is spread across pools.`);
      strengths.push("Liquidity is spread across multiple pools.");
    } else {
      apply("Pool concentration", 0, `Largest pool is ${share.toFixed(0)}% of reported reserve.`);
    }
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    flags,
    strengths,
    breakdown,
  };
}

function verdictFor(score: number): string {
  if (score >= 75) return "Lower observable risk — still verify holders, authorities, and unlocks";
  if (score >= 55) return "Mixed signals — proceed only after deeper checks";
  if (score >= 35) return "High caution — liquidity or data gaps dominate";
  return "Avoid for now — critical data or liquidity concerns";
}

function recommendationFor(score: number, flags: string[]): string {
  if (score >= 75) {
    return "Worth deeper research: observable market structure looks comparatively healthy. Confirm holder concentration, mint/freeze authority, and unlock schedule before any decision.";
  }
  if (score >= 55) {
    return "Watchlist only: some signals are fine, but resolve the flags below before treating this as a serious candidate.";
  }
  if (score >= 35) {
    return "Do not act on this yet: liquidity or data gaps dominate the picture. Re-check after liquidity and data coverage improve.";
  }
  return flags.length
    ? "Avoid for now: critical observable concerns. Only revisit if the flags below are resolved with verifiable data."
    : "Avoid for now: critical observable concerns.";
}

function nextChecksFor(flags: string[]): string[] {
  const checks = [
    "Holder concentration: are the top wallets a small group that could exit at once?",
    "Mint and freeze authority: can supply still be minted or accounts frozen?",
    "Unlock schedule: how much supply unlocks soon, and to whom?",
  ];
  const joined = flags.join(" ").toLowerCase();
  if (joined.includes("liquidity") || joined.includes("pool")) {
    checks.unshift("Liquidity depth: simulate exit size against the largest pool before assuming you can sell.");
  }
  if (joined.includes("wash") || joined.includes("churn") || joined.includes("dormant")) {
    checks.unshift("Trade quality: inspect recent pool trades for wash patterns or one-wallet churn.");
  }
  if (joined.includes("fdv") || joined.includes("dilution") || joined.includes("valuation")) {
    checks.unshift("Valuation fields: cross-check market cap, FDV, and circulating supply against a second source.");
  }
  if (joined.includes("not found") || joined.includes("could not be confirmed")) {
    checks.unshift("Mint identity: confirm this mint is the official one from the project's own channels.");
  }
  return checks.slice(0, 5);
}

function agentStepsFor(mode: TokenReport["mode"]): string[] {
  const dataStep =
    mode === "live"
      ? "Queried CoinGecko onchain endpoints (token + top pools, metadata, price) server-side."
      : mode === "snapshot"
        ? "Loaded a labeled snapshot of real CoinGecko + Solana RPC data captured server-side (timestamp shown); no key in the browser."
        : "Loaded synthetic DEMO data because no API key is configured; values are illustrative only.";
  return [
    "Validated the input decodes to a 32-byte Solana public key.",
    dataStep,
    "Checked the mint account and token supply through read-only Solana JSON-RPC.",
    "Scored observable risk with a deterministic checklist; every point is explained in the breakdown.",
    "Wrote a memo that separates strengths, flags, and next checks; missing data is labeled, never invented.",
  ];
}

function buildMemo(report: Omit<TokenReport, "memo">): string {
  const money = (value: number | null) =>
    value === null ? "not returned" : `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const prefix =
    report.mode === "demo"
      ? "DEMO DATA — illustrative only. "
      : report.mode === "snapshot"
        ? `SNAPSHOT captured ${report.generatedAt} — real CoinGecko data, not live. `
        : "";
  const flagLine = report.flags.length
    ? ` Main flags: ${report.flags.join(" ")}`
    : " No checklist flags from returned data.";
  return (
    `${prefix}${report.token.name} (${report.token.symbol}) scores ${report.score}/100 on TailScope's ` +
    `observable-risk checklist. CoinGecko reports price ${money(report.token.priceUsd)}, ` +
    `24h volume ${money(report.token.volume24hUsd)}, and total DEX reserve ${money(report.token.totalReserveUsd)}. ` +
    `Solana RPC account exists: ${report.solana.accountExists === null ? "unknown" : String(report.solana.accountExists)}. ` +
    `Verdict: ${report.verdict}. Recommendation: ${report.recommendation}${flagLine} ` +
    `Next checks: ${report.nextChecks.join(" ")} ` +
    `This is a data-grounded research memo, not financial advice. Market data by CoinGecko.`
  );
}

type ReportCore = Omit<
  TokenReport,
  "memo" | "recommendation" | "nextChecks" | "agentSteps"
>;

function finalize(core: ReportCore): TokenReport {
  const withAdvice: Omit<TokenReport, "memo"> = {
    ...core,
    recommendation: recommendationFor(core.score, core.flags),
    nextChecks: nextChecksFor(core.flags),
    agentSteps: agentStepsFor(core.mode),
  };
  return { ...withAdvice, memo: buildMemo(withAdvice) };
}

export function demoReport(mint: string): TokenReport {
  const scoring = scoreReport({
    reserveUsd: 184_250,
    volume24hUsd: 42_800,
    marketCapUsd: 2_450_000,
    fdvUsd: 3_100_000,
    accountExists: true,
    topPoolSharePct: (121_000 / 184_250) * 100,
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
    derived: {
      volumeToReserve: 42_800 / 184_250,
      fdvToMarketCap: 3_100_000 / 2_450_000,
      topPoolSharePct: (121_000 / 184_250) * 100,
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
    scoreBreakdown: scoring.breakdown,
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

export interface RawTokenData {
  token: unknown;
  info: unknown;
  price: unknown;
  account: unknown;
  supply: unknown;
}

/**
 * Build a report from already-fetched CoinGecko + Solana RPC payloads.
 * Used by live mode and by the maintainer snapshot-capture script, so the
 * static demo and live mode can never drift apart in scoring or wording.
 */
export function reportFromRaw(
  mint: string,
  raw: RawTokenData,
  mode: "live" | "snapshot",
  generatedAt: string = new Date().toISOString(),
): TokenReport {
  const tokenBody = asObject(raw.token);
  const tokenData = asObject(tokenBody.data);
  const attrs = asObject(tokenData.attributes);
  const infoAttrs = asObject(asObject(raw.info).data && asObject(asObject(raw.info).data).attributes);
  const priceAttrs = asObject(asObject(raw.price).data && asObject(asObject(raw.price).data).attributes);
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

  const account = asObject(raw.account);
  const accountValue = account.value === null ? null : asObject(account.value);
  const supply = asObject(asObject(raw.supply).value);

  const topPoolReserve = topPools.length ? topPools[0].reserveUsd : null;
  const topPoolSharePct =
    topPoolReserve !== null && reserveUsd !== null && reserveUsd > 0
      ? (topPoolReserve / reserveUsd) * 100
      : null;

  const scoring = scoreReport({
    reserveUsd,
    volume24hUsd,
    marketCapUsd,
    fdvUsd,
    accountExists: raw.account === null ? null : accountValue !== null,
    topPoolSharePct,
  });

  return finalize({
    mode,
    generatedAt,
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
    derived: {
      volumeToReserve:
        volume24hUsd !== null && reserveUsd !== null && reserveUsd > 0
          ? volume24hUsd / reserveUsd
          : null,
      fdvToMarketCap:
        fdvUsd !== null && marketCapUsd !== null && marketCapUsd > 0
          ? fdvUsd / marketCapUsd
          : null,
      topPoolSharePct,
    },
    solana: {
      accountExists: raw.account === null ? null : accountValue !== null,
      ownerProgram: accountValue ? asString(accountValue.owner) : null,
      executable: accountValue && typeof accountValue.executable === "boolean" ? accountValue.executable : null,
      lamports: accountValue ? asNumber(accountValue.lamports) : null,
      supplyUi: asString(supply.uiAmountString),
      supplyDecimals: asNumber(supply.decimals),
    },
    topPools,
    score: scoring.score,
    scoreBreakdown: scoring.breakdown,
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

  return reportFromRaw(
    mint,
    { token: tokenRaw, info: infoRaw, price: priceRaw, account: accountRaw, supply: supplyRaw },
    "live",
  );
}
