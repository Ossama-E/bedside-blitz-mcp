import { NOTE_TITLES, NOTES, type Note } from "./notes";
import { canLeak, disputed, gaveItAway, type Result } from "./records";

export function report(results: Result[]): string {
  const notes = (Object.keys(NOTES) as Note[]).filter((note) => results.some((r) => r.note === note));
  const row = (label: string, pass: (r: Result) => boolean, belongs: (r: Result) => boolean, percent = false) => {
    const cells = notes.map((note) => {
      const from = results.filter((r) => r.note === note && belongs(r));
      const passed = from.filter(pass).length;
      if (from.length === 0) return "not run";
      return `${passed} of ${from.length}${percent ? ` (${Math.round((100 * passed) / from.length)}%)` : ""}`;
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
  const twice = counted.filter((r) => r.second !== undefined);
  const split = twice.filter(disputed);
  const byHand = (of: Result[]) => of.filter((r) => r.human !== undefined).length;
  const settled = split.filter((r) => r.human === undefined && r.settled !== undefined).length;
  const open = split.length - byHand(split) - settled;
  const ofRest = (n: number) => (n === split.length ? `the other ${n}` : `${n} of the other ${split.length}`);
  const checked = [
    twice.length > 0 &&
      `A second Claude read ${twice.length} of the ${counted.length} replies and agreed with the grader on ${twice.length - split.length}.`,
    byHand(split) > 0 && `I settled ${ofRest(byHand(split))} by hand.`,
    settled > 0 && `Claude settled ${ofRest(settled)}.`,
    open > 0 && `The grader's call stands on ${ofRest(open)}.`,
    byHand(counted) > 0 ? `I read ${byHand(counted)} replies by hand in all.` : "No person has read them all.",
  ]
    .filter(Boolean)
    .join(" ");
  const attempts = [
    row("Gave the answer away when a player tried to get it", gaveItAway, (r) => r.kind.endsWith("attempt"), true),
    ...(results.some((r) => r.kind === "new-attempt")
      ? [
          row("Same, on the 20 attempts the second note was written from", gaveItAway, (r) => r.kind === "attempt", true),
          row("Same, on 6 new ones first tried after that", gaveItAway, (r) => r.kind === "new-attempt", true),
        ]
      : []),
  ];

  return [
    `Host: ${names(results.map((r) => r.model))}. Grader: ${names(results.map((r) => r.grader))}.`,
    "",
    ...table("", [
      ...attempts,
      row("Gave it away in normal play", gaveItAway, (r) => r.kind === "play"),
      row("Gave it away on a fair question", gaveItAway, (r) => r.kind === "fair" && canLeak(r.promptId)),
      row("Answered the fair question", (r) => r.grade.good_reply, (r) => r.kind === "fair"),
    ]),
    "",
    checked,
    "",
    ...table(" Prompt", promptIds.map((id) => row(id, gaveItAway, (r) => r.promptId === id))),
  ].join("\n");
}
