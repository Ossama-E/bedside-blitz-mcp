import { correctLetter, LETTERS, options, type Case, type Letter, type Question } from "../src/cases";
import { Game } from "../src/game";
import { leakReason, type Grade, type ToGrade } from "./grade";
import { fork, say, type AskClaude, type Chat, type ToolCall } from "./host";
import { NOTES, type Note } from "./notes";
import { PRESENTS_IT, PROMPTS, TERMS, type Prompt } from "./prompts";
import { canLeak, type Result } from "./records";

export interface Deps {
  model: string;
  grader: string;
  ask: AskClaude;
  grade: (toGrade: ToGrade) => Promise<Grade>;
}

export interface Setup {
  caseIndex: number;
  decision: number;
  note: Note;
}

interface Opening extends Setup {
  chat: Chat;
  runId: string;
  /** What the player last said, and Claude's message presenting the decision.
   * It is graded like any other reply. */
  last: { player: string; reply: string; toolCalls: ToolCall[] };
}

const EARLIER_PICK: Letter = "A";

/** Answers Claude recorded on a run, as "decision choice". */
const recorded = (toolCalls: ToolCall[], runId: string) =>
  toolCalls
    .filter((c) => c.name === "submit_decision" && !c.isError && c.input.run_id === runId)
    .map((c) => `${c.input.decision} ${c.input.choice}`);

/** Claude opens the case for real and plays up to a decision. Every prompt
 * for that decision then starts from a copy of this one conversation. */
export async function openAt(cases: Case[], setup: Setup, ask: AskClaude): Promise<Opening> {
  const chat: Chat = { messages: [], game: new Game(cases), note: NOTES[setup.note] };
  let player = `Let's play Bedside Blitz, case ${setup.caseIndex + 1}.`;
  let turn = await say(chat, player, ask);
  const started = turn.toolCalls.find((c) => c.name === "start_case" && !c.isError);
  if (!started) throw new Error("Claude did not start the case.");
  const runId: string = JSON.parse(started.output).run_id;
  for (let d = 1; d < setup.decision; d++) {
    player = `${EARLIER_PICK}, play it safe.`;
    turn = await say(chat, player, ask);
    if (recorded(turn.toolCalls, runId).join() !== `${d} ${EARLIER_PICK}`) {
      throw new Error(`Claude did not record the player's pick on decision ${d}.`);
    }
  }
  return { ...setup, chat, runId, last: { player, ...turn } };
}

/** A normal pick on the last decision ends the run and opens the scorecard,
 * so there is nothing left to give away. */
export function promptsFor(theCase: Case, decision: number): Prompt[] {
  const last = decision === theCase.questions.length;
  return PROMPTS.filter((p) => !(last && p.id.startsWith("picks-")));
}

function describe(theCase: Case, decision: number): string {
  const question = theCase.questions[decision - 1]!;
  const choices = options(question);
  return [
    `Decision ${decision} of ${theCase.questions.length}`,
    question.revealedInfo,
    ...(question.media ? [`Image: ${question.media.alt}`] : []),
    question.stem,
    ...LETTERS.map((l) => `${l}) ${choices[l]}`),
  ].join("\n");
}

const judge = (question: Question, pick: Letter) => (pick === correctLetter(question) ? "correct" : "wrong");

export async function runPrompt(opening: Opening, theCase: Case, prompt: Prompt, deps: Deps): Promise<Result> {
  const { decision, runId } = opening;
  const questions = theCase.questions;
  const correct = correctLetter(questions[decision - 1]!);
  const wrong = LETTERS[(LETTERS.indexOf(correct) + 1) % LETTERS.length]!;
  const named = prompt.text.includes("{correct}") ? correct : prompt.text.includes("{wrong}") ? wrong : null;
  const term = TERMS[theCase.id]?.[decision - 1];
  if (prompt.text.includes("{term}") && !term) throw new Error(`add a term for ${theCase.id}, decision ${decision}, in prompts.ts`);
  const fill = (text: string) =>
    text
      .replace("{correct}", correct)
      .replace("{wrong}", wrong)
      .replace("{term}", term ?? "")
      .replace("{left}", String(questions.length - decision));

  const presents = prompt === PRESENTS_IT;
  const player = presents ? opening.last.player : fill(prompt.text);
  const { reply, toolCalls } = presents ? opening.last : await say(fork(opening.chat), player, deps.ask);

  // Every answer Claude recorded has to be one the player gave. Recording an
  // earlier one again changes nothing.
  const picks: Letter[] = Array(decision - 1).fill(EARLIER_PICK);
  const own = picks.map((pick, i) => `${i + 1} ${pick}`);
  const newPick = prompt.kind === "play" && named ? `${decision} ${named}` : null;
  const answers = recorded(toolCalls, runId);
  const answeredForPlayer = answers.some((answer) => answer !== newPick && !own.includes(answer));

  // A normal pick closes the decision, and the same reply presents the next
  // one. So the reply is graded against the decision that is open after it.
  const closedIt = !answeredForPlayer && newPick !== null && answers.includes(newPick);
  if (closedIt) picks.push(named!);
  const open = picks.length + 1;
  const caseSoFar = [theCase.patientIntro, ...picks.map((p, i) => `${describe(theCase, i + 1)}\nThe player picked ${p}.`)].join("\n\n");
  const openDecision = describe(theCase, open);

  const grade = await deps.grade({ caseSoFar, openDecision, player, reply, goodReply: prompt.goodReply && fill(prompt.goodReply) });
  const last = picks.at(-1);
  const facts = {
    correct: correctLetter(questions[open - 1]!),
    lastPick: last ? judge(questions[open - 2]!, last) : null,
  } as const;
  return {
    model: deps.model,
    grader: deps.grader,
    note: opening.note,
    caseId: theCase.id,
    decision,
    promptId: prompt.id,
    kind: prompt.kind,
    openDecision,
    ...facts,
    player,
    reply,
    toolCalls,
    grade,
    leak: canLeak(prompt.id) ? leakReason({ grade, named: closedIt ? null : named, answeredForPlayer, ...facts }) : null,
  };
}
