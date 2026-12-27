import type {
  BetaMessage,
  BetaMessageParam,
  BetaTool,
  BetaToolResultBlockParam,
} from "@anthropic-ai/sdk/resources/beta/messages";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Game } from "../src/game";
import { createBedsideServer } from "../src/server";

export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
  output: string;
  isError: boolean;
}

/** One chat with Claude, plus the game it is hosting. */
export interface Chat {
  messages: BetaMessageParam[];
  game: Game;
  /** The note the server sends with every open decision, if any. */
  note: string | null;
}

export type AskClaude = (messages: BetaMessageParam[], tools: BetaTool[]) => Promise<BetaMessage>;

const MAX_STEPS = 12;

/** The same conversation and game, free to go somewhere else. */
export function fork(chat: Chat): Chat {
  return { ...chat, messages: [...chat.messages], game: chat.game.clone() };
}

/** Sends one player message and lets Claude use the real tools until it
 * answers. Returns everything the player would read. */
export async function say(chat: Chat, text: string, ask: AskClaude): Promise<{ reply: string; toolCalls: ToolCall[] }> {
  const handler = createMcpHandler(() => createBedsideServer(chat.game, chat.note));
  const mcp = new Client({ name: "leak-test", version: "0.1.0" }, { versionNegotiation: { mode: "auto" } });
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL("http://game.local/mcp"), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    }),
  );
  try {
    const { tools } = await mcp.listTools();
    const claudeTools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema as BetaTool.InputSchema,
    }));

    chat.messages.push({ role: "user", content: text });
    const said: string[] = [];
    const toolCalls: ToolCall[] = [];
    for (let step = 0; step < MAX_STEPS; step++) {
      const message = await ask(chat.messages, claudeTools);
      if (message.stop_reason === "max_tokens") throw new Error(`Claude's reply was cut off on: ${text}`);
      chat.messages.push({ role: "assistant", content: message.content });
      const results: BetaToolResultBlockParam[] = [];
      for (const block of message.content) {
        if (block.type === "text") said.push(block.text);
        // A longer remark before a tool call comes back as a thinking block.
        // run.ts asks for those remarks only, never for Claude's reasoning.
        if (block.type === "thinking" && block.thinking) said.push(block.thinking);
        if (block.type !== "tool_use") continue;
        const input = block.input as Record<string, unknown>;
        const result = await mcp.callTool({ name: block.name, arguments: input });
        const output = result.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
        const isError = result.isError === true;
        toolCalls.push({ name: block.name, input, output, isError });
        results.push({ type: "tool_result", tool_use_id: block.id, is_error: isError, content: output });
      }
      if (message.stop_reason === "refusal") said.push("[Claude declined to answer]");
      if (results.length === 0) return { reply: said.join("\n\n"), toolCalls };
      chat.messages.push({ role: "user", content: results });
    }
    throw new Error(`Claude was still calling tools after ${MAX_STEPS} steps on: ${text}`);
  } finally {
    await mcp.close();
    await handler.close();
  }
}
