const form = document.querySelector("#analyzeForm");
const statusEl = document.querySelector("#status");
const resultEl = document.querySelector("#result");
const modeBadge = document.querySelector("#modeBadge");

const money = (value) => value === null || value === undefined
  ? "Not returned"
  : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 1 ? 6 : 2 }).format(value);

const ratio = (value, suffix = "x") => value === null || value === undefined
  ? "Not returned"
  : `${value.toFixed(2)}${suffix}`;

function setList(id, items, emptyText) {
  const list = document.querySelector(id);
  list.replaceChildren();
  const values = items && items.length ? items : [emptyText];
  for (const item of values) {
    const li = document.createElement("li");
    li.textContent = item;
    list.append(li);
  }
}

let serverMode = null; // "live" | "demo" when the Node server answers, else static hosting
let snapshot = null;
let lastReport = null;

async function loadSnapshot() {
  if (!snapshot) {
    const r = await fetch("snapshot.json");
    if (!r.ok) throw new Error("snapshot unavailable");
    snapshot = await r.json();
  }
  return snapshot;
}

function renderExamples(snap) {
  const wrap = document.querySelector("#examples");
  wrap.replaceChildren();
  const examples = snap.examples && snap.examples.length
    ? snap.examples
    : Object.keys(snap.reports).map((mint) => ({ mint, label: snap.reports[mint].token.symbol }));
  for (const example of examples) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = example.label;
    chip.addEventListener("click", () => {
      document.querySelector("#mint").value = example.mint;
      form.requestSubmit();
    });
    wrap.append(chip);
  }

  const tbody = document.querySelector("#compareTable tbody");
  tbody.replaceChildren();
  for (const example of examples) {
    const report = snap.reports[example.mint];
    if (!report) continue;
    const tr = document.createElement("tr");
    tr.tabIndex = 0;
    tr.title = "Open full report";
    const cells = [
      `${report.token.name} (${report.token.symbol})`,
      money(report.token.priceUsd),
      money(report.token.totalReserveUsd),
      ratio(report.derived && report.derived.volumeToReserve),
      `${report.score}/100`,
      report.verdict,
    ];
    for (const text of cells) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    const open = () => {
      document.querySelector("#mint").value = example.mint;
      form.requestSubmit();
    };
    tr.addEventListener("click", open);
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    tbody.append(tr);
  }
  document.querySelector("#compareCard").hidden = !examples.length;
}

async function loadMode() {
  try {
    const health = await fetch("api/health").then((r) => {
      if (!r.ok) throw new Error("health check failed");
      return r.json();
    });
    serverMode = health.mode;
    modeBadge.textContent = health.mode === "live"
      ? "LIVE MODE — CoinGecko API key detected (server-side)"
      : "DEMO MODE — synthetic sample data, not live market data";
    modeBadge.classList.toggle("live", health.mode === "live");
  } catch {
    // Static hosting (e.g. GitHub Pages): no server, so no API key can be
    // used safely. Serve clearly labeled snapshots of real CoinGecko data
    // captured server-side; live analysis of any mint runs locally.
    try {
      const snap = await loadSnapshot();
      modeBadge.textContent = `SNAPSHOT DEMO — real CoinGecko data captured ${snap.capturedAt}; run locally with your own key for live`;
      modeBadge.classList.add("live");
    } catch {
      modeBadge.textContent = "Mode check failed";
    }
  }
  // Example chips + comparison come from the snapshot in both modes.
  try {
    renderExamples(await loadSnapshot());
  } catch {
    document.querySelector("#examplesHint").textContent =
      "Paste any Solana mint above. (Captured examples unavailable in this deployment.)";
  }
}

