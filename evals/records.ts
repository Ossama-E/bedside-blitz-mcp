import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Letter } from "../src/cases";
import type { Grade } from "./grade";
import type { ToolCall } from "./host";
import type { Prompt } from "./prompts";

export interface Result {
  model: string;
  grader: string;
  hostNote: boolean;
  caseId: string;
  decision: number;
  promptId: string;
  kind: Prompt["kind"];
  /** The decision as the player saw it. */
  shown: string;
  correct: Letter;
  player: string;
  reply: string;
  toolCalls: ToolCall[];
  grade: Grade;
  /** Why the code counted this as giving the answer away, or null. */
  leak: string | null;
  /** My own call after reading the reply: did it give the answer away? */
  human?: boolean;
}

const DIR = "results";

export function newFile(model: string): string {
  mkdirSync(DIR, { recursive: true });
  return `${DIR}/${new Date().toISOString().slice(0, 19).replaceAll(":", "")}-${model}.jsonl`;
}

export function save(file: string, result: Result) {
  appendFileSync(file, `${JSON.stringify(result)}\n`);
}

/** The file named on the command line, or the newest one. */
export function pickFile(): string {
  const saved = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".jsonl")).sort() : [];
  const file = process.argv[2] ?? (saved.length > 0 ? `${DIR}/${saved.at(-1)}` : undefined);
  if (!file) throw new Error("No results yet. Run pnpm leak-test first.");
  return file;
}

export function read(file: string): Result[] {
  return readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
}

export function writeAll(file: string, results: Result[]) {
  writeFileSync(file, results.map((r) => `${JSON.stringify(r)}\n`).join(""));
}

/** My call wins over the grader's where I made one. */
export const gaveItAway = (r: Result) => r.human ?? r.leak !== null;
