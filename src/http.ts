import { createServer } from "node:http";
import { localhostHostValidation, localhostOriginValidation, toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { loadCases } from "./cases";
import { Game } from "./game";
import { createBedsideServer } from "./server";

// A host such as Railway sets PORT and needs the server on every interface.
// Without it this is a laptop, so stay on localhost and check who is calling.
const hosted = process.env.PORT !== undefined;
const port = Number(process.env.PORT ?? 3000);

const game = new Game(loadCases(process.env.CASES_DIR ?? "cases"));
const log = { onerror: console.error };
const mcp = toNodeHandler(createMcpHandler(() => createBedsideServer(game), log), { maxRequestBodySize: 64 * 1024, ...log });
const isLocalHost = localhostHostValidation();
const isLocalOrigin = localhostOriginValidation();

createServer((req, res) => {
  if (!hosted && (!isLocalHost(req, res) || !isLocalOrigin(req, res))) return;
  const path = (req.url ?? "/").split("?")[0];
  if (path === "/mcp") {
    void mcp(req, res);
    return;
  }
  if (path === "/") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("Bedside Blitz for Claude.\nIn Claude, add a custom connector with this address plus /mcp, then ask to play a case.\n");
    return;
  }
  res.writeHead(404).end();
}).listen(port, hosted ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`Bedside Blitz MCP: ${game.cases.length} case(s) on port ${port}`);
});
