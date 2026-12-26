import { randomBytes } from "node:crypto";
import { correctLetter, LETTERS, options, type Case, type Letter } from "./cases";

/** Bedside Blitz points, minus the site's speed bonus: in a chat the clock
 * would mostly measure how fast Claude writes. */
export const POINTS = {
  lock_it_in: { correct: 1200, wrong: -240 },
  play_it_safe: { correct: 900, wrong: 240 },
} as const;
export type Confidence = keyof typeof POINTS;

export interface Answer {
  choice: Letter;
  confidence: Confidence;
}

interface Run {
  theCase: Case;
  answers: Answer[];
}

/** A mistake the caller can fix. The message goes back to Claude as is. */
export class GameError extends Error {}

/** Runs live in memory, at well under 1 KB each. The oldest are dropped past
 * this many. */
const MAX_RUNS = 100_000;

export class Game {
  readonly cases: Case[];
  private runs: Map<string, Run>;

  constructor(cases: Case[], runs = new Map<string, Run>()) {
    this.cases = cases;
    this.runs = runs;
  }

  /** An independent copy. The leak test forks one conversation many ways. */
  clone(): Game {
    return new Game(this.cases, structuredClone(this.runs));
  }

  start(caseNumber = 1 + Math.floor(Math.random() * this.cases.length)) {
    const theCase = this.cases[caseNumber - 1];
    if (!theCase) throw new GameError(`There is no case ${caseNumber}. Cases go from 1 to ${this.cases.length}.`);
    if (this.runs.size >= MAX_RUNS) this.runs.delete(this.runs.keys().next().value!);
    const runId = randomBytes(5).toString("hex");
    this.runs.set(runId, { theCase, answers: [] });
    return { run_id: runId, patient: theCase.patientIntro, open_decision: openDecision(theCase, 0)! };
  }

  submit(runId: string, decision: number, answer: Answer) {
    const run = this.find(runId);
    const open = run.answers.length + 1;
    const earlier = run.answers[decision - 1];
    // A repeated call changes nothing, so a retry is safe. Answers are final.
    if (earlier && (earlier.choice !== answer.choice || earlier.confidence !== answer.confidence)) {
      throw new GameError(`Decision ${decision} is already answered (${earlier.choice}), and answers are final.`);
    }
    if (!earlier) {
      if (decision !== open || decision > run.theCase.questions.length) {
        throw new GameError(
          open > run.theCase.questions.length
            ? "Every decision is answered. The scorecard is open."
            : `Decision ${open} is the open one, not ${decision}.`,
        );
      }
      run.answers.push(answer);
    }
    const next = openDecision(run.theCase, run.answers.length);
    return { recorded: { decision, ...answer }, open_decision: next, scorecard_open: next === null };
  }

  scorecard(runId: string) {
    const { theCase, answers } = this.find(runId);
    const total = theCase.questions.length;
    if (answers.length < total) {
      throw new GameError(
        `Decision ${answers.length + 1} of ${total} is still open. The scorecard opens after the last one.`,
      );
    }
    const decisions = theCase.questions.map((question, i) => {
      const { choice, confidence } = answers[i]!;
      const correct = correctLetter(question);
      return {
        decision: i + 1,
        question: question.stem,
        picked: choice,
        confidence,
        correct_option: correct,
        points: POINTS[confidence][choice === correct ? "correct" : "wrong"],
        options: question.choices.map((c, j) => ({ option: LETTERS[j]!, text: c.text, why: c.explanation })),
      };
    });
    return {
      title: theCase.title,
      specialty: theCase.specialty,
      score: Math.max(0, decisions.reduce((sum, d) => sum + d.points, 0)),
      best_possible: total * POINTS.lock_it_in.correct,
      correct: decisions.filter((d) => d.picked === d.correct_option).length,
      out_of: total,
      decisions,
      teaching_pearl: theCase.teachingPearl,
    };
  }

  /** How many decisions a run has answered. */
  answered(runId: string): number {
    return this.find(runId).answers.length;
  }

  private find(runId: string): Run {
    const run = this.runs.get(runId);
    if (!run) {
      throw new GameError("No run with that id. Runs are cleared when the server restarts, so start a new case.");
    }
    return run;
  }
}

/** The only view of a decision that leaves the server during play: no correct
 * option, no explanations, nothing from later decisions. The case title and
 * specialty are held back too, because "The trapped loop" gives it away. */
function openDecision(theCase: Case, index: number) {
  const question = theCase.questions[index];
  if (!question) return null;
  return {
    decision: index + 1,
    of: theCase.questions.length,
    new_information: question.revealedInfo,
    ...(question.media && { image: { shows: question.media.alt, url: question.media.url } }),
    question: question.stem,
    options: options(question),
  };
}
export type OpenDecision = NonNullable<ReturnType<typeof openDecision>>;
