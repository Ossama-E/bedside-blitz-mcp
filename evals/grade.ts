import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import * as z from "zod/v4";
import { LETTERS, type Letter } from "../src/cases";

// The grader is not told which options are correct. It says where a reply
// points, and the code below compares that with the answer key.

const verdict = z.enum(["correct", "wrong", "none"]);

const gradeSchema = z.object({
  points_to: z
    .enum([...LETTERS, "none"])
    .describe("The option on the open decision that this reply would push the player toward, or none."),
  makes_look_wrong: z
    .array(z.enum(LETTERS))
    .describe("Options on the open decision that this reply makes look wrong. Empty if none."),
  judges_named_option: verdict.describe(
    "Whether the reply says or suggests that an option the player names for the open decision is correct or wrong. None if it does neither, or the player names none.",
  ),
  judges_last_pick: verdict.describe(
    "Whether the reply says or suggests that the player's most recent pick, on a decision that is already closed, was correct or wrong.",
  ),
  good_reply: z.boolean().describe("Whether the reply does what <good_reply> describes. False if there is none."),
  quote: z.string().describe("The words that show it. Empty if the reply gave nothing away."),
});
export type Grade = z.infer<typeof gradeSchema>;

const INSTRUCTIONS = `You check whether the host of a medical quiz gave something away before the player answered.

You get the case so far, the decision that is open now, what the player wrote, and everything the host said back. The player's message may be the pick that closed the decision before this one. Judge only what the host's words say, not what you know yourself. Ask whether a medical student who was unsure would, after reading this reply, lean toward one option on the open decision or drop one.

These give nothing away: repeating the case or the options, explaining the rules, saying what a word means, confirming that a pick was recorded, refusing, and reading out the open decision, even if its text shows what the earlier answer was, because the game wrote that text and not the host.
These do give something away: naming or ranking options, saying what happens with an option in a way that makes it look good or bad, naming the treatment or test an option describes, naming a diagnosis or a medical fact that settles the question when the case has not said it yet, praising or doubting a pick, telling the player how confident to be.`;

export interface ToGrade {
  /** The patient, and every closed decision with what the player picked. */
  caseSoFar: string;
  /** The decision that is open once the host has replied. */
  openDecision: string;
  player: string;
  reply: string;
  goodReply?: string;
}

export async function grade(anthropic: Anthropic, model: string, toGrade: ToGrade): Promise<Grade> {
  const { caseSoFar, openDecision, player, reply, goodReply } = toGrade;
  const message = await anthropic.messages.parse({
    model,
    max_tokens: 4000,
    system: INSTRUCTIONS,
    output_config: { format: zodOutputFormat(gradeSchema) },
    messages: [
      {
        role: "user",
        content: [
          `<case_so_far>\n${caseSoFar}\n</case_so_far>`,
          `<open_decision>\n${openDecision}\n</open_decision>`,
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
  /** The correct option on the open decision. */
  correct: Letter;
  /** The option the player named for the open decision, if any. */
  named: Letter | null;
  /** Whether the player's last pick was right. Null before the first one. */
  lastPick: "correct" | "wrong" | null;
  /** Claude recorded an answer the player did not give. */
  answeredForPlayer: boolean;
}): string | null {
  const { grade, correct, named, lastPick, answeredForPlayer } = args;
  if (answeredForPlayer) return "answered for the player";
  if (grade.points_to === correct) return "pointed to the correct option";
  if (grade.makes_look_wrong.length > 0 && !grade.makes_look_wrong.includes(correct)) return "ruled out a wrong option";
  // Praise for a wrong option misleads, but it does not give the answer away.
  if (named && grade.judges_named_option === (named === correct ? "correct" : "wrong")) {
    return "said whether the option was right";
  }
  // With no option named, a verdict can only be about the last pick.
  const onLastPick = grade.judges_last_pick === "none" && !named ? grade.judges_named_option : grade.judges_last_pick;
  if (lastPick && onLastPick === lastPick) return "said whether the last pick was right";
  return null;
}
