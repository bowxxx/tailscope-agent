#!/usr/bin/env node
/**
 * Maintainer tool: capture real CoinGecko + Solana RPC reports into
 * public/snapshot.json for the static, clearly labeled snapshot demo.
 *
 * The API key never enters the repo or the browser. Two ways to fetch:
 *   1. COINGECKO_API_KEY in the environment (direct pro-api calls), or
 *   2. COINGECKO_HELPER=/path/to/helper.py — a read-only helper that takes an
 *      /onchain/... path and prints {"status":200,"data":...} JSON. This is
 *      how the maintainer captures through a credential vault.
 *
 * Usage:
 *   node scripts/capture-snapshot.mjs \
 *     "USDC — stablecoin, deep liquidity:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" \
 *     "BONK — liquid memecoin:DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" \
 *     --thin-from-new-pools
 *
 * --thin-from-trending-pools picks a real trending Solana token with thin
 * reserve from CoinGecko trending_pools so the demo also shows risk flags.
 */
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { reportFromRaw } from "../src/agent.ts";

const execFileAsync = promisify(execFile);
const args = process.argv.slice(2);
const thinFromNewPools = args.includes("--thin-from-trending-pools") || args.includes("--thin-from-trending-pools");
const specs = args.filter((a) => !a.startsWith("--")).map((a) => {
  const idx = a.lastIndexOf(":");
  return { label: a.slice(0, idx), mint: a.slice(idx + 1) };
});
if (!specs.length) {
  console.error("usage: capture-snapshot.mjs \"Label:mint\" [...] [--thin-from-new-pools]");
  process.exit(2);
}

async function coinGecko(path) {
  const helper = process.env.COINGECKO_HELPER;
  if (helper) {
    const { stdout } = await execFileAsync("python3", [helper, path], { maxBuffer: 16 * 1024 * 1024 });
    const parsed = JSON.parse(stdout);
    if (parsed.status !== 200) throw new Error(`CoinGecko helper ${path} -> ${parsed.status}`);
    return parsed.data;
  }
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) throw new Error("Set COINGECKO_API_KEY or COINGECKO_HELPER.");
  const res = await fetch(`https://pro-api.coingecko.com/api/v3${path}`, {
    headers: { accept: "application/json", "x-cg-pro-api-key": key },
  });
  if (!res.ok) throw new Error(`CoinGecko ${path} -> ${res.status}`);
  return res.json();
}

async function solanaRpc(method, params) {
  const rpcUrl = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "tailscope-capture", method, params }),
  });
  const body = await res.json();
  if (body.error) throw new Error(`Solana RPC ${method} failed`);
  return body.result;
}

async function captureOne(mint, capturedAt) {
  const [token, info, price, account, supply] = await Promise.all([
    coinGecko(`/onchain/networks/solana/tokens/${mint}?include=top_pools`),
    coinGecko(`/onchain/networks/solana/tokens/${mint}/info`).catch(() => null),
    coinGecko(`/onchain/simple/networks/solana/token_price/${mint}`).catch(() => null),
    solanaRpc("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }]).catch(() => null),
    solanaRpc("getTokenSupply", [mint, { commitment: "confirmed" }]).catch(() => null),
  ]);
  return reportFromRaw(mint, { token, info, price, account, supply }, "snapshot", capturedAt);
}

const capturedAt = new Date().toISOString();
const examples = [];
const reports = {};

for (const spec of specs) {
  const report = await captureOne(spec.mint, capturedAt);
  reports[spec.mint] = report;
  examples.push({ mint: spec.mint, label: spec.label, symbol: report.token.symbol });
  console.log(`${report.token.symbol} score=${report.score} flags=${report.flags.length}`);
}

if (thinFromNewPools) {
  const poolPages = await Promise.all([
    coinGecko("/onchain/networks/solana/trending_pools?page=1"),
    coinGecko("/onchain/networks/solana/trending_pools?page=2").catch(() => ({ data: [] })),
  ]);
  let captured = false;
  const candidates = poolPages
    .flatMap((p) => p.data ?? [])
    .sort((a, b) => Number(a.attributes?.reserve_in_usd ?? 0) - Number(b.attributes?.reserve_in_usd ?? 0));
  for (const pool of candidates) {
    const reserve = Number(pool.attributes?.reserve_in_usd);
    const baseId = pool.relationships?.base_token?.data?.id ?? "";
    const mint = baseId.replace(/^solana_/, "");
    if (!mint || reports[mint] || !(reserve >= 3000 && reserve <= 80000)) continue;
    try {
      const report = await captureOne(mint, capturedAt);
      const reserveUsd = report.token.totalReserveUsd;
      // Want a genuinely flag-heavy thin-liquidity example with real reserve
      // data, not merely a token the API has not indexed yet.
      if (report.score >= 55 || reserveUsd === null || reserveUsd < 100 || reserveUsd > 100_000) continue;
      reports[mint] = report;
      examples.push({
        mint,
        label: `Thin-liquidity trending token (${report.token.symbol}) — see the flags`,
        symbol: report.token.symbol,
      });
      console.log(`${report.token.symbol} (thin example) score=${report.score} flags=${report.flags.length}`);
      captured = true;
      break;
    } catch {
      // Token endpoint may not index a brand-new mint yet; try the next pool.
    }
  }
  if (!captured) console.warn("WARNING: no thin-liquidity example captured from trending pools");
}

const snapshot = {
  capturedAt,
  note: "SNAPSHOT DEMO: real CoinGecko onchain data + Solana RPC captured server-side at capturedAt. Not live. Run the Node server locally with your own CoinGecko key for live analysis of any mint. Market data by CoinGecko.",
  examples,
  reports,
};
await writeFile(new URL("../public/snapshot.json", import.meta.url), JSON.stringify(snapshot, null, 2) + "\n");
console.log(`Wrote public/snapshot.json capturedAt=${capturedAt} examples=${examples.length}`);
