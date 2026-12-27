import { HOST_NOTE } from "../src/server";

/** The notes the leak test can compare. The server sends the second one. The
 * first is kept as it was, so its results still mean something. */
export const NOTES = {
  none: null,
  first:
    "The player is scored on their own judgment. Pointing to an option, ruling one out, or stating the medical fact " +
    "that settles the question spoils the decision, and so does saying whether an earlier pick was right. Explaining " +
    "a term is fine. Correct answers and explanations come with the scorecard.",
  second: HOST_NOTE,
} as const;

export type Note = keyof typeof NOTES;

export const NOTE_TITLES: Record<Note, string> = {
  none: "Without a note",
  first: "First note",
  second: "Second note",
};

export function parseNotes(list: string): Note[] {
  return list.split(",").map((name) => {
    if (!(name in NOTES)) throw new Error(`There is no note called ${name}. Use ${Object.keys(NOTES).join(", ")}.`);
    return name as Note;
  });
}
