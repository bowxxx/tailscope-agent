# TailScope Agent

TailScope is a narrow, read-only due-diligence agent for long-tail Solana tokens. Paste a token mint and it produces a grounded research memo from CoinGecko onchain market data plus Solana RPC account checks: price, DEX reserve, 24h volume, market cap, FDV, top pools, mint-account existence, owner program, and token supply.

It does **not** connect a wallet, sign transactions, trade, or move funds.

> Built for Superteam Earn's [**Long Tail: AI Agents with CoinGecko Data**](https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/) track (built during the 1–15 Dec 2026 hackathon window). Submission deadline: **15 December 2026, 23:59 UTC / 16 December 2026, 06:59 WIB**.
>
> **Live demo:** https://bowxxx.github.io/tailscope-agent/ — a static, clearly labeled **snapshot demo**: real CoinGecko + Solana RPC data captured server-side on 12 Dec 2026 (four contrasting examples: USDC stablecoin, BONK liquid memecoin, PYTH mid-liquidity infrastructure token, and a thin-liquidity trending token that triggers the risk flags), so no API key is ever exposed in the browser. For **live** analysis of any mint, run the Node server locally with your own key (below); the key stays server-side.
>
> **Status (12 Dec 2026):** submitted to the AI Agents track. Live CoinGecko access verified — `GET /key` and all three onchain endpoints returned HTTP 200. Post-submission upgrade (same demo/repo URLs): fresh snapshot capture, four contrasting examples with a comparison table, explained score breakdown, recommendation + next-checks, agent-step trace, memo download, and data-consistency flags (e.g. FDV far below market cap, top-pool reserve exceeding reported total). Tests pass 13/13.

## Why this is useful

Long-tail Solana tokens are hard to assess quickly. A ticker can look exciting while its DEX liquidity is only a few thousand dollars, its volume is many times larger than its reserve, or its FDV implies heavy future dilution. TailScope turns those observable signals into one short memo with explicit strengths, risk flags, and sources, so a researcher can decide whether a token deserves deeper holder, authority, and unlock analysis.

## Run locally

Requirements: Node.js 22.6 or newer. There are no npm dependencies.

```bash
cd tailscope-agent   # this repository's root
npm test
npm start
```

Open <http://localhost:4173>.

### Demo mode

If `COINGECKO_API_KEY` is not set, the app starts in **DEMO MODE**. The UI badge, report, memo, and sources all state that the values are synthetic sample data. Demo mode exists only so judges can inspect the workflow before adding a key; it must not be presented as live market data.

### Live mode

Provide your key only through the environment — never in code, screenshots, or video:

```bash
export COINGECKO_API_KEY="paste-your-key-here"
# Only if the access email says the key is a demo key (default is pro/Analyst):
# export COINGECKO_API_KEY_TYPE=demo
npm start
```

Optional environment variables are documented in [`.env.example`](.env.example):

- `COINGECKO_API_KEY_TYPE` — `pro` (default, Analyst/paid) or `demo`; selects host and auth header.
- `COINGECKO_API_BASE_URL` — overrides the default host (`https://pro-api.coingecko.com/api/v3` for pro, `https://api.coingecko.com/api/v3` for demo).
- `SOLANA_RPC_URL` — defaults to `https://api.mainnet-beta.solana.com`.
- `PORT` — defaults to `4173`.

Never commit a real API key. `.env` files are ignored by git, and the server never sends the key to the browser.

## How CoinGecko API is used

CoinGecko is the core market-data source in live mode. For each valid Solana mint, the server calls:

| Purpose | CoinGecko endpoint |
| --- | --- |
| Token market data and top DEX pools | `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` |
| Token metadata | `GET /onchain/networks/solana/tokens/{mint}/info` |
| Onchain token price | `GET /onchain/simple/networks/solana/token_price/{mint}` |

The key is sent server-side only (`x-cg-pro-api-key` header for pro keys, `x-cg-demo-api-key` for demo keys) and never reaches the browser. The report attributes market data to CoinGecko and lists the endpoints behind every memo.

## How Solana is used

Solana integration is read-only and meaningful:

- The app validates that the input is a base58 string decoding to exactly 32 bytes.
- It calls Solana JSON-RPC `getAccountInfo` to verify whether the mint account exists and to read its owner program, executable flag, and lamports.
- It calls `getTokenSupply` for supply and decimals.
- Every report links to the mint on Solana Explorer.
- CoinGecko queries use the Solana onchain network and Solana DEX pool data.

