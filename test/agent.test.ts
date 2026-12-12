import assert from "node:assert/strict";
import test from "node:test";
import { analyzeToken, demoReport, isValidSolanaAddress, scoreReport } from "../src/agent.ts";
import { createAppServer } from "../src/server.ts";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

test("validates Solana base58 addresses by decoded length", () => {
  assert.equal(isValidSolanaAddress(USDC), true);
  assert.equal(isValidSolanaAddress("11111111111111111111111111111111"), true);
  assert.equal(isValidSolanaAddress("not-an-address"), false);
  assert.equal(isValidSolanaAddress("0OIl-invalid-base58"), false);
  assert.equal(isValidSolanaAddress("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"), false);
});

test("scores thin liquidity as risky", () => {
  const result = scoreReport({
    reserveUsd: 2_000,
    volume24hUsd: 20_000,
    marketCapUsd: 100_000,
    fdvUsd: 2_000_000,
    accountExists: true,
  });
  assert.ok(result.score < 35);
  assert.ok(result.flags.some((flag) => flag.includes("thin DEX liquidity")));
});

test("demo report is explicitly synthetic", () => {
  const report = demoReport(USDC);
  assert.equal(report.mode, "demo");
  assert.match(report.memo, /DEMO DATA/);
  assert.match(report.sources.join(" "), /synthetic sample/);
});

test("analyzeToken falls back to demo without an API key", async () => {
  const previous = process.env.COINGECKO_API_KEY;
  delete process.env.COINGECKO_API_KEY;
  try {
    const report = await analyzeToken(USDC);
    assert.equal(report.mode, "demo");
  } finally {
    if (previous) process.env.COINGECKO_API_KEY = previous;
  }
});

