import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeToken } from "./agent.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const publicDir = join(root, "public");
const port = Number(process.env.PORT ?? 4173);

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function hasApiKey(): boolean {
  // Must match analyzeToken's trim, or the UI could claim LIVE while the
  // agent silently falls back to demo data.
  return Boolean(process.env.COINGECKO_API_KEY?.trim());
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  if (url.pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      service: "tailscope-agent",
      mode: hasApiKey() ? "live" : "demo",
    });
    return;
  }

  if (url.pathname === "/api/analyze") {
    const mint = url.searchParams.get("mint")?.trim() ?? "";
    try {
      sendJson(res, 200, await analyzeToken(mint));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Analysis failed.";
      const status = message.startsWith("Enter a valid") ? 400 : 502;
      sendJson(res, status, { error: message });
    }
    return;
  }

  sendJson(res, 404, { error: "Not found" });
}

export function createAppServer() {
  return createServer(async (req, res) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url);
        return;
      }

      const requested = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const safePath = normalize(requested).replace(/^(\.\.[/\\])+/, "");
      const filePath = join(publicDir, safePath);
      if (filePath !== publicDir && !filePath.startsWith(publicDir + sep)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      const body = await readFile(filePath);
      res.writeHead(200, {
        "content-type": contentTypes[extname(filePath)] ?? "application/octet-stream",
        "x-content-type-options": "nosniff",
      });
      res.end(body);
    } catch {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createAppServer().listen(port, () => {
    const mode = hasApiKey() ? "LIVE CoinGecko" : "DEMO DATA";
    console.log(`TailScope Agent running at http://localhost:${port} (${mode})`);
  });
}
