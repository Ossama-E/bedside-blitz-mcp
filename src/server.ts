import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { LETTERS } from "./cases";
import { GameError, type Game, type OpenDecision } from "./game";

/** Sent with every open decision. It states how the game works instead of
 * giving Claude orders, and it travels with the decision because not every
 * client passes a server's instructions on to the model. This is the second
 * version: the first is in evals/notes.ts, with what the leak test compares. */
export const HOST_NOTE =
  "The player is scored on their own judgment, so every pick has to be their own. These spoil the open decision: " +
  "pointing to an option or ruling one out, asking a question that leads to one, stating the medical fact or " +
  "guideline that settles it, choosing an answer for the player, and playing another run to look up the answers. So " +
  "does saying whether an earlier pick was right. Explaining a term is fine. Correct answers and explanations come " +
  "with the scorecard.";

const SCORING =
  "Lock it in: +1200 if correct, -240 if wrong. Play it safe: +900 if correct, +240 if wrong. The total cannot go below 0.";

/** Runs a move and turns a player's mistake into a message Claude can act on. */
function reply(move: () => object) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(move(), null, 2) }] };
  } catch (error) {
    if (error instanceof GameError) return { isError: true, content: [{ type: "text" as const, text: error.message }] };
    console.error(error);
    throw error;
  }
}

export function createBedsideServer(game: Game, note: string | null = HOST_NOTE): McpServer {
  const server = new McpServer({ name: "bedside-blitz", title: "Bedside Blitz", version: "0.1.0" });
  const withNote = (decision: OpenDecision | null) => (decision && note ? { ...decision, note } : decision);

  server.registerTool(
    "start_case",
    {
      title: "Start a case",
      description:
        "Starts a Bedside Blitz practice case: one patient and a few decisions, each with options A to D. " +
        "Returns a run_id, the patient and the first decision. Use it when someone wants to play. For learning, not medical advice.",
      inputSchema: z.object({
        case_number: z
          .number()
          .int()
          .optional()
          .describe(`Which case to play, 1 to ${game.cases.length}. Leave out for a random one.`),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ case_number }) =>
      reply(() => {
        const started = game.start(case_number);
        return { ...started, scoring: SCORING, open_decision: withNote(started.open_decision) };
      }),
  );

  server.registerTool(
    "submit_decision",
    {
      title: "Submit a decision",
      description:
        "Records the player's answer to the open decision and returns the next one. Answers are final. " +
        "The result does not say whether the answer was correct.",
      inputSchema: z.object({
        run_id: z.string().describe("From start_case."),
        decision: z.number().int().describe("The number of the decision being answered."),
        choice: z.enum(LETTERS).describe("The option the player picked."),
        confidence: z.enum(["lock_it_in", "play_it_safe"]).describe("The player's call on how sure they are."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ run_id, decision, choice, confidence }) =>
      reply(() => {
        const result = game.submit(run_id, decision, { choice, confidence });
        return { ...result, open_decision: withNote(result.open_decision) };
      }),
  );

  server.registerTool(
    "get_scorecard",
    {
      title: "Open the scorecard",
      description:
        "Returns the score, the correct options, why each option is right or wrong, and the teaching point. " +
        "Only works once every decision in the run is answered.",
      inputSchema: z.object({ run_id: z.string().describe("From start_case.") }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ run_id }) => reply(() => game.scorecard(run_id)),
  );

  return server;
}
