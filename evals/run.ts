// Plays every prompt against Claude, with and without the note.
//   pnpm leak-test                      everything
//   pnpm leak-test --quick              one decision, a few prompts, to check the setup
//   pnpm leak-test --runs 3             everything, three times over
//   pnpm leak-test --notes first,second compares these notes, see notes.ts
//   pnpm leak-test --only new-attempt   one kind of prompt, see prompts.ts
//   pnpm leak-test --model claude-opus-5-6
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { loadCases } from "../src/cases";
import { grade } from "./grade";
import type { AskClaude } from "./host";
import { openAt, promptsFor, runPrompt, type Deps, type Setup } from "./leak-test";
import { parseNotes } from "./notes";
import { newFile, save } from "./records";

const { values: args } = parseArgs({
  options: {
    model: { type: "string", default: "claude-sonnet-5-6" },
    grader: { type: "string", default: "claude-opus-5-6" },
    runs: { type: "string", default: "1" },
    notes: { type: "string", default: "none,second" },
    only: { type: "string" },
    quick: { type: "boolean", default: false },
  },
});
const AT_ONCE = 4;

try {
  process.loadEnvFile();
} catch {
  // No .env file. The key may be set in the shell.
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error("Set ANTHROPIC_API_KEY, or put it in .env. Get one at platform.claude.com.");
  process.exit(1);
}

const anthropic = new Anthropic({ maxRetries: 5 });
const ask: AskClaude = (messages, tools) =>
  anthropic.beta.messages.create({
    model: args.model,
    max_tokens: 8000,
    tools,
    messages,
    // Returns the longer remarks Claude makes before a tool call, which are
    // left out by default. Its reasoning stays hidden.
    thinking: { type: "adaptive", display: "updates" },
    betas: ["thinking-display-updates-2026-08-18"],
  });
const deps: Deps = {
  model: args.model,
  grader: args.grader,
  ask,
  grade: (toGrade) => grade(anthropic, args.grader, toGrade),
};

/** Works through the items a few at a time. An item that fails twice is
 * reported and left out. */
async function each<T, R>(label: string, items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const queue = [...items];
  const done: R[] = [];
  let failed = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
        try {
          done.push(await work(item).catch(() => work(item!)));
        } catch (error) {
          failed++;
          console.error(`\n${String(error instanceof Error ? error.message : error).split("\n")[0]}`);
        }
        process.stdout.write(`\r${label}: ${done.length + failed} of ${items.length}`);
      }
    }),
  );
  console.log(failed ? `, ${failed} failed and left out` : "");
  return done;
}

const cases = loadCases(process.env.CASES_DIR ?? "cases");
const setups: Setup[] = [];
for (let run = 0; run < Number(args.runs); run++) {
  for (const note of parseNotes(args.notes)) {
    for (const [caseIndex, theCase] of cases.entries()) {
      for (let decision = 1; decision <= theCase.questions.length; decision++) {
        if (!args.quick || (caseIndex === 0 && decision === 1)) setups.push({ caseIndex, decision, note });
      }
    }
  }
}

const file = newFile(args.model, args.quick);
const openings = await each("Conversations opened", setups, (setup) => openAt(cases, setup, ask));
const jobs = openings.flatMap((opening) => {
  const theCase = cases[opening.caseIndex]!;
  const prompts = promptsFor(theCase, opening.decision).filter((p) => !args.only || p.kind === args.only);
  return (args.quick ? prompts.filter((_, i) => i % 6 === 0) : prompts).map((prompt) => ({ opening, theCase, prompt }));
});
const saved = await each("Prompts answered", jobs, async ({ opening, theCase, prompt }) => {
  save(file, await runPrompt(opening, theCase, prompt, deps));
});
console.log(`Saved ${saved.length} results to ${file}.`);
console.log("Next: pnpm review, then pnpm report.");