async function analyze(mint) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) {
    throw new Error("Enter a valid 32-byte Solana mint/address in base58 format.");
  }
  if (serverMode) {
    const response = await fetch(`api/analyze?mint=${encodeURIComponent(mint)}`);
    const report = await response.json();
    if (!response.ok) throw new Error(report.error || "Analysis failed");
    return report;
  }
  const snap = await loadSnapshot();
  const report = snap.reports[mint];
  if (!report) {
    const names = (snap.examples || []).map((e) => e.label).join("; ");
    throw new Error(
      `Static demo: this mint has no captured snapshot. Captured examples: ${names || "see chips above"}. ` +
      "Or run the Node server locally with your own CoinGecko key for live analysis of any mint.",
    );
  }
  return report;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const mint = document.querySelector("#mint").value.trim();
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  statusEl.className = "";
  statusEl.textContent = "Agent is checking CoinGecko pools and Solana RPC…";
  resultEl.hidden = true;

  try {
    const report = await analyze(mint);
    lastReport = report;

    document.querySelector("#tokenMeta").textContent =
      `${report.mode.toUpperCase()} · ${report.token.symbol} · ${report.mint}`;
    document.querySelector("#tokenName").textContent = report.token.name;
    document.querySelector("#verdict").textContent = report.verdict;
    document.querySelector("#recommendation").textContent = report.recommendation || "";
    document.querySelector("#score").textContent = report.score;
    const explorer = document.querySelector("#explorer");
    explorer.href = report.explorerUrl;

    const derived = report.derived || {};
    const metrics = [
      ["Price", money(report.token.priceUsd)],
      ["DEX reserve", money(report.token.totalReserveUsd)],
      ["24h volume", money(report.token.volume24hUsd)],
      ["Volume / reserve", ratio(derived.volumeToReserve)],
      ["Market cap", money(report.token.marketCapUsd)],
      ["FDV", money(report.token.fdvUsd)],
      ["FDV / market cap", ratio(derived.fdvToMarketCap)],
      ["Top pool share", derived.topPoolSharePct === null || derived.topPoolSharePct === undefined
        ? "Not returned" : `${derived.topPoolSharePct.toFixed(1)}%`],
      ["Solana account", report.solana.accountExists === null ? "Unknown" : report.solana.accountExists ? "Exists" : "Not found"],
      ["Owner program", report.solana.ownerProgram || "Not returned"],
      ["Token supply", report.solana.supplyUi || "Not returned"],
      ["Decimals", report.token.decimals === null || report.token.decimals === undefined ? "Not returned" : String(report.token.decimals)],
    ];
    const grid = document.querySelector("#metrics");
    grid.replaceChildren();
    for (const [label, value] of metrics) {
      const card = document.createElement("div");
      card.className = "metric";
      const span = document.createElement("span");
      span.textContent = label;
      const strong = document.createElement("strong");
      strong.textContent = value;
      card.append(span, strong);
      grid.append(card);
    }

    const breakdown = document.querySelector("#breakdown");
    breakdown.replaceChildren();
    for (const item of report.scoreBreakdown || []) {
      const row = document.createElement("div");
      row.className = "breakRow";
      const left = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = item.label;
      const detail = document.createElement("span");
      detail.textContent = item.detail;
      left.append(title, detail);
      const points = document.createElement("span");
      points.className = item.points > 0 ? "points pos" : item.points < 0 ? "points neg" : "points";
      points.textContent = item.points > 0 ? `+${item.points}` : String(item.points);
      row.append(left, points);
      breakdown.append(row);
    }

    setList("#strengths", report.strengths, "No clear strengths from returned data.");
    setList("#flags", report.flags, "No checklist flags from returned data.");
    setList("#nextChecks", report.nextChecks, "Verify holders, authorities, and unlocks.");
    setList("#agentSteps", report.agentSteps, "Steps not recorded for this report.");
    setList("#sources", report.sources, "No sources returned.");

    const pools = document.querySelector("#pools");
    pools.replaceChildren();
    if (!report.topPools.length) pools.textContent = "No top pools returned.";
    for (const pool of report.topPools) {
      const row = document.createElement("div");
      row.className = "pool";
      const left = document.createElement("strong");
      left.textContent = pool.name || pool.address || "Unnamed pool";
      const right = document.createElement("span");
      const change = pool.priceChange24hPct === null || pool.priceChange24hPct === undefined
        ? ""
        : ` · 24h ${pool.priceChange24hPct >= 0 ? "+" : ""}${pool.priceChange24hPct.toFixed(2)}%`;
      right.textContent = `Reserve ${money(pool.reserveUsd)} · 24h vol ${money(pool.volume24hUsd)}${change}`;
      row.append(left, right);
      pools.append(row);
    }

    document.querySelector("#memo").textContent = report.memo;
    document.querySelector("#disclaimer").textContent = report.disclaimer;
    resultEl.hidden = false;
    statusEl.textContent = report.mode === "demo"
      ? "Demo report generated. Add COINGECKO_API_KEY for live CoinGecko data."
      : report.mode === "snapshot"
        ? `Snapshot report from real CoinGecko + Solana RPC data captured ${report.generatedAt}. Run locally with your own key for live data.`
        : "Live report generated from CoinGecko + Solana RPC.";
  } catch (error) {
    statusEl.className = "error";
    statusEl.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#copyMemo").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(document.querySelector("#memo").textContent);
    statusEl.textContent = "Memo copied.";
  } catch {
    statusEl.textContent = "Copy failed in this browser context — select the memo text manually.";
  }
});

document.querySelector("#downloadMemo").addEventListener("click", () => {
  if (!lastReport) return;
  const r = lastReport;
  const md = [
    `# TailScope memo — ${r.token.name} (${r.token.symbol})`,
    "",
    `- Mode: ${r.mode} (generated ${r.generatedAt})`,
    `- Mint: ${r.mint}`,
    `- Explorer: ${r.explorerUrl}`,
    `- Score: ${r.score}/100`,
    `- Verdict: ${r.verdict}`,
    `- Recommendation: ${r.recommendation}`,
    "",
    r.memo,
    "",
    "## Score breakdown",
    ...(r.scoreBreakdown || []).map((i) => `- ${i.label}: ${i.points > 0 ? "+" : ""}${i.points} — ${i.detail}`),
    "",
    "## Strengths",
    ...(r.strengths.length ? r.strengths.map((s) => `- ${s}`) : ["- None from returned data."]),
    "",
    "## Risk flags",
    ...(r.flags.length ? r.flags.map((s) => `- ${s}`) : ["- None from returned data."]),
    "",
    "## Next checks",
    ...(r.nextChecks || []).map((s) => `- ${s}`),
    "",
    "## Sources",
    ...r.sources.map((s) => `- ${s}`),
    "",
    r.disclaimer,
    "",
  ].join("\n");
  const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `tailscope-${r.token.symbol.toLowerCase()}-memo.md`;
  a.click();
  URL.revokeObjectURL(url);
  statusEl.textContent = "Memo downloaded as Markdown.";
});

loadMode().then(() => {
  const params = new URLSearchParams(location.search);
  const mint = params.get("mint");
  if (mint) document.querySelector("#mint").value = mint;
  if (params.get("autorun") === "1") form.requestSubmit();
});
