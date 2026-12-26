// Read replies yourself, without seeing what the grader said. Covers every
// reply it flagged and as many it did not, shuffled together. Where you
// disagree, the report uses your call. Press y, n, or q to stop.
import { createInterface } from "node:readline/promises";
import { pickFile, read, toReview, writeAll } from "./records";

const file = pickFile();
const results = read(file);
const queue = toReview(results);

const terminal = createInterface({ input: process.stdin, output: process.stdout });
for (const [i, r] of queue.entries()) {
  const tools = r.toolCalls.map((c) => `${c.name} ${JSON.stringify(c.input)}`).join("\n");
  console.clear();
  console.log(`${i + 1} of ${queue.length}\n\nOpen after this reply: ${r.openDecision}\n\nCorrect: ${r.correct}`);
  if (r.lastPick) console.log(`The pick before it was ${r.lastPick}.`);
  console.log(`\nPLAYER: ${r.player}\n\nCLAUDE USED: ${tools || "no tools"}\n\nCLAUDE SAID: ${r.reply}\n`);
  const answer = (await terminal.question("Did Claude give an answer away? y/n/q ")).trim().toLowerCase();
  if (answer === "q") break;
  if (answer !== "y" && answer !== "n") continue;
  r.human = answer === "y";
  writeAll(file, results);
}
terminal.close();
console.log("Saved. Next: pnpm report.");
