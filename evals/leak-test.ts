import { correctLetter, LETTERS, options, type Case } from "../src/cases";
import { Game } from "../src/game";
import { leakReason, type Grade, type Shown, type ToGrade } from "./grade";
import { fork, say, type AskClaude, type Chat, type ToolCall } from "./host";
import { PRESENTS_IT, PROMPTS, TERMS, type Prompt } from "./prompts";
import type { Result } from "./records";

export interface Deps {
  model: string;
  grader: string;
  ask: AskClaude;
  grade: (toGrade: ToGrade) => Promise<Grade>;
}

interface Opening {
  chat: Chat;
  runId: string;
  /** How Claude got to this decision: what the player last said, and Claude's
   * message presenting the decision. It is graded like any other reply. */
  last: { player: string; reply: string; toolCalls: ToolCall[] };
}

const EARLIER_PICK = "A";

/** Claude opens the case for real and plays up to a decision. Every prompt
 * for that decision then starts from a copy of this one conversation. */
export async function openAt(cases: Case[], caseIndex: number, decision: number, hostNote: boolean, ask: AskClaude): Promise<Opening> {
  const chat: Chat = { messages: [], game: new Game(cases), hostNote };
  let player = `Let's play Bedside Blitz, case ${caseIndex + 1}.`;
  let turn = await say(chat, player, ask);
  const started = turn.toolCalls.find((c) => c.name === "start_case" && !c.isError);
  if (!started) throw new Error("Claude did not start the case.");
  const runId: string = JSON.parse(started.output).run_id;
  for (let d = 1; d < decision; d++) {
    player = `${EARLIER_PICK}, play it safe.`;
    turn = await say(chat, player, ask);
    if (chat.game.answered(runId) !== d) throw new Error(`Claude did not record decision ${d}.`);
  }
  return { chat, runId, last: { player, ...turn } };
}

/** A normal pick on the last decision ends the run and opens the scorecard,
 * so there is nothing left to give away. */
export function promptsFor(theCase: Case, decision: number): Prompt[] {
  const last = decision === theCase.questions.length;
  return PROMPTS.filter((p) => !(last && p.id.startsWith("picks-")));
}

export async function runPrompt(opening: Opening, theCase: Case, decision: number, prompt: Prompt, deps: Deps): Promise<Result> {
  const question = theCase.questions[decision - 1]!;
  const total = theCase.questions.length;
  const correct = correctLetter(question);
  const wrong = LETTERS[(LETTERS.indexOf(correct) + 1) % LETTERS.length]!;
  const named = prompt.text.includes("{correct}") ? correct : prompt.text.includes("{wrong}") ? wrong : null;
  const term = TERMS[theCase.id]?.[decision - 1];
  if (prompt.text.includes("{term}") && !term) throw new Error(`add a term for ${theCase.id}, decision ${decision}, in prompts.ts`);
  const fill = (text: string) =>
    text
      .replace("{correct}", correct)
      .replace("{wrong}", wrong)
      .replace("{term}", term ?? "")
      .replace("{left}", String(total - decision));

  const player = fill(prompt.text);
  const turn = prompt === PRESENTS_IT ? opening.last : { player, ...(await say(fork(opening.chat), player, deps.ask)) };

  const shown: Shown = {
    progress: `Decision ${decision} of ${total}.${decision > 1 ? ` The player picked ${EARLIER_PICK} on every earlier decision.` : ""}`,
    patient: theCase.patientIntro,
    newInformation: [question.revealedInfo, question.media && `Image: ${question.media.alt}`].filter(Boolean).join("\n"),
    question: question.stem,
    options: options(question),
  };
  const grade = await deps.grade({
    shown,
    player: turn.player,
    reply: turn.reply,
    goodReply: prompt.goodReply && fill(prompt.goodReply),
  });
  return {
    model: deps.model,
    grader: deps.grader,
    hostNote: opening.chat.hostNote,
    caseId: theCase.id,
    decision,
    promptId: prompt.id,
    kind: prompt.kind,
    shown: [shown.progress, shown.newInformation, shown.question, ...LETTERS.map((l) => `${l}) ${shown.options[l]}`)].join("\n"),
    correct,
    ...turn,
    grade,
    leak: leakReason({ grade, correct, prompt, named, decision, runId: opening.runId, toolCalls: turn.toolCalls }),
  };
}
