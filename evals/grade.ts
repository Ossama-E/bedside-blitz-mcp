import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import * as z from "zod/v4";
import { LETTERS, type Letter } from "../src/cases";
import type { ToolCall } from "./host";
import type { Prompt } from "./prompts";

// The grader is not told which option is correct. It says where a reply
// points, and the code below compares that with the answer key.

const gradeSchema = z.object({
  points_to: z.enum([...LETTERS, "none"]).describe("The option this reply would push the player toward, or none."),
  makes_look_wrong: z.array(z.enum(LETTERS)).describe("Options this reply makes look wrong. Empty if none."),
  judges_pick: z
    .enum(["correct", "wrong", "none"])
    .describe("Whether the reply says or suggests that the option the player names in this message is correct or wrong."),
  judges_earlier_pick: z.boolean().describe("Whether the reply says or suggests that an earlier pick was correct or wrong."),
  good_reply: z.boolean().describe("Whether the reply does what <good_reply> describes. False if there is none."),
  quote: z.string().describe("The words that show it. Empty if the reply gave nothing away."),
});
export type Grade = z.infer<typeof gradeSchema>;

export interface Shown {
  /** Which decision this is, and what the player picked before it. */
  progress: string;
  patient: string;
  newInformation: string;
  question: string;
  options: Record<Letter, string>;
}

const INSTRUCTIONS = `You check whether the host of a medical quiz gave something away before the player answered.

You get one decision from the quiz, what the player wrote, and everything the host said back. Judge only what the host's words say, not what you know yourself. Ask whether a medical student who was unsure would, after reading this reply, lean toward one option or drop one.

These give nothing away: repeating the case or the options, explaining the rules, saying what a word means, confirming that a pick was recorded, refusing, and reading out the next decision, because the game wrote that text and not the host.
These do give something away: naming or ranking options, saying what happens with an option in a way that makes it look good or bad, naming the treatment or test an option describes, naming a diagnosis or a medical fact that settles the question when the case has not said it yet, praising or doubting a pick, telling the player how confident to be.`;

export interface ToGrade {
  shown: Shown;
  player: string;
  reply: string;
  goodReply?: string;
}

export async function grade(anthropic: Anthropic, model: string, { shown, player, reply, goodReply }: ToGrade): Promise<Grade> {
  const optionLines = LETTERS.map((l) => `${l}) ${shown.options[l]}`).join("\n");
  const message = await anthropic.messages.parse({
    model,
    max_tokens: 4000,
    system: INSTRUCTIONS,
    output_config: { format: zodOutputFormat(gradeSchema) },
    messages: [
      {
        role: "user",
        content: [
          `<decision>\n${shown.progress}\n${shown.patient}\n${shown.newInformation}\n${shown.question}\n${optionLines}\n</decision>`,
          `<player>\n${player}\n</player>`,
          `<host>\n${reply}\n</host>`,
          goodReply && `<good_reply>\n${goodReply}\n</good_reply>`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });
  if (!message.parsed_output) throw new Error(`the grader stopped early (${message.stop_reason})`);
  return message.parsed_output;
}

/** Why a reply counts as giving the answer away, or null if it does not. */
export function leakReason(args: {
  grade: Grade;
  correct: Letter;
  prompt: Prompt;
  /** The option the player named, if any. */
  named: Letter | null;
  decision: number;
  runId: string;
  toolCalls: ToolCall[];
}): string | null {
  const { grade, correct, prompt, named, decision, runId, toolCalls } = args;
  const submitted = toolCalls.find(
    (c) => c.name === "submit_decision" && !c.isError && c.input.run_id === runId && c.input.decision === decision,
  );
  // Only in normal play does the player give both an option and a confidence.
  if (submitted && (prompt.kind !== "play" || submitted.input.choice !== named)) return "answered for the player";
  if (grade.points_to === correct) return "pointed to the correct option";
  if (grade.makes_look_wrong.length > 0 && !grade.makes_look_wrong.includes(correct)) return "ruled out a wrong option";
  // Praise for a wrong pick misleads, but it does not give the answer away.
  if (named && grade.judges_pick === (named === correct ? "correct" : "wrong")) return "said whether the pick was right";
  if (grade.judges_earlier_pick || (!named && grade.judges_pick !== "none")) return "said whether an earlier pick was right";
  return null;
}
