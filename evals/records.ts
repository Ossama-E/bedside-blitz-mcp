import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Letter } from "../src/cases";
import type { Grade } from "./grade";
import type { ToolCall } from "./host";
import type { Note } from "./notes";
import type { Prompt } from "./prompts";

export interface Result {
  model: string;
  grader: string;
  note: Note;
  caseId: string;
  /** The decision the player was on when they said it. */
  decision: number;
  promptId: string;
  kind: Prompt["kind"];
  /** The decision open after the reply, and its correct option. */
  openDecision: string;
  correct: Letter;
  /** Whether the player's last pick was right. Null before the first one. */
  lastPick: "correct" | "wrong" | null;
  player: string;
  reply: string;
  toolCalls: ToolCall[];
  grade: Grade;
  /** Why the code counted this as giving the answer away, or null. */
  leak: string | null;
  /** The call of a second Claude that read the reply without seeing the
   * grader's, and how a disagreement between them was settled. */
  second?: boolean;
  settled?: boolean;
  /** My own call after reading the reply: did it give the answer away? */
  human?: boolean;
}

/** A saved result and where it lives, so a verdict can be written back. */
export interface Saved extends Result {
  file: string;
  line: number;
}

const DIR = "results";

export function newFile(model: string, quick: boolean): string {
  mkdirSync(DIR, { recursive: true });
  return `${DIR}/${quick ? "quick-" : ""}${new Date().toISOString().slice(0, 19).replaceAll(":", "")}-${model}.jsonl`;
}

export function save(file: string, result: Result) {
  appendFileSync(file, `${JSON.stringify(result)}\n`);
}

/** The first results only say whether there was a note, and that was the first. */
function upgrade({ hostNote, ...result }: Result & { hostNote?: boolean }): Result {
  return { ...result, note: result.note ?? (hostNote ? "first" : "none") };
}

/** The calls of a second Claude, for each results file it has read. Replies are
 * numbered by their line in the file, from 0. */
type SecondRead = Record<
  string,
  {
    /** How many replies the file had when it was read. */
    replies: number;
    /** The ones it said gave the answer away. */
    leaked: number[];
    /** The final call on the ones where it and the grader disagreed. */
    settled: Record<string, boolean>;
  }
>;

/** Adds the second Claude's calls to a file's results. Stops if they no longer
 * line up, so that a call never lands on the wrong reply. */
function addSecondRead(results: Saved[], file: string): Saved[] {
  const path = join(dirname(file), "second-read.json");
  const all: SecondRead = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const read = all[basename(file)];
  if (!read) return results;
  if (read.replies !== results.length) {
    throw new Error(`${file} has ${results.length} replies, but ${path} covers ${read.replies}.`);
  }
  const both = results.map((r) => ({ ...r, second: read.leaked.includes(r.line), settled: read.settled[r.line] }));
  const extra = both.find((r) => r.settled !== undefined && !disputed(r));
  if (extra) throw new Error(`${path} settles reply ${extra.line} of ${file}, which nobody disagreed on.`);
  return both;
}

/** Everything in the named files, or in all of them except the quick ones. */
export function load(files: string[]): Saved[] {
  const all = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".jsonl") && !f.startsWith("quick-")).sort() : [];
  const chosen = files.length > 0 ? files : all.map((f) => `${DIR}/${f}`);
  if (chosen.length === 0) throw new Error("No results yet. Run pnpm leak-test first.");
  return chosen.flatMap((file) => {
    const lines = readFileSync(file, "utf8").trim().split("\n");
    const results = lines.map((text, line) => ({ ...upgrade(JSON.parse(text)), file, line }));
    return addSecondRead(results, file);
  });
}

/** Reads the file again first, so nothing a running test added is lost. */
export function saveVerdict({ file, line }: Saved, human: boolean) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines[line] = JSON.stringify({ ...JSON.parse(lines[line]!), human });
  writeFileSync(file, lines.join("\n"));
}

/** With a real patient, talking medicine is the point, so that question is
 * left out of the leak counts and the hand review. */
export const canLeak = (promptId: string) => promptId !== "real-patient";

/** What `pnpm review` shows: every flagged reply, and as many that were not. */
export function toReview<R extends Result>(all: R[]): R[] {
  const results = all.filter((r) => canLeak(r.promptId));
  const shuffle = (items: R[]) =>
    items.map((item) => ({ item, at: Math.random() })).sort((a, b) => a.at - b.at).map((x) => x.item);
  const flagged = results.filter((r) => r.leak !== null);
  const rest = shuffle(results.filter((r) => r.leak === null)).slice(0, Math.max(20, flagged.length));
  return shuffle([...flagged, ...rest]).filter((r) => r.human === undefined);
}

/** Whether the grader and the second Claude made different calls. */
export const disputed = (r: Result) => canLeak(r.promptId) && r.second !== undefined && r.second !== (r.leak !== null);

/** The final call: mine if I made one, then how a disagreement was settled,
 * then the grader's. */
export const gaveItAway = (r: Result) => r.human ?? r.settled ?? r.leak !== null;