test("server smoke test serves health, UI, and demo analysis", async () => {
  const previous = process.env.COINGECKO_API_KEY;
  delete process.env.COINGECKO_API_KEY;
  const server = createAppServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}`;

    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.deepEqual(health, { ok: true, service: "tailscope-agent", mode: "demo" });

    const html = await fetch(base).then((r) => r.text());
    assert.match(html, /TailScope Agent/);
    assert.match(html, /DEMO MODE|Checking mode/);

    const report = await fetch(`${base}/api/analyze?mint=${USDC}`).then((r) => r.json());
    assert.equal(report.mode, "demo");
    assert.equal(report.mint, USDC);
    assert.ok(report.score >= 0 && report.score <= 100);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    if (previous) process.env.COINGECKO_API_KEY = previous;
  }
});

// --- Live-mode parsing, exercised with a mocked fetch (no real key/network) ---

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function installMockFetch(handler: (url: string, init: RequestInit) => Response) {
  const original = globalThis.fetch;
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (input: unknown, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>) {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return fn().finally(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

const TOKEN_BODY = {
  data: {
    type: "token",
    attributes: {
      name: "Mock Token",
      symbol: "MOCK",
      decimals: 6,
      price_usd: "1.25",
      fdv_usd: "1500000",
      total_reserve_in_usd: "250000",
      volume_usd: { h24: "50000" },
      market_cap_usd: "1200000",
    },
  },
  included: [
    { type: "pool", attributes: { address: "poolSmall", name: "MOCK / SOL", reserve_in_usd: "60000", volume_usd: { h24: "9000" }, price_change_percentage: { h24: "1.5" } } },
    { type: "pool", attributes: { address: "poolBig", name: "MOCK / USDC", reserve_in_usd: "190000", volume_usd: { h24: "41000" }, price_change_percentage: { h24: "-2.25" } } },
    { type: "token", attributes: { name: "not a pool" } },
  ],
};

test("live mode parses CoinGecko + Solana RPC responses (mocked)", async () => {
  const mock = installMockFetch((url, init) => {
    if (url.includes("/onchain/networks/solana/tokens/") && url.includes("include=top_pools")) return jsonResponse(TOKEN_BODY);
    if (url.endsWith("/info")) return jsonResponse({ data: { attributes: { name: "Mock Token", symbol: "MOCK" } } });
    if (url.includes("/token_price/")) return jsonResponse({ data: { attributes: { token_prices: { [USDC]: "1.25" } } } });
    const rpc = JSON.parse(String(init.body ?? "{}"));
    if (rpc.method === "getAccountInfo") {
      return jsonResponse({ jsonrpc: "2.0", id: "tailscope", result: { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", executable: false, lamports: 1461600 } } });
    }
    if (rpc.method === "getTokenSupply") {
      return jsonResponse({ jsonrpc: "2.0", id: "tailscope", result: { value: { uiAmountString: "1200000", decimals: 6 } } });
    }
    return jsonResponse({ error: "unexpected" }, 500);
  });
  try {
    await withEnv({ COINGECKO_API_KEY: "mock-key-for-tests", COINGECKO_API_KEY_TYPE: undefined, COINGECKO_API_BASE_URL: undefined }, async () => {
      const report = await analyzeToken(USDC);
      assert.equal(report.mode, "live");
      assert.equal(report.token.symbol, "MOCK");
      assert.equal(report.token.priceUsd, 1.25);
      assert.equal(report.token.totalReserveUsd, 250_000);
      assert.equal(report.solana.accountExists, true);
      assert.equal(report.solana.supplyUi, "1200000");
      assert.equal(report.topPools.length, 2);
      assert.equal(report.topPools[0].address, "poolBig"); // sorted by reserve desc
      assert.match(report.memo, /Market data|CoinGecko reports/);
      assert.ok(!report.memo.includes("DEMO DATA"));
    });
    const cgCalls = mock.calls.filter((c) => c.url.includes("coingecko"));
    assert.equal(cgCalls.length, 3);
    for (const call of cgCalls) {
      assert.ok(call.url.startsWith("https://pro-api.coingecko.com/api/v3/"), call.url);
      assert.equal((call.init.headers as Record<string, string>)["x-cg-pro-api-key"], "mock-key-for-tests");
    }
  } finally {
    mock.restore();
  }
});

test("demo key type switches host and auth header (mocked)", async () => {
  const mock = installMockFetch((url) => {
    if (url.includes("include=top_pools")) return jsonResponse(TOKEN_BODY);
    return jsonResponse({}, 404);
  });
  try {
    await withEnv({ COINGECKO_API_KEY: "mock-key-for-tests", COINGECKO_API_KEY_TYPE: "demo", COINGECKO_API_BASE_URL: undefined }, async () => {
      const report = await analyzeToken(USDC);
      assert.equal(report.mode, "live");
      // info/price/RPC all failed in this mock: report still produced, gaps labeled
      assert.equal(report.solana.accountExists, null);
      assert.ok(report.flags.some((f) => f.includes("could not be confirmed")));
    });
    const cgCalls = mock.calls.filter((c) => c.url.includes("coingecko"));
    assert.ok(cgCalls.length >= 1);
    for (const call of cgCalls) {
      assert.ok(call.url.startsWith("https://api.coingecko.com/api/v3/"), call.url);
      assert.equal((call.init.headers as Record<string, string>)["x-cg-demo-api-key"], "mock-key-for-tests");
    }
  } finally {
    mock.restore();
  }
});

test("live mode surfaces a generic error when the main CoinGecko call fails", async () => {
  const mock = installMockFetch(() => jsonResponse({ error: "sensitive upstream detail" }, 401));
  try {
    await withEnv({ COINGECKO_API_KEY: "mock-key-for-tests", COINGECKO_API_KEY_TYPE: undefined }, async () => {
      await assert.rejects(analyzeToken(USDC), (error: Error) => {
        assert.match(error.message, /CoinGecko request failed \(401\)/);
        assert.ok(!error.message.includes("sensitive upstream detail"));
        return true;
      });
    });
  } finally {
    mock.restore();
  }
});

test("whitespace-only API key is demo mode in agent and health check", async () => {
  await withEnv({ COINGECKO_API_KEY: "   " }, async () => {
    const report = await analyzeToken(USDC);
    assert.equal(report.mode, "demo");
    const server = createAppServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const health = await fetch(`http://127.0.0.1:${address.port}/api/health`).then((r) => r.json());
      assert.equal(health.mode, "demo");
      const method = await fetch(`http://127.0.0.1:${address.port}/api/health`, { method: "POST" });
      assert.equal(method.status, 405);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
