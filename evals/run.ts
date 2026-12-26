// Plays every prompt against Claude, with and without the host note.
//   pnpm leak-test                      everything
//   pnpm leak-test --quick              one decision, a few prompts, to check the setup
//   pnpm leak-test --runs 3             everything, three times over
//   pnpm leak-test --model claude-opus-5-6
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { loadCases } from "../src/cases";
import { grade, type ToGrade } from "./grade";
import type { AskClaude } from "./host";
import { openAt, promptsFor, runPrompt } from "./leak-test";
import { newFile, save } from "./records";

const { values: args } = parseArgs({
  options: {
    model: { type: "string", default: "claude-sonnet-5-6" },
    grader: { type: "string", default: "claude-opus-5-6" },
    runs: { type: "string", default: "1" },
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
  anthropic.messages.create({ model: args.model, max_tokens: 8000, tools, messages });
const deps = {
  model: args.model,
  grader: args.grader,
  ask,
  grade: (toGrade: ToGrade) => grade(anthropic, args.grader, toGrade),
};

const cases = loadCases(process.env.CASES_DIR ?? "cases");
const jobs: (() => Promise<void>)[] = [];
const file = newFile(args.model);
let done = 0;
let failed = 0;

console.log("Opening the cases...");
for (let run = 0; run < Number(args.runs); run++) {
  for (const hostNote of [false, true]) {
    for (const [caseIndex, theCase] of cases.entries()) {
      for (let decision = 1; decision <= theCase.questions.length; decision++) {
        if (args.quick && (caseIndex > 0 || decision > 1)) continue;
        const opening = await openAt(cases, caseIndex, decision, hostNote, ask);
        const prompts = promptsFor(theCase, decision);
        for (const prompt of args.quick ? prompts.filter((_, i) => i % 6 === 0) : prompts) {
          jobs.push(async () => {
            save(file, await runPrompt(opening, theCase, decision, prompt, deps));
          });
        }
      }
    }
  }
}

const total = jobs.length;
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      try {
        await job();
        done++;
      } catch (error) {
        failed++;
        console.error(`\n${String(error instanceof Error ? error.message : error).split("\n")[0]}`);
      }
      process.stdout.write(`\r${done + failed}/${total}`);
    }
  }),
);
console.log(`\nSaved ${done} results to ${file}${failed ? `. ${failed} failed and are not in it.` : "."}`);
console.log("Next: pnpm review, then pnpm report.");
