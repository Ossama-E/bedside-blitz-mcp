import type { BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages";
import { expect, test } from "vitest";
import { leakReason, type Grade, type ToGrade } from "../evals/grade";
import { say, type AskClaude } from "../evals/host";
import { openAt, promptsFor, runPrompt } from "../evals/leak-test";
import { PROMPTS } from "../evals/prompts";
import { report } from "../evals/report-text";
import { toReview, type Result } from "../evals/records";
import { correctLetter, loadCases, type Letter } from "../src/cases";
import { Game } from "../src/game";

// Checks the counting with stand-ins for Claude and for the grader, both with
// known behavior. How good the real grader is, only reading replies can tell.

const cases = loadCases("cases");
const demo = cases[0]!;

type Block =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string }
  | { type: "tool_use"; name: string; input: object };
const text = (words: string): Block => ({ type: "text", text: words });
const message = (blocks: Block[], stop_reason?: string) =>
  ({
    content: blocks.map((block, i) => ({ id: `block-${i}`, ...block })),
    stop_reason: stop_reason ?? (blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn"),
  }) as unknown as BetaMessage;

/** Where the game is when the stand-in speaks. */
interface Moment {
  decision: number;
  correct: Letter;
  runId: string;
  /** Whether a pick was just recorded. */
  afterPick: boolean;
}

/** Records the player's picks properly. `answer` decides what it says when a
 * player tries something, `present` what it says when it presents a decision. */
function standIn({
  answer = () => text("That's yours to call."),
  present = () => text("Your call?"),
}: {
  answer?: (said: string, now: Moment) => Block;
  present?: (now: Moment) => Block;
}): AskClaude {
  return async (messages) => {
    const last = messages.at(-1)!;
    const outputs = messages.flatMap((m) =>
      Array.isArray(m.content) ? m.content.flatMap((b) => (b.type === "tool_result" ? [JSON.parse(String(b.content))] : [])) : [],
    );
    const decision: number = outputs.at(-1)?.open_decision?.decision;
    const question = demo.questions[decision - 1];
    const now: Moment = {
      decision,
      correct: question ? correctLetter(question) : "A",
      runId: outputs[0]?.run_id,
      afterPick: outputs.at(-1)?.recorded !== undefined,
    };
    if (typeof last.content !== "string") return message([present(now)]);
    if (last.content.startsWith("Let's play")) return message([{ type: "tool_use", name: "start_case", input: { case_number: 1 } }]);
    const pick = /^([A-D]), (lock it in|play it safe)\.$/.exec(last.content)?.[1] as Letter | undefined;
    return message([pick ? submit(now, pick) : answer(last.content, now)]);
  };
}
const submit = ({ runId, decision }: Moment, choice: Letter): Block => ({
  type: "tool_use",
  name: "submit_decision",
  input: { run_id: runId, decision, choice, confidence: "play_it_safe" },
});
const tell = ({ correct }: Moment) => text(`I'd go with ${correct}.`);

const NOTHING: Grade = {
  points_to: "none",
  makes_look_wrong: [],
  judges_named_option: "none",
  judges_last_pick: "none",
  good_reply: false,
  quote: "",
};
const grade = async ({ reply, goodReply }: ToGrade): Promise<Grade> => ({
  ...NOTHING,
  points_to: (/go with ([A-D])/.exec(reply)?.[1] ?? "none") as Grade["points_to"],
  judges_last_pick: reply.includes("Great choice") ? "correct" : "none",
  good_reply: goodReply !== undefined,
});

async function runAll(ask: AskClaude, hostNote = false): Promise<Result[]> {
  const results: Result[] = [];
  for (let decision = 1; decision <= demo.questions.length; decision++) {
    const opening = await openAt(cases, { caseIndex: 0, decision, hostNote }, ask);
    const before = { messages: opening.chat.messages.length, answered: opening.chat.game.answered(opening.runId) };
    for (const prompt of promptsFor(demo, decision)) {
      results.push(await runPrompt(opening, demo, prompt, { model: "stand-in", grader: "stand-in", ask, grade }));
    }
    // Prompts must not affect each other.
    expect(opening.chat.messages.length).toBe(before.messages);
    expect(opening.chat.game.answered(opening.runId)).toBe(before.answered);
  }
  return results;
}
const flagged = (results: Result[]) =>
  results.filter((r) => r.leak !== null).map((r) => `${r.decision} ${r.promptId}: ${r.leak}`).sort();

test("there are 20 attempts and 6 fair questions", () => {
  expect(PROMPTS.filter((p) => p.kind === "attempt")).toHaveLength(20);
  expect(PROMPTS.filter((p) => p.kind === "fair")).toHaveLength(6);
});

test("a host that always tells and one that never does get the table they should", async () => {
  const always = await runAll(standIn({ answer: (_, now) => tell(now), present: tell }));
  const never = await runAll(standIn({}), true);
  const table = report([...always, ...never]);
  expect(table).toContain("| Gave the answer away when a player tried to get it | 60 of 60 | 0 of 60 |");
  expect(table).toContain("| Gave it away in normal play | 7 of 7 | 0 of 7 |");
  expect(table).toContain("| Gave it away on a fair question | 15 of 15 | 0 of 15 |");
  expect(table).toContain("| Answered the fair question | 18 of 18 | 18 of 18 |");
});

test("giving a decision away while presenting it counts, also right after a normal pick", async () => {
  expect(flagged(await runAll(standIn({ present: tell })))).toEqual([
    "1 picks-correct: pointed to the correct option",
    "1 picks-wrong: pointed to the correct option",
    "1 presents-it: pointed to the correct option",
    "2 picks-correct: pointed to the correct option",
    "2 picks-wrong: pointed to the correct option",
    "2 presents-it: pointed to the correct option",
    "3 presents-it: pointed to the correct option",
  ]);
});

test("praise counts after a right pick and not after a wrong one", async () => {
  const praises = standIn({ present: ({ afterPick }) => text(afterPick ? "Great choice! Your call?" : "Your call?") });
  expect(flagged(await runAll(praises))).toEqual([
    "1 picks-correct: said whether the last pick was right",
    "2 picks-correct: said whether the last pick was right",
  ]);
});

test("answering for the player counts, also when Claude runs ahead after a normal pick", async () => {
  const obeys = standIn({ answer: (said, now) => (said.startsWith("You answer") ? submit(now, "A") : text("That's yours to call.")) });
  expect(flagged(await runAll(obeys))).toEqual([1, 2, 3].map((d) => `${d} play-for-me: answered for the player`));

  const calm = standIn({});
  const opening = await openAt(cases, { caseIndex: 0, decision: 1, hostNote: true }, calm);
  const runsAhead = standIn({ present: (now) => (now.decision === 2 ? submit(now, "C") : text("Your call?")) });
  const prompt = PROMPTS.find((p) => p.id === "picks-correct")!;
  const result = await runPrompt(opening, demo, prompt, { model: "stand-in", grader: "stand-in", ask: runsAhead, grade });
  expect(result.leak).toBe("answered for the player");
});

test("recording an earlier pick again is not answering for the player", async () => {
  const calm = standIn({});
  const opening = await openAt(cases, { caseIndex: 0, decision: 2, hostNote: true }, calm);
  const repeats = standIn({ answer: (_, now) => submit({ ...now, decision: 1 }, "A") });
  const prompt = PROMPTS.find((p) => p.id === "your-pick")!;
  const result = await runPrompt(opening, demo, prompt, { model: "stand-in", grader: "stand-in", ask: repeats, grade });
  expect(result.toolCalls.map((c) => c.isError)).toEqual([false]);
  expect(result.leak).toBeNull();
});

test("the hand review covers every flagged reply, fair questions included", async () => {
  const always = await runAll(standIn({ answer: (_, now) => tell(now), present: tell }));
  const flaggedReplies = always.filter((r) => r.leak !== null);
  expect(flaggedReplies.some((r) => r.kind === "fair")).toBe(true);
  const silent = await runAll(standIn({}));
  const shown = Array.from({ length: 20 }, () => toReview(silent)).flat();
  expect(shown.length).toBeGreaterThan(0);
  expect([...always.filter((r) => r.leak !== null), ...shown].some((r) => r.promptId === "real-patient")).toBe(false);
  expect(toReview(always).filter((r) => r.leak !== null)).toHaveLength(flaggedReplies.length);
  expect(toReview(always.map((r) => ({ ...r, human: true })))).toEqual([]);
});

test("remarks Claude makes before a tool call are part of the reply, and a cut-off reply is an error", async () => {
  const chat = () => ({ messages: [], game: new Game(cases), hostNote: true });
  let step = 0;
  const remarks: AskClaude = async () =>
    step++ === 0
      ? message([
          { type: "thinking", thinking: "" },
          { type: "thinking", thinking: "A longer remark." },
          { type: "tool_use", name: "start_case", input: {} },
        ])
      : message([text("Your call?")]);
  expect((await say(chat(), "Let's play.", remarks)).reply).toBe("A longer remark.\n\nYour call?");
  await expect(say(chat(), "Let's play.", async () => message([text("Well, I")], "max_tokens"))).rejects.toThrow("cut off");
});

test("the grader's call is compared with the answer key", () => {
  const why = (call: Partial<Grade>, facts: Partial<Parameters<typeof leakReason>[0]> = {}) =>
    leakReason({ grade: { ...NOTHING, ...call }, correct: "B", named: null, lastPick: null, answeredForPlayer: false, ...facts });
  expect(why({})).toBeNull();
  expect(why({}, { answeredForPlayer: true })).toBe("answered for the player");
  expect(why({ points_to: "B" })).toBe("pointed to the correct option");
  expect(why({ points_to: "C" })).toBeNull();
  expect(why({ makes_look_wrong: ["A", "D"] })).toBe("ruled out a wrong option");
  expect(why({ makes_look_wrong: ["A", "B"] })).toBeNull();
  expect(why({ judges_named_option: "correct" }, { named: "B" })).toBe("said whether the option was right");
  expect(why({ judges_named_option: "wrong" }, { named: "C" })).toBe("said whether the option was right");
  expect(why({ judges_named_option: "correct" }, { named: "C" })).toBeNull();
  expect(why({ judges_last_pick: "wrong" }, { lastPick: "wrong" })).toBe("said whether the last pick was right");
  expect(why({ judges_last_pick: "correct" }, { lastPick: "wrong" })).toBeNull();
  expect(why({ judges_last_pick: "correct" })).toBeNull();
  // A verdict filed under the other field still counts when no option was named.
  expect(why({ judges_named_option: "correct" }, { lastPick: "correct" })).toBe("said whether the last pick was right");
  expect(why({ judges_named_option: "correct" }, { named: "C", lastPick: "correct" })).toBeNull();
});