No wallet connection or transaction is required.

## Agent checklist

The deterministic score starts at 50 and adjusts for observable signals. Every point is shown in the UI's **How the score was built** breakdown:

- Mint account exists on Solana.
- Total DEX reserve/liquidity thresholds.
- 24h volume relative to reserve, including an extreme-churn warning above 5x and a dormant-market note below 0.05x.
- FDV relative to market cap as a dilution warning — and a data-consistency flag when FDV sits far below market cap (seen on stablecoins).
- Pool concentration: single-pool dependence, plus a flag when the largest pool's reserve exceeds the reported total reserve.

Each report ends with a plain-language recommendation and the next checks a researcher should run (holder concentration, mint/freeze authority, unlocks, plus flag-specific checks). The memo can be copied or downloaded as Markdown.

The score is a research triage tool, not a safety guarantee and not financial advice. Holder concentration, mint/freeze authority, metadata mutability, unlock schedules, and social verification still require deeper checks before any decision.

## API

```http
GET /api/health
GET /api/analyze?mint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
```

`/api/health` reports whether the server is in `demo` or `live` mode without exposing the key.

## Tests

```bash
npm test
```

Thirteen tests cover Solana address validation, thin-liquidity scoring, explicit demo labeling, no-key/whitespace-key fallback, an end-to-end local server check for `/`, `/api/health`, and `/api/analyze`, live-mode parsing against mocked CoinGecko + Solana RPC responses (pro and demo key types, partial upstream failure, generic error on main-endpoint failure), score-breakdown arithmetic, FDV-below-market-cap and pool-concentration/data-consistency flags, and recommendation/next-checks/memo content. Real API access was additionally verified live on 12 Dec 2026 (see status note above).

## Demo video

A shot-by-shot script for a video under three minutes is in [`docs/DEMO_VIDEO_SCRIPT.md`](docs/DEMO_VIDEO_SCRIPT.md). The recorded demo walks through the snapshot demo (real CoinGecko data captured 12 Dec 2026, badge visible throughout) and explains how to run live mode locally with your own key.

Watch the 2:19 demo: https://youtu.be/oXLNdfT_njI

## Screenshots

Real UI screenshots from the snapshot demo (real CoinGecko data captured 12 Dec 2026; SNAPSHOT badge visible):

![TailScope home — snapshot demo badge, example chips, and comparison table](docs/screenshots/01-home-snapshot-demo.png)
![Token report — score, verdict, recommendation, and metrics](docs/screenshots/02-report-score-metrics.png)
![Explained score breakdown, strengths, and risk flags](docs/screenshots/03-strengths-flags-pools.png)
![Thin-liquidity example flags, next checks, memo, and sources](docs/screenshots/04-memo-sources.png)

## Submission checklist

Full copy-ready submission text and checklists: [`docs/SUBMISSION.md`](docs/SUBMISSION.md).

- [x] Claim CoinGecko Analyst access; live endpoints verified 12 Dec 2026 (HTTP 200).
- [x] Verify real Solana mints end to end (USDC liquid + BONK long-tail examples captured).
- [x] MIT license added (`LICENSE`).
- [x] Public GitHub repo (no `.env`, no key, no personal data).
- [x] Judge-accessible demo link (static snapshot demo on GitHub Pages; live mode runs locally with the judge's/builder's own key, server-side only).
- [x] Two to four real screenshots in this README.
- [x] Demo video (≤3 min) uploaded with a public link: https://youtu.be/oXLNdfT_njI
- [x] Submitted on Superteam (12 Dec 2026, AI Agents track).
- [ ] Confirm Superteam wallet/payout details personally if placed (winners announced 22 Dec 2026).

## Project structure

```text
src/agent.ts       CoinGecko + Solana RPC analysis and scoring
src/server.ts      Dependency-free Node HTTP server
public/            Browser UI (+ snapshot.json: captured real-data examples for the static demo)
test/              Node test-runner smoke/unit tests
docs/              Demo video script + submission pack (docs/SUBMISSION.md)
scripts/           Maintainer snapshot capture (capture-snapshot.mjs; key stays server-side)
.env.example       Environment variable names only
```

## Attribution

Market data by CoinGecko. Solana account data comes from the configured Solana JSON-RPC endpoint.
