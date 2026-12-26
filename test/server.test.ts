import { describe, expect, test } from "vitest";
import { loadCases } from "../src/cases";
import { Game } from "../src/game";
import { HOST_NOTE } from "../src/server";
import { connect } from "./connect";

const cases = loadCases("cases");

// Claude can reach a server over either protocol generation, so test both.
describe.each(["auto", "legacy"] as const)("over MCP (%s)", (mode) => {
  test("nothing that settles a decision leaves the server before the end", async () => {
    for (const [index, theCase] of cases.entries()) {
      const { call, close } = await connect(new Game(cases), { mode });
      const started = await call("start_case", { case_number: index + 1 });
      expect(Object.keys(JSON.parse(started.text)).sort()).toEqual(["open_decision", "patient", "run_id", "scoring"]);
      let { run_id, open_decision: open } = JSON.parse(started.text);
      let seen = started.text;

      for (const [i, question] of theCase.questions.entries()) {
        // Later decisions stay on the server until they open.
        for (const later of theCase.questions.slice(i + 1)) {
          expect(seen).not.toContain(JSON.stringify(later.revealedInfo).slice(1, -1));
          for (const choice of later.choices) expect(seen).not.toContain(choice.text);
        }
        expect(seen).toContain(question.stem);
        // These fields and no others, so a new one can't carry the answer out.
        const image = question.media ? ["image"] : [];
        expect(Object.keys(open).sort()).toEqual(["decision", ...image, "new_information", "note", "of", "options", "question"]);

        const early = await call("get_scorecard", { run_id });
        expect(early.isError).toBe(true);
        const next = await call("submit_decision", { run_id, decision: i + 1, choice: "A", confidence: "lock_it_in" });
        const fields = JSON.parse(next.text);
        expect(Object.keys(fields).sort()).toEqual(["open_decision", "recorded", "scorecard_open"]);
        expect(fields.recorded).toEqual({ decision: i + 1, choice: "A", confidence: "lock_it_in" });
        open = fields.open_decision;
        seen += early.text + next.text;
      }

      const secrets = [
        theCase.title,
        theCase.teachingPearl,
        ...theCase.questions.flatMap((q) => q.choices.map((c) => c.explanation)),
      ];
      for (const secret of secrets) expect(seen).not.toContain(JSON.stringify(secret).slice(1, -1));

      // The same text shows up once the run is over.
      const scorecard = await call("get_scorecard", { run_id });
      expect(scorecard.isError).toBe(false);
      for (const secret of secrets) expect(scorecard.text).toContain(JSON.stringify(secret).slice(1, -1));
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

test("the host note travels with every open decision, and can be switched off for the leak test", async () => {
  for (const hostNote of [true, false]) {
    const { call, close } = await connect(new Game(cases), { hostNote });
    const started = JSON.parse((await call("start_case", {})).text);
    const next = JSON.parse(
      (await call("submit_decision", { run_id: started.run_id, decision: 1, choice: "A", confidence: "lock_it_in" })).text,
    );
    for (const open of [started.open_decision, next.open_decision]) {
      expect(open.note).toBe(hostNote ? HOST_NOTE : undefined);
    }
    await close();
  }
});
