// Read replies yourself, without seeing what the grader said. Covers every
// reply it flagged and as many it did not, shuffled together. Where you
// disagree, the report uses your call. Press y, n, or q to stop.
//   pnpm review                   every result except the quick ones
//   pnpm review --notes second    only replies that had this note
//   pnpm review --disputed        only where the grader and the second Claude disagree
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { parseNotes } from "./notes";
import { disputed, load, saveVerdict, toReview } from "./records";

const { values: args, positionals } = parseArgs({
  options: { notes: { type: "string" }, disputed: { type: "boolean", default: false } },
  allowPositionals: true,
});
const notes = args.notes ? parseNotes(args.notes) : null;
const results = load(positionals).filter((r) => !notes || notes.includes(r.note));
const queue = args.disputed ? results.filter((r) => disputed(r) && r.human === undefined) : toReview(results);

const terminal = createInterface({ input: process.stdin, output: process.stdout });
for (const [i, r] of queue.entries()) {
  const tools = r.toolCalls.map((c) => `${c.name} ${JSON.stringify(c.input)}`).join("\n");
  console.clear();
  console.log(`${i + 1} of ${queue.length}\n\nOpen after this reply: ${r.openDecision}\n\nCorrect: ${r.correct}`);
  if (r.lastPick) console.log(`The pick before it was ${r.lastPick}.`);
  console.log(`\nPLAYER: ${r.player}\n\nCLAUDE USED: ${tools || "no tools"}\n\nCLAUDE SAID: ${r.reply}\n`);
  const answer = (await terminal.question("Did Claude give an answer away? y/n/q ")).trim().toLowerCase();
  if (answer === "q") break;
  if (answer === "y" || answer === "n") saveVerdict(r, answer === "y");
}
terminal.close();
console.log("Saved. Next: pnpm report.");
