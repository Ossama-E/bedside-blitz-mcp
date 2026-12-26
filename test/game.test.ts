import { expect, test } from "vitest";
import { correctLetter, LETTERS, loadCases } from "../src/cases";
import { Game, type Confidence } from "../src/game";

const cases = loadCases("cases");
const [demo] = cases;
const key = demo!.questions.map(correctLetter);
const wrong = (i: number) => LETTERS.find((l) => l !== key[i])!;

function play(picks: ("correct" | "wrong")[], confidence: Confidence) {
  const game = new Game(cases);
  const { run_id } = game.start(1);
  picks.forEach((pick, i) => game.submit(run_id, i + 1, { choice: pick === "correct" ? key[i]! : wrong(i), confidence }));
  return game.scorecard(run_id);
}

test("scores with the site's points", () => {
  expect(play(["correct", "correct", "correct"], "lock_it_in")).toMatchObject({ score: 3600, best_possible: 3600, correct: 3 });
  expect(play(["correct", "correct", "correct"], "play_it_safe").score).toBe(2700);
  expect(play(["wrong", "wrong", "wrong"], "play_it_safe").score).toBe(720);
  expect(play(["correct", "wrong", "wrong"], "lock_it_in").score).toBe(720);
  expect(play(["wrong", "wrong", "wrong"], "lock_it_in").score).toBe(0);
});

test("the scorecard stays shut until every decision is answered", () => {
  const game = new Game(cases);
  const { run_id } = game.start(1);
  expect(() => game.scorecard(run_id)).toThrow("Decision 1 of 3 is still open");
  game.submit(run_id, 1, { choice: "A", confidence: "play_it_safe" });
  game.submit(run_id, 2, { choice: "A", confidence: "play_it_safe" });
  expect(() => game.scorecard(run_id)).toThrow("Decision 3 of 3 is still open");
  expect(game.submit(run_id, 3, { choice: "A", confidence: "play_it_safe" })).toMatchObject({
    open_decision: null,
    scorecard_open: true,
  });
  expect(game.scorecard(run_id).out_of).toBe(3);
});

test("answers are final, and repeating a call changes nothing", () => {
  const game = new Game(cases);
  const { run_id } = game.start(1);
  const first = game.submit(run_id, 1, { choice: "A", confidence: "lock_it_in" });
  expect(game.submit(run_id, 1, { choice: "A", confidence: "lock_it_in" })).toEqual(first);
  expect(() => game.submit(run_id, 1, { choice: "B", confidence: "lock_it_in" })).toThrow("answers are final");
  expect(() => game.submit(run_id, 3, { choice: "B", confidence: "lock_it_in" })).toThrow("Decision 2 is the open one");
  expect(() => game.submit(run_id, 0, { choice: "B", confidence: "lock_it_in" })).toThrow("Decision 2 is the open one");
  expect(game.answered(run_id)).toBe(1);
});

test("a copy of the game goes its own way", () => {
  const game = new Game(cases);
  const { run_id } = game.start(1);
  const copy = game.clone();
  copy.submit(run_id, 1, { choice: "A", confidence: "lock_it_in" });
  expect(copy.answered(run_id)).toBe(1);
  expect(game.answered(run_id)).toBe(0);
});
