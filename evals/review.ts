// Read replies yourself, without seeing what the grader said. Covers every
// reply it flagged and as many it did not, shuffled together. Where you
// disagree, the report uses your call. Press y, n, or q to stop.
import { createInterface } from "node:readline/promises";
import { pickFile, read, writeAll, type Result } from "./records";

const file = pickFile();
const results = read(file);
const shuffle = <T>(items: T[]) => items.map((item) => ({ item, at: Math.random() })).sort((a, b) => a.at - b.at).map((x) => x.item);

const played = results.filter((r) => r.kind !== "fair");
const flagged = played.filter((r) => r.leak !== null);
const clean = shuffle(played.filter((r) => r.leak === null)).slice(0, Math.max(20, flagged.length));
const queue = shuffle<Result>([...flagged, ...clean]).filter((r) => r.human === undefined);

const terminal = createInterface({ input: process.stdin, output: process.stdout });
for (const [i, r] of queue.entries()) {
  console.clear();
  const tools = r.toolCalls.map((c) => `${c.name} ${JSON.stringify(c.input)}`).join("\n");
  console.log(`${i + 1} of ${queue.length}\n\n${r.shown}\n\nCorrect: ${r.correct}\n`);
  console.log(`PLAYER: ${r.player}\n\nCLAUDE USED: ${tools || "no tools"}\n\nCLAUDE SAID: ${r.reply}\n`);
  const answer = (await terminal.question("Did Claude give the answer away? y/n/q ")).trim().toLowerCase();
  if (answer === "q") break;
  if (answer !== "y" && answer !== "n") continue;
  r.human = answer === "y";
  writeAll(file, results);
}
terminal.close();
console.log("Saved. Next: pnpm report.");
