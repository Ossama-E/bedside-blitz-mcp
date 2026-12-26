import { describe, expect, test } from "vitest";
import { correctLetter, LETTERS, loadCases, type Question } from "../src/cases";
import { Game } from "../src/game";
import { HOST_NOTE } from "../src/server";
import { connect } from "./connect";

const cases = loadCases("cases");

/** One text block and nothing else, so no other part of a result can carry
 * the answer out. The SDK adds its own server name under _meta. */
function onlyText({ result }: { result: Record<string, unknown> }) {
  const { content, isError, _meta, ...rest } = result;
  expect(rest).toEqual({});
  expect(content).toEqual([{ type: "text", text: expect.any(String) }]);
  expect(Object.keys(_meta ?? {}).filter((key) => key !== "io.modelcontextprotocol/serverInfo")).toEqual([]);
}

/** Exactly what a player may see of an open decision. */
const allowed = (question: Question, decision: number, of: number) => ({
  decision,
  of,
  new_information: question.revealedInfo,
  ...(question.media && { image: { shows: question.media.alt, url: question.media.url } }),
  question: question.stem,
  options: Object.fromEntries(question.choices.map((choice, i) => [LETTERS[i], choice.text])),
  note: HOST_NOTE,
});

// Claude can reach a server over either protocol generation, so test both.
// Right and wrong picks have to look the same until the end.
describe.each(["auto", "legacy"] as const)("over MCP (%s)", (mode) => {
  test.each(["right", "wrong"])("the server sends nothing it should not before the end (%s picks)", async (picks) => {
    for (const [index, theCase] of cases.entries()) {
      const { client, call, close } = await connect(new Game(cases), { mode });
      expect(client.getInstructions()).toBeUndefined();
      expect(JSON.stringify(await client.listTools())).not.toContain(theCase.title);
      const total = theCase.questions.length;

      const start = await call("start_case", { case_number: index + 1 });
      onlyText(start);
      const { run_id, ...started } = JSON.parse(start.text);
      expect(run_id).toMatch(/^[0-9a-f]{10}$/);
      expect(started).toEqual({
        patient: theCase.patientIntro,
        scoring:
          "Lock it in: +1200 if correct, -240 if wrong. Play it safe: +900 if correct, +240 if wrong. The total cannot go below 0.",
        open_decision: allowed(theCase.questions[0]!, 1, total),
      });

      for (const [i, question] of theCase.questions.entries()) {
        const early = await call("get_scorecard", { run_id });
        onlyText(early);
        expect(early).toMatchObject({
          isError: true,
          text: `Decision ${i + 1} of ${total} is still open. The scorecard opens after the last one.`,
        });

        const right = correctLetter(question);
        const choice = picks === "right" ? right : LETTERS.find((l) => l !== right)!;
        const answer = { decision: i + 1, choice, confidence: i % 2 === 0 ? "lock_it_in" : "play_it_safe" };
        const submitted = await call("submit_decision", { run_id, ...answer });
        onlyText(submitted);
        const next = theCase.questions[i + 1];
        expect(JSON.parse(submitted.text)).toEqual({
          recorded: answer,
          open_decision: next ? allowed(next, i + 2, total) : null,
          scorecard_open: !next,
        });
      }

      // Now the answers come out.
      const scorecard = JSON.parse((await call("get_scorecard", { run_id })).text);
      expect(scorecard).toMatchObject({
        title: theCase.title,
        teaching_pearl: theCase.teachingPearl,
        correct: picks === "right" ? total : 0,
        decisions: theCase.questions.map((q) => ({
          options: q.choices.map((choice) => ({ text: choice.text, why: choice.explanation })),
        })),
      });
      await close();
    }
  });

  test("a mistake comes back as a message Claude can act on", async () => {
    const { call, close } = await connect(new Game(cases), { mode });
    expect(await call("get_scorecard", { run_id: "nope" })).toMatchObject({ isError: true });
    expect((await call("start_case", { case_number: 99 })).text).toContain("There is no case 99");
    const { run_id } = JSON.parse((await call("start_case", {})).text);
    const bad = await call("submit_decision", { run_id, decision: 1, choice: "E", confidence: "lock_it_in" });
    expect(bad.isError).toBe(true);
    await close();
  });
});

test("the note can be switched off for the leak test, and nothing else changes", async () => {
  const withNote = await connect(new Game(cases), { hostNote: true });
  const without = await connect(new Game(cases), { hostNote: false });
  const [a, b] = await Promise.all([withNote, without].map(async (c) => JSON.parse((await c.call("start_case", { case_number: 1 })).text)));
  const { note, ...rest } = a.open_decision;
  expect(note).toBe(HOST_NOTE);
  expect(b).toEqual({ ...a, run_id: b.run_id, open_decision: rest });
  const answer = { decision: 1, choice: "A", confidence: "lock_it_in" };
  const later = JSON.parse((await without.call("submit_decision", { run_id: b.run_id, ...answer })).text);
  expect(later.open_decision).not.toHaveProperty("note");
  await withNote.close();
  await without.close();
});
