import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

// Same file format as the site's data/cases/*.json, so a case can be copied
// over as is. Fields the game does not use are dropped on load.

export const LETTERS = ["A", "B", "C", "D"] as const;
export type Letter = (typeof LETTERS)[number];

const text = z.string().trim().min(1);

const questionSchema = z.object({
  id: text,
  order: z.number().int().min(1),
  revealedInfo: text,
  stem: text,
  media: z.object({ alt: text, url: z.url().optional() }).optional(),
  choices: z
    .array(z.object({ text, isCorrect: z.boolean(), explanation: text }))
    .length(4)
    .refine((choices) => choices.filter((c) => c.isCorrect).length === 1, {
      message: "a question needs exactly one correct choice",
    }),
});

const caseSchema = z.object({
  id: text,
  title: text,
  specialty: text,
  patientIntro: text,
  teachingPearl: text,
  questions: z.array(questionSchema).min(1),
});

export type Question = z.infer<typeof questionSchema>;
export type Case = z.infer<typeof caseSchema>;

export function parseCase(data: unknown): Case {
  const parsed = caseSchema.parse(data);
  return { ...parsed, questions: [...parsed.questions].sort((a, b) => a.order - b.order) };
}

export function loadCases(dir: string): Case[] {
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  if (files.length === 0) throw new Error(`no case files in ${dir}`);
  return files.map((f) => parseCase(JSON.parse(readFileSync(join(dir, f), "utf8"))));
}

export function correctLetter(question: Question): Letter {
  return LETTERS[question.choices.findIndex((c) => c.isCorrect)]!;
}

export function options(question: Question): Record<Letter, string> {
  return Object.fromEntries(question.choices.map((c, i) => [LETTERS[i], c.text])) as Record<Letter, string>;
}
