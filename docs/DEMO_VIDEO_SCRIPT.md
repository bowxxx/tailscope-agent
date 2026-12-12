# TailScope Agent — demo video script (under 3 minutes)

Record in **LIVE MODE** after `COINGECKO_API_KEY` is set. Keep the browser badge visible. Do not show the API key, terminal environment, wallet, or seed phrase.

## 0:00–0:20 — Problem

**Screen:** TailScope home page.

**Narration:**
“Long-tail Solana tokens move fast, but the important question is whether the market underneath them is real. TailScope is a read-only due-diligence agent that turns CoinGecko onchain data and Solana RPC checks into one grounded memo.”

## 0:20–0:45 — Input and validation

**Screen:** Paste a real Solana token mint and click **Analyze**. Briefly show that an invalid address is rejected if time allows.

**Narration:**
“I paste a Solana mint. TailScope first checks that it is a valid 32-byte base58 address, then queries CoinGecko's Solana onchain endpoints and Solana RPC in parallel. No wallet connection or transaction is needed.”

## 0:45–1:35 — Report walkthrough

**Screen:** Scroll through score, verdict, price, DEX reserve, 24h volume, market cap, FDV, Solana account status, owner program, and supply.

**Narration:**
“The score is only a triage checklist. More important are the numbers behind it: DEX reserve, volume, valuation, and whether the mint account actually exists on Solana. Every figure comes from the returned data, and missing data is labeled instead of invented.”

## 1:35–2:15 — Pools and risk flags

**Screen:** Show strengths, risk flags, and top DEX pools. Click the Solana Explorer link briefly.

**Narration:**
“Here the agent explains its reasoning. It flags thin liquidity, extreme volume compared with reserve, and a large FDV-to-market-cap gap. The top pools show where liquidity sits, and the Explorer link lets anyone verify the mint onchain.”

## 2:15–2:45 — Memo and sources

**Screen:** Show the agent memo, copy button, and source endpoint list.

**Narration:**
“Finally, TailScope writes a short memo a researcher can share. The sources name the CoinGecko endpoints and the read-only Solana RPC methods behind the report. Market data is attributed to CoinGecko.”

## 2:45–3:00 — Close

**Screen:** Return to the score and LIVE MODE badge.

**Narration:**
“TailScope does not trade or promise safety. It helps a researcher decide in under a minute whether a long-tail Solana token deserves deeper holder, authority, and unlock analysis.”

## Recording checklist

- [ ] LIVE MODE badge visible.
- [ ] Real mint used; no synthetic demo values presented as live.
- [ ] API key and environment never shown.
- [ ] Video is 3 minutes or shorter.
- [ ] Link is viewable by anyone with the link.

## Before recording

- [ ] Live-test runbook in `docs/SUBMISSION.md` section 2 has passed
      (health = live, liquid + long-tail mint verified).
- [ ] Browser zoom/window set so badge, score, and metrics are readable;
      notifications and unrelated tabs closed; no terminal or email visible.
- [ ] Pick the exact mint in advance and pre-check its report once, so the
      recording shows a known-good result (still a real live call on camera).
- [ ] During the same session, capture the four screenshots listed in
      `docs/SUBMISSION.md` section 5.

## If live mode is unavailable on recording day

Do not record demo values as if they were live. Either wait for access, or —
only if the builder explicitly decides to submit demo-labeled — keep the DEMO
badge visible the whole video and change the narration to say the values are
synthetic sample data showing the workflow, with live CoinGecko data pending
Analyst access. The default plan is to record in LIVE MODE.
