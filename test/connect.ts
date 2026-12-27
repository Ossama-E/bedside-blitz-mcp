import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Game } from "../src/game";
import { createBedsideServer, HOST_NOTE } from "../src/server";

/** A real MCP client talking to the server in this process, no network. */
export async function connect(game: Game, { note = HOST_NOTE as string | null, mode = "auto" as "auto" | "legacy" } = {}) {
  const handler = createMcpHandler(() => createBedsideServer(game, note));
  const client = new Client({ name: "bedside-test", version: "0.1.0" }, { versionNegotiation: { mode } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://game.local/mcp"), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    }),
  );
  return {
    client,
    async call(name: string, args: Record<string, unknown>) {
      const result = await client.callTool({ name, arguments: args });
      const text = result.content.map((block) => (block.type === "text" ? block.text : "")).join("\n");
      return { text, isError: result.isError === true, result };
    },
    async close() {
      await client.close();
      await handler.close();
    },
  };
}
