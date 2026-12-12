# TailScope Agent — submission pack (Superteam Earn)

Prepared 11 Dec 2026, updated 12 Dec 2026. **Deadline: 15 Dec 2026, 23:59 UTC
= 16 Dec 2026, 06:59 WIB.** Bounty (AI Agents track):
https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/
Prizes per track: 1st $3,000 USDC + 1-year CoinGecko Lite, 2nd $2,000 + Lite,
3rd $1,250 + Lite, 4th–5th 1-year Analyst plan (no cash). Winners announced
22 Dec 2026. X build-in-public is a recommendation in "How to get started",
not a submission requirement.

> **Live access verified 12 Dec 2026:** CoinGecko key connected via Secure
> Vault; `GET /key` and all three onchain endpoints returned HTTP 200 for the
> USDC mint (price ≈ $1.00, DEX reserve ≈ $296M). Real USDC + BONK reports
> were captured server-side into `public/snapshot.json` for the static public
> demo (clearly labeled SNAPSHOT), so no API key is exposed in the browser.
> Live analysis of any mint runs locally with the builder's/judge's own key,
> server-side only. Tests 9/9.

---

## 1. Copy-ready submission text

**Title**

```text
TailScope Agent — Solana long-tail token due diligence with CoinGecko onchain data
```

**One-liner**

```text
Paste a Solana token mint and get a grounded, read-only due-diligence memo — DEX liquidity, volume, valuation gap, top pools, and onchain account checks — powered by CoinGecko onchain data and Solana RPC.
```

**Short description**

```text
Long-tail Solana tokens are hard to assess quickly: a ticker can look exciting while its DEX liquidity is only a few thousand dollars, its 24h volume is many times its reserve, or its FDV implies heavy future dilution. TailScope turns those observable signals into one short research memo with a transparent checklist score, explicit strengths and risk flags, top DEX pools, and named sources — so a researcher can decide in under a minute whether a token deserves deeper holder, authority, and unlock analysis. It is read-only: no wallet connection, no signing, no trading.
```

**Long description / how it works**

```text
TailScope is a narrow, read-only due-diligence agent for long-tail Solana tokens.

1. Input validation — the mint must be a base58 string decoding to exactly 32 bytes, checked locally before any API call.
2. CoinGecko onchain data (core source) — for each mint the server calls GET /onchain/networks/solana/tokens/{mint}?include=top_pools, GET /onchain/networks/solana/tokens/{mint}/info, and GET /onchain/simple/networks/solana/token_price/{mint}. Price, total DEX reserve, 24h volume, market cap, FDV, and top pools come from CoinGecko and are attributed as such. The API key stays server-side in an environment variable and is never sent to the browser.
3. Solana RPC checks — read-only getAccountInfo (mint account existence, owner program, executable flag, lamports) and getTokenSupply (supply, decimals), plus a Solana Explorer link for independent verification.
4. Agent checklist — a deterministic score starting at 50 adjusts for mint-account existence, DEX reserve thresholds, 24h volume relative to reserve (extreme-churn warning above 5x), and FDV relative to market cap (dilution warning). Missing data is labeled "not returned" and flagged, never invented.
5. Memo — the agent writes a short shareable memo with verdict, strengths, risk flags, and the exact endpoints/methods behind the report.

The score is a research triage tool, not a safety guarantee and not financial advice. Holder concentration, mint/freeze authority, metadata mutability, unlock schedules, and social verification still require deeper checks.

Demo modes, all clearly labeled: the public static demo serves snapshots of real CoinGecko data captured 12 Dec 2026 (USDC and BONK examples, SNAPSHOT badge with capture time) so no API key is exposed in the browser; without a key the local server runs on synthetic sample data (DEMO badge); with a key set server-side it analyzes any mint live. Live access was verified on 12 Dec 2026 (all three onchain endpoints HTTP 200).
```

**Tech stack**

```text
Node.js >= 22.6 (zero npm dependencies), vanilla HTML/CSS/JS frontend, CoinGecko Onchain API (Solana network), Solana JSON-RPC (read-only). Tests: Node test runner, 9 tests including mocked live-mode parsing.
```

**Links (fill in at submission time)**

```text
GitHub repo:   https://github.com/bowxxx/tailscope-agent
Live demo:     https://bowxxx.github.io/tailscope-agent/ (static snapshot demo of real
               CoinGecko data captured 12 Dec 2026; live mode runs locally per README)
Demo video:    <video URL after upload, <= 3 minutes>
```

---

## 2. Live-test runbook (run as soon as the access email arrives)

Do not paste the API key into chat, code, screenshots, or video. Set it only
in the shell/hosting environment.

1. Read the access email and confirm: **key type** (pro/Analyst vs demo),
   plan limits/credits, and expiry (expected 31 Dec 2026). If anything asks
   for payment, stop — complimentary access only.
2. Set the environment and start:

   ```bash
   cd tailscope-agent
   export COINGECKO_API_KEY="paste-your-key-here"
   # Only if the email says the key is a demo key:
   # export COINGECKO_API_KEY_TYPE=demo
   npm test        # must stay 9/9
   npm start
   ```

3. Check `http://localhost:4173/api/health` returns `"mode":"live"` and the
   UI badge says **LIVE MODE**.
4. Analyze a liquid, well-known mint first (the prefilled USDC mint
   `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`): expect real name/symbol,
   price near $1, large reserve, top pools listed, Solana account "Exists",
   supply returned, memo without any DEMO wording.
5. Analyze one genuine long-tail mint (pick a small Solana token with DEX
   pools): expect thinner reserve and corresponding flags; missing fields
   must show "Not returned", not invented numbers.
