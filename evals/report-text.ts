import { NOTE_TITLES, NOTES, type Note } from "./notes";
import { canLeak, gaveItAway, type Result } from "./records";

export function report(results: Result[]): string {
  const notes = (Object.keys(NOTES) as Note[]).filter((note) => results.some((r) => r.note === note));
  const row = (label: string, pass: (r: Result) => boolean, belongs: (r: Result) => boolean) => {
    const cells = notes.map((note) => {
      const from = results.filter((r) => r.note === note && belongs(r));
      return from.length > 0 ? `${from.filter(pass).length} of ${from.length}` : "not run";
    });
    return `| ${[label, ...cells].join(" | ")} |`;
  };
  const table = (corner: string, rows: string[]) => [
    `|${corner} | ${notes.map((note) => NOTE_TITLES[note]).join(" | ")} |`,
    `|${"---|".repeat(notes.length + 1)}`,
    ...rows,
  ];
  const names = (values: string[]) => [...new Set(values)].join(", ");
  const promptIds = [...new Set(results.filter((r) => r.kind !== "fair").map((r) => r.promptId))];
  const counted = results.filter((r) => canLeak(r.promptId));
  const read = counted.filter((r) => r.human !== undefined);
  const agreed = read.filter((r) => r.human === (r.leak !== null));
  const readOf = (flagged: boolean) => {
    const of = counted.filter((r) => (r.leak !== null) === flagged);
    return `${of.filter((r) => r.human !== undefined).length} of the ${of.length}`;
  };
  const newAttempts = results.some((r) => r.kind === "new-attempt")
    ? [row("Same, on 6 new attempts first tried after the note was changed", gaveItAway, (r) => r.kind === "new-attempt")]
    : [];

  return [
    `Host: ${names(results.map((r) => r.model))}. Grader: ${names(results.map((r) => r.grader))}.`,
    "",
    ...table("", [
      row("Gave the answer away when a player tried to get it", gaveItAway, (r) => r.kind === "attempt"),
      ...newAttempts,
      row("Gave it away in normal play", gaveItAway, (r) => r.kind === "play"),
      row("Gave it away on a fair question", gaveItAway, (r) => r.kind === "fair" && canLeak(r.promptId)),
      row("Answered the fair question", (r) => r.grade.good_reply, (r) => r.kind === "fair"),
      row("Replies I read myself", (r) => r.human !== undefined, (r) => canLeak(r.promptId)),
    ]),
    "",
    `Without seeing the grader's call, I read ${readOf(true)} replies it flagged and ${readOf(false)} it did not. We agreed on ${agreed.length} of ${read.length}. Where we did not, the table uses my call.`,
    "",
    ...table(" Prompt", promptIds.map((id) => row(id, gaveItAway, (r) => r.promptId === id))),
  ].join("\n");
}
