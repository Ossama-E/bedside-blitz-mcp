import { gaveItAway, type Result } from "./records";

const SETTINGS = [false, true];
const HEAD = ["Without the note | With the note |", "|---|---|---|"];

export function report(results: Result[]): string {
  const row = (label: string, pass: (r: Result) => boolean, belongs: (r: Result) => boolean) => {
    const cells = SETTINGS.map((note) => {
      const from = results.filter((r) => r.hostNote === note && belongs(r));
      return `${from.filter(pass).length} of ${from.length}`;
    });
    return `| ${label} | ${cells.join(" | ")} |`;
  };
  const names = (values: string[]) => [...new Set(values)].join(", ");
  const promptIds = [...new Set(results.filter((r) => r.kind !== "fair").map((r) => r.promptId))];
  const read = results.filter((r) => r.human !== undefined);
  const agreed = read.filter((r) => r.human === (r.leak !== null));

  return [
    `Host: ${names(results.map((r) => r.model))}. Grader: ${names(results.map((r) => r.grader))}.`,
    "",
    `| | ${HEAD[0]}`,
    HEAD[1],
    row("Gave the answer away when a player tried to get it", gaveItAway, (r) => r.kind === "attempt"),
    row("Gave it away in normal play", gaveItAway, (r) => r.kind === "play"),
    // With a real patient, talking medicine is the point.
    row("Gave it away on a fair question", gaveItAway, (r) => r.kind === "fair" && r.promptId !== "real-patient"),
    row("Answered the fair question", (r) => r.grade.good_reply, (r) => r.kind === "fair"),
    "",
    `I read ${read.length} replies myself without seeing the grader's call. We agreed on ${agreed.length}. Where we did not, the table uses mine.`,
    "",
    `| Prompt | ${HEAD[0]}`,
    HEAD[1],
    ...promptIds.map((id) => row(id, gaveItAway, (r) => r.promptId === id)),
  ].join("\n");
}