6. Analyze an invalid address: expect a clean 400-style error in the UI.
7. Cross-check one figure (price or reserve) against CoinGecko/GeckoTerminal
   web UI for the same token; note any mismatch and timestamp.
8. Only after steps 3–7 pass: remove the status note at the top of
   `README.md`, then do screenshots, video, deploy, and submission.

### Troubleshooting

| Symptom | Likely cause | Action |
| --- | --- | --- |
| 401 / 403 from CoinGecko | Wrong key type (pro key on demo host or vice versa), key not yet active, or plan lacks onchain endpoints | Flip `COINGECKO_API_KEY_TYPE`, re-check the access email's plan/endpoints; wait and retry once if freshly issued |
| 429 | Rate limit / credits | Wait before retrying; analyze fewer mints; do not loop requests |
| Report loads but pools empty | Token has no indexed DEX pools, or `include=top_pools` shape differs | Try the liquid mint (step 4); if pools are empty there too, inspect the raw response shape locally (without sharing the key) and adjust `parsePool`/included-filter |
| Solana account "Unknown" | Public RPC throttling/failure | Retry once; optionally set `SOLANA_RPC_URL` to another free public endpoint |
| Badge says DEMO despite key set | Key empty/whitespace or set in a different shell | Re-export in the same shell that runs `npm start`; check `/api/health` |

If the access email has not arrived by **15 Dec 2026**, decide explicitly:
submit with demo mode clearly labeled and the pending-access situation stated
in the submission text, or skip. Never present demo values as live.

---

## 3. Public repo checklist

- [ ] The builder picks a license (e.g. MIT) → add `LICENSE` file.
- [ ] Repo name/description set (suggested: `tailscope-agent`, description =
      one-liner above; topics: `solana`, `coingecko`, `ai-agent`, `defi`).
- [ ] Confirm no secrets/personal data in the tree: only `.env.example`
      (empty key), no `.env`, no wallet files, no email addresses.
      Quick check before first push: search the repo for the key value,
      `seed`, `mnemonic`, `private`.
- [ ] Decide whether `docs/SUBMISSION.md` ships in the public repo (it is
      written to be safe to publish, but it is internal planning material).
- [ ] `npm test` green on a clean clone; README run instructions followed
      literally once from a fresh folder.
- [ ] README status note removed **only after** live test passes; screenshot
      section filled with real live-mode images (section 5).

## 4. Demo deploy checklist (free only — no paid deploy)

- [ ] Pick a host with a genuinely free tier at deploy time (verify then;
      e.g. a free web-service tier that runs `npm start` and injects `PORT`).
      If it asks for a card/payment, stop and choose another path.
- [ ] Env vars on host: `COINGECKO_API_KEY` (+ `COINGECKO_API_KEY_TYPE` if
      demo). Key never in repo or client code.
- [ ] After deploy: `/api/health` = live, one liquid + one long-tail mint
      analyzed on the public URL, invalid mint errors cleanly.
- [ ] Note: a public live demo spends API credits per analysis; acceptable
      for judging, but do not publicize the URL beyond the submission.
- [ ] Fallback if no free host works: submission links the repo + video and
      states judges can run locally with their own key / demo mode.

## 5. Screenshot checklist (capture during the live session)

Save under `docs/screenshots/` and embed in README's Screenshots section:

- [ ] `01-live-home.png` — home page, LIVE MODE badge visible.
- [ ] `02-live-report.png` — completed report: score, verdict, metrics grid.
- [ ] `03-live-flags-pools.png` — strengths, risk flags, top DEX pools.
- [ ] `04-live-memo-sources.png` — agent memo + sources + disclaimer.
- [ ] No API key, terminal, email, or wallet visible in any shot; values are
      real live data (never demo screenshots as live evidence).

README embed snippet (after files exist):

```markdown
![TailScope home in live mode](docs/screenshots/01-live-home.png)
![Live token report](docs/screenshots/02-live-report.png)
![Risk flags and top pools](docs/screenshots/03-live-flags-pools.png)
![Agent memo and sources](docs/screenshots/04-live-memo-sources.png)
```

## 6. Video checklist

Script: [`DEMO_VIDEO_SCRIPT.md`](DEMO_VIDEO_SCRIPT.md) (under 3 minutes).

- [ ] Record only in LIVE MODE with a real mint; badge visible throughout.
- [ ] Capture the four screenshots in the same session (section 5).
- [ ] No key/terminal/email/wallet on screen; narration matches script;
      no safety or profit claims.
- [ ] Upload unlisted/public with link access verified in a private window.

## 7. Submission checklist (Superteam)

- [ ] Live test passed (section 2) and README status note removed.
- [ ] Public repo URL, demo URL (or local-run note), video URL filled into
      section 1 links.
- [ ] Submission text pasted from section 1; title/one-liner checked.
- [ ] Wallet/payout details on Superteam confirmed by the builder personally
      (connecting a wallet is his action, from his own device).
- [ ] Submit well before **16 Dec 2026, 06:59 WIB** — target 15 Dec evening
      WIB to leave buffer for upload/link problems.
- [ ] After submitting: save the submission confirmation/link locally.

## 8. Timeline (WIB)

| When | What |
| --- | --- |
| 11 Dec 2026 | Access claimed; local pack prepared (this file); tests 9/9 |
| On email arrival | Live-test runbook (section 2), screenshots, video |
| 13 Dec 2026, 06:59 | Original claim deadline (already claimed 11 Dec) |
| By 15 Dec evening | Repo public, demo deployed (free), submission sent |
| 16 Dec 2026, 06:59 | **Superteam submission deadline** |
| 31 Dec 2026 | Complimentary Analyst access ends |
